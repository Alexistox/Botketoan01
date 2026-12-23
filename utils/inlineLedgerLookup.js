/**
 * Tra ID báo cáo cho inline query.
 * Nhập/xuất: cùng số với báo cáo đang chạy — dùng displayId nếu đã lưu, không thì ID cũ nhất = 1.
 * 下发 (!): ID vị trí trong phiên hiện tại, cũ nhất = 1, mới nhất = số giao dịch chưa skip.
 */

function normalizeInlineChatId(raw) {
  if (raw == null) return null;
  const s = String(raw).trim().split('@')[0].trim();
  if (!s || !/^-?\d+$/.test(s)) return null;
  if (s.startsWith('-')) return s;
  return `-100${s}`;
}

function parseInlineLedgerQuery(raw) {
  const text = String(raw || '').trim();
  if (!text) return { ok: true, empty: true };

  const parts = text.split(/\s+/);
  let chatId = null;
  let idToken = text;

  if (parts.length === 2) {
    chatId = normalizeInlineChatId(parts[0]);
    if (!chatId || !/^!?\d+$/.test(parts[1])) return { ok: false };
    idToken = parts[1];
  } else if (parts.length !== 1 || !/^!?\d+$/.test(parts[0])) {
    return { ok: false };
  } else {
    idToken = parts[0];
  }

  const isPayment = idToken.startsWith('!');
  const id = Number(isPayment ? idToken.slice(1) : idToken);
  if (!Number.isInteger(id) || id < 1) return { ok: false };

  return {
    ok: true,
    empty: false,
    chatId,
    id,
    kind: isPayment ? 'payment' : 'deposit'
  };
}

function displayedDepositId(tx, indexFromNewest, total) {
  if (tx && tx.displayId != null && Number.isFinite(Number(tx.displayId))) {
    return Number(tx.displayId);
  }
  return total - indexFromNewest;
}

function pickDepositByReportId(transactionsNewestFirst, id) {
  const list = transactionsNewestFirst || [];
  const total = list.length;
  for (let index = 0; index < total; index += 1) {
    if (displayedDepositId(list[index], index, total) === id) return list[index];
  }
  return null;
}

function pickPaymentByReportId(transactionsNewestFirst, id) {
  const list = transactionsNewestFirst || [];
  if (!Number.isInteger(id) || id < 1 || id > list.length) return null;
  return list[list.length - id] || null;
}

function originalMessageLink(chatId, messageId) {
  if (chatId == null || messageId == null || String(messageId).trim() === '') return null;
  const internal = String(chatId).replace(/^-100/, '');
  if (!internal) return null;
  return `https://t.me/c/${internal}/${String(messageId).trim()}`;
}

function amountLabel(tx) {
  if (!tx) return '';
  const details = tx.details != null ? String(tx.details).trim() : '';
  if (details) return details;
  if (tx.amount != null && tx.amount !== '') return String(tx.amount);
  return '';
}

function buildLedgerInlineResult({ tx, chatId, id, kind, groupTitle, labelGroup }) {
  const link = originalMessageLink(chatId, tx && tx.messageId);
  const idLabel = kind === 'payment' ? `!${id}` : String(id);
  const title = labelGroup && groupTitle ? `ID ${idLabel} · ${groupTitle}` : `ID ${idLabel}`;
  const amount = amountLabel(tx);
  const descriptionParts = [];
  if (amount) descriptionParts.push(amount);
  if (labelGroup && groupTitle) descriptionParts.push(groupTitle);
  descriptionParts.push(link || '没有原始消息链接');
  const description = descriptionParts.join(' · ').slice(0, 200);
  const resultId = `${chatId}:${kind}:${tx && tx._id ? String(tx._id) : id}`.slice(0, 64);

  const result = {
    type: 'article',
    id: resultId,
    title: title.slice(0, 64),
    description,
    input_message_content: {
      message_text: link || `ID ${idLabel} 没有原始消息链接`
    }
  };
  if (link) result.url = link;
  return result;
}

module.exports = {
  normalizeInlineChatId,
  parseInlineLedgerQuery,
  displayedDepositId,
  pickDepositByReportId,
  pickPaymentByReportId,
  originalMessageLink,
  amountLabel,
  buildLedgerInlineResult
};
