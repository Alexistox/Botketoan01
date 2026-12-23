/**
 * Báo cáo sau + / - / % : gửi bảng mới, xóa bảng đang mở.
 * Nhập/xuất giữ bảng khi đủ 5, 10, 15, … trước lệnh + hoặc - tiếp theo.
 * Đã phát (%) giữ bảng khi đủ 3, 6, 9, … trước lệnh % tiếp theo.
 * Lệnh khác loại vẫn xóa bảng đó nếu lệnh mới chưa đủ trang của nó.
 */

const Group = require('../models/Group');
const { sendReportWithReveal } = require('./reportStream');

const REPORT_PAGE_SIZE = 5;
const PAYMENT_PAGE_SIZE = 3;

function entryCount(history) {
  if (!history) return 0;
  const total = Number(history.totalCount);
  if (Number.isFinite(total)) return total;
  return Array.isArray(history.entries) ? history.entries.length : 0;
}

function shouldKeepLiveReport(count, pageSize = REPORT_PAGE_SIZE) {
  const n = Number(count) || 0;
  const size = Number(pageSize) || REPORT_PAGE_SIZE;
  return n > 0 && n % size === 0;
}

function normalizeMessageIds(ids) {
  if (!Array.isArray(ids)) return [];
  return ids
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id));
}

function readPreviousReport(previous) {
  if (Array.isArray(previous)) {
    return { ids: normalizeMessageIds(previous), kept: false, kind: null };
  }
  if (!previous) return { ids: [], kept: false, kind: null };
  return {
    ids: normalizeMessageIds(previous.ids || previous.liveReportMessageIds),
    kept: !!(previous.kept || previous.liveReportKept),
    kind: previous.kind || previous.liveReportKind || null
  };
}

/**
 * Bảng vừa đủ trang chỉ được giữ trước lệnh cùng loại.
 * % chưa đủ 3 vẫn xóa bảng nhập/xuất đã đủ 5. +/- chưa đủ 5 vẫn xóa bảng % đã đủ 3.
 * @param {Array<number>|{ ids?: number[], liveReportMessageIds?: number[], kept?: boolean, liveReportKept?: boolean, kind?: string, liveReportKind?: string }} previous
 * @param {Array<number>} newIds
 * @param {number} count
 * @param {number} [pageSize]
 * @param {'deposit'|'payment'} [kind]
 */
function nextLiveReportPointer(previous, newIds, count, pageSize = REPORT_PAGE_SIZE, kind = 'deposit') {
  const prev = readPreviousReport(previous);
  const full = shouldKeepLiveReport(count, pageSize);
  const sameKind = prev.kind === kind;
  let deleteIds = [];
  if (prev.ids.length) {
    if (full) {
      if (!prev.kept) deleteIds = prev.ids;
    } else if (!(prev.kept && sameKind)) {
      deleteIds = prev.ids;
    }
  }
  return {
    deleteIds,
    liveReportMessageIds: normalizeMessageIds(newIds),
    liveReportKept: full,
    liveReportKind: kind
  };
}

function clearLiveReportPointer(group) {
  if (!group) return;
  group.liveReportMessageIds = [];
  group.liveReportKept = false;
  group.liveReportKind = null;
}

async function deleteReportMessages(bot, chatId, messageIds) {
  for (const id of messageIds) {
    try {
      await bot.deleteMessage(chatId, id);
    } catch (err) {
      console.warn(
        '[liveReport] delete failed',
        chatId,
        id,
        err && err.message ? err.message : err
      );
    }
  }
}

const MIN_GAP_MS = Number(process.env.LIVE_REPORT_MIN_GAP_MS) || 3200;
const QUIET_MS = Number(process.env.LIVE_REPORT_QUIET_MS) || 400;
const MAX_RETRIES = 6;

/** Hàng đợi báo cáo theo từng nhóm: chatId -> { items, timer, sending, nextAt } */
const chatQueues = new Map();

/** Telegram 429 -> số ms phải chờ; lỗi khác -> null. */
function getRetryAfterMs(err) {
  if (!err) return null;
  const res = err.response;
  const status = res && (res.statusCode || res.status);
  const msg = String(err.message || '');
  if (status !== 429 && !/\b429\b/.test(msg)) return null;
  const params = res && res.body && res.body.parameters;
  let sec = params && Number(params.retry_after);
  if (!Number.isFinite(sec)) {
    const m = msg.match(/retry after (\d+)/i);
    sec = m ? Number(m[1]) : 5;
  }
  return Math.max(1, sec) * 1000;
}

/**
 * Gửi thật một báo cáo. Đọc lại con trỏ bảng đang mở từ DB, vì các lệnh
 * gửi dồn có thể mang bản group cũ.
 */
async function sendLiveReportNow(item) {
  const { bot, group, chatId, html, options, history, pageSize, kind } = item;
  const sent = await sendReportWithReveal(bot, chatId, html, options || {});

  let pointerSource = group;
  if (group && group._id) {
    try {
      const fresh = await Group.findById(group._id)
        .select('liveReportMessageIds liveReportKept liveReportKind')
        .lean();
      if (fresh) pointerSource = fresh;
    } catch (err) {
      console.warn('[liveReport] reload pointer failed', chatId, err && err.message ? err.message : err);
    }
  }
  const decision = nextLiveReportPointer(pointerSource, sent.messageIds, entryCount(history), pageSize, kind);

  await deleteReportMessages(bot, chatId, decision.deleteIds);

  if (group) {
    group.liveReportMessageIds = decision.liveReportMessageIds;
    group.liveReportKept = decision.liveReportKept;
    group.liveReportKind = decision.liveReportKind;
    if (group._id) {
      await Group.updateOne(
        { _id: group._id },
        { $set: {
          liveReportMessageIds: decision.liveReportMessageIds,
          liveReportKept: decision.liveReportKept,
          liveReportKind: decision.liveReportKind
        } }
      );
    } else if (typeof group.save === 'function') {
      await group.save();
    }
  }
  return sent;
}

function scheduleQueue(key, q) {
  if (q.sending || q.timer || !q.items.length) return;
  const delay = Math.max(QUIET_MS, q.nextAt - Date.now());
  q.timer = setTimeout(() => flushQueue(key, q), delay);
}

/** Bản báo cáo sau luôn mới hơn: gộp người chờ của bản chưa đủ trang vào bản sau. */
function requeueFailed(q, item) {
  if (!item.full && q.items.length) {
    q.items[0].waiters = item.waiters.concat(q.items[0].waiters);
  } else {
    q.items.unshift(item);
  }
}

async function flushQueue(key, q) {
  q.timer = null;
  const item = q.items.shift();
  if (!item) return;
  q.sending = true;
  try {
    const sent = await sendLiveReportNow(item);
    const count = Math.max(1, (sent.messageIds || []).length);
    q.nextAt = Date.now() + MIN_GAP_MS * count;
    if (item.waiters.length > 1) {
      console.log(`[liveReport] ${key}: gộp ${item.waiters.length} lệnh thành 1 báo cáo`);
    }
    item.waiters.forEach((w) => w.resolve(sent));
  } catch (err) {
    const retryMs = getRetryAfterMs(err);
    if (retryMs !== null && item.tries < MAX_RETRIES) {
      item.tries += 1;
      q.nextAt = Date.now() + retryMs + 500;
      console.warn(`[liveReport] ${key}: Telegram 429, chờ ${Math.round(retryMs / 1000)}s rồi gửi lại (lần ${item.tries})`);
      requeueFailed(q, item);
    } else {
      q.nextAt = Date.now() + MIN_GAP_MS;
      console.error(`[liveReport] ${key}: gửi báo cáo thất bại`, err && err.message ? err.message : err);
      // Chỉ báo lỗi cho lệnh mới nhất, tránh dội nhiều tin lỗi vào nhóm.
      const last = item.waiters[item.waiters.length - 1];
      item.waiters.slice(0, -1).forEach((w) => w.resolve({ mode: 'failed', messageIds: [] }));
      if (last) last.reject(err);
    }
  } finally {
    q.sending = false;
    if (q.items.length) scheduleQueue(key, q);
    else if (!q.timer) chatQueues.delete(key);
  }
}

/**
 * Gửi báo cáo rồi xóa bảng đang mở nếu trang trước chưa được giữ.
 * + / - dùng pageSize 5, kind deposit. % dùng pageSize 3, kind payment.
 *
 * Chống Telegram 429: mỗi nhóm có hàng đợi riêng, các báo cáo cách nhau ít nhất
 * MIN_GAP_MS. Lệnh đến dồn thì chỉ gửi báo cáo mới nhất (đã gồm mọi giao dịch);
 * báo cáo vừa đủ trang (được giữ lại) không bị gộp. Gặp 429 thì chờ retry_after rồi gửi lại.
 * @param {object} history - getDepositHistory hoặc getPaymentHistory, đã gồm giao dịch vừa ghi
 * @param {number} [pageSize]
 * @param {'deposit'|'payment'} [kind]
 */
function publishLiveReport(bot, group, chatId, html, options, history, pageSize = REPORT_PAGE_SIZE, kind = 'deposit') {
  const key = String(chatId);
  let q = chatQueues.get(key);
  if (!q) {
    q = { items: [], timer: null, sending: false, nextAt: 0 };
    chatQueues.set(key, q);
  }
  return new Promise((resolve, reject) => {
    const item = {
      bot, group, chatId, html, options, history, pageSize, kind,
      full: shouldKeepLiveReport(entryCount(history), pageSize),
      waiters: [{ resolve, reject }],
      tries: 0
    };
    const last = q.items[q.items.length - 1];
    if (last && !last.full) {
      item.waiters = last.waiters.concat(item.waiters);
      q.items[q.items.length - 1] = item;
    } else {
      q.items.push(item);
    }
    scheduleQueue(key, q);
  });
}

module.exports = {
  REPORT_PAGE_SIZE,
  PAYMENT_PAGE_SIZE,
  entryCount,
  shouldKeepLiveReport,
  nextLiveReportPointer,
  clearLiveReportPointer,
  publishLiveReport
};
