/**
 * Tên hiển thị cho /report và dashboard web.
 * Ưu tiên: Group.title → MessageLog.groupName → chatId.
 */

const MessageLog = require('../models/MessageLog');

function titleFromTelegramChat(chat) {
  if (!chat) return '';
  const title =
    chat.title ||
    [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim() ||
    chat.username ||
    '';
  return String(title).trim();
}

/**
 * @param {{ title?: string }} group
 * @param {string} chatId
 * @returns {Promise<string>}
 */
async function resolveReportDisplayName(group, chatId) {
  const saved = String((group && group.title) || '').trim();
  if (saved) return saved;

  try {
    const latest = await MessageLog.findOne({
      chatId,
      groupName: { $nin: [null, ''] }
    })
      .sort({ timestamp: -1 })
      .select('groupName')
      .lean();
    const fromLog = latest && String(latest.groupName || '').trim();
    if (fromLog) return fromLog;
  } catch (error) {
    console.warn(
      '[report] MessageLog title lookup failed:',
      error && error.message ? error.message : error
    );
  }

  return String(chatId);
}

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Tin Telegram sau /report hoặc /report <群组ID>.
 */
function buildReportWebLinkMessage({
  displayName,
  reportChatId,
  reportUrl,
  transactionCount,
  clearCount,
  isPrivate
}) {
  const scope = isPrivate ? '私聊' : '群组';
  const name = escapeHtml(displayName || reportChatId);
  return (
    `📊 <b>${name}</b>\n\n` +
    `🔗 <a href="${reportUrl}">点击打开网页报表</a>\n\n` +
    `📂 ${scope} · ID <code>${escapeHtml(reportChatId)}</code>\n` +
    `📝 交易 ${transactionCount} 笔 · 上课 ${clearCount} 场\n` +
    `⏰ 链接有效期 24 小时\n` +
    `🔒 仅持有链接者可查看\n\n` +
    `提示: <code>/report h</code> 表格+Excel · <code>结束</code> 当前场次电报报告`
  );
}

module.exports = {
  titleFromTelegramChat,
  resolveReportDisplayName,
  buildReportWebLinkMessage,
  escapeHtml
};
