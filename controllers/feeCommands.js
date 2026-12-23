const Group = require('../models/Group');
const { isUserOperator } = require('../utils/permissions');
const { parseSpecialNumber, formatSmart } = require('../utils/formatter');
const { normalizeReportChatIdArg } = require('./utilCommands');
const { hasWithdrawRate } = require('../utils/perDepositFee');

function commandName(text) {
  const first = String(text || '').trim().split(/\s+/)[0] || '';
  return first.split('@')[0].toLowerCase();
}

function isFeeCommand(text) {
  const cmd = commandName(text);
  return cmd === '/biusdt' || cmd === '/bivnd';
}

function usage(currency) {
  const cmd = currency === 'VND' ? '/bivnd' : '/biusdt';
  const example = currency === 'VND' ? '50000' : '2';
  return `语法无效。例如: ${cmd} ${example} 或 ${cmd} -1001234567890 ${example} 或 ${cmd} off`;
}

/**
 * /biusdt [群组ID] [金额|off]
 * /bivnd [群组ID] [金额|off]
 */
async function handlePerDepositFeeCommand(bot, msg) {
  const replyChatId = msg.chat.id;
  const userId = msg.from && msg.from.id != null ? String(msg.from.id) : null;
  const text = String(msg.text || '').trim();
  const parts = text.split(/\s+/).filter(Boolean);
  const cmd = commandName(text);
  const currency = cmd === '/bivnd' ? 'VND' : 'USDT';

  try {
    if (userId == null) {
      await bot.sendMessage(replyChatId, '⛔ 无法验证身份。');
      return;
    }

    let targetChatId = String(replyChatId);
    let valueToken = parts[1] || '';

    if (parts.length >= 3) {
      const normalized = normalizeReportChatIdArg(parts[1]);
      if (!normalized) {
        await bot.sendMessage(replyChatId, '无效的群组 ID。示例：`/biusdt -1001234567890 2`');
        return;
      }
      targetChatId = normalized;
      valueToken = parts[2] || '';
    } else if (!String(replyChatId).startsWith('-') && parts.length < 3) {
      await bot.sendMessage(replyChatId, `私聊请指定群组。例如: ${cmd === '/bivnd' ? '/bivnd' : '/biusdt'} -1001234567890 ${currency === 'VND' ? '50000' : '2'}`);
      return;
    }

    if (!valueToken) {
      await bot.sendMessage(replyChatId, usage(currency));
      return;
    }

    const allowed = await isUserOperator(userId, targetChatId);
    if (!allowed) {
      await bot.sendMessage(replyChatId, '⛔ 只有目标群组的操作员或管理员可以使用该命令。');
      return;
    }

    let group = await Group.findOne({ chatId: targetChatId });
    if (!group) {
      group = new Group({ chatId: targetChatId });
    }

    if (String(valueToken).toLowerCase() === 'off') {
      group.perDepositFeeAmount = null;
      group.perDepositFeeCurrency = null;
      await group.save();
      await bot.sendMessage(replyChatId, `✅ 已关闭每笔出款费用。群组 ${targetChatId}`);
      return;
    }

    const amount = parseSpecialNumber(valueToken);
    if (!Number.isFinite(amount) || amount <= 0) {
      await bot.sendMessage(replyChatId, '输入的数值无效，请检查后重试。');
      return;
    }

    if (currency === 'VND' && !hasWithdrawRate(group)) {
      await bot.sendMessage(replyChatId, '请先设置出款费率汇率（用 /d2 费率/汇率），再使用 /bivnd。');
      return;
    }

    group.perDepositFeeAmount = amount;
    group.perDepositFeeCurrency = currency;
    await group.save();

    const shown = formatSmart(amount);
    if (currency === 'VND') {
      await bot.sendMessage(
        replyChatId,
        `✅ 已设置每笔出款费用: ${shown} VND。群组 ${targetChatId}。按出款汇率 ${group.withdrawExchangeRate} 折算 USDT。`
      );
      return;
    }

    await bot.sendMessage(replyChatId, `✅ 已设置每笔出款费用: ${shown} USDT。群组 ${targetChatId}`);
  } catch (error) {
    console.error('Error in handlePerDepositFeeCommand:', error);
    await bot.sendMessage(replyChatId, '处理每笔出款费用命令时出错。请稍后再试。');
  }
}

module.exports = {
  isFeeCommand,
  handlePerDepositFeeCommand
};
