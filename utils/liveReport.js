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

/**
 * Gửi báo cáo rồi xóa bảng đang mở nếu trang trước chưa được giữ.
 * + / - dùng pageSize 5, kind deposit. % dùng pageSize 3, kind payment.
 * @param {object} history - getDepositHistory hoặc getPaymentHistory, đã gồm giao dịch vừa ghi
 * @param {number} [pageSize]
 * @param {'deposit'|'payment'} [kind]
 */
async function publishLiveReport(bot, group, chatId, html, options, history, pageSize = REPORT_PAGE_SIZE, kind = 'deposit') {
  const sent = await sendReportWithReveal(bot, chatId, html, options || {});
  const decision = nextLiveReportPointer(group, sent.messageIds, entryCount(history), pageSize, kind);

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

module.exports = {
  REPORT_PAGE_SIZE,
  PAYMENT_PAGE_SIZE,
  entryCount,
  shouldKeepLiveReport,
  nextLiveReportPointer,
  clearLiveReportPointer,
  publishLiveReport
};
