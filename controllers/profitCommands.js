const Group = require('../models/Group');
const { isUserOperator } = require('../utils/permissions');
const { getGroupNumberFormat } = require('../utils/formatter');
const { attachPerDepositFee } = require('../utils/perDepositFee');
const { parseUsdtPrice, calculateProfit, formatProfitMessage } = require('../utils/profitReport');
const { normalizeReportChatIdArg } = require('./utilCommands');

const USAGE = '用法: /loi <USDT价格>。例如: /loi 26500 或 /loi -1001234567890 26500';

function isProfitCommand(text) {
  const first = String(text || '').trim().split(/\s+/)[0] || '';
  return first.split('@')[0].toLowerCase() === '/loi';
}

/** /loi [ID nhóm] <giá USDT> — lời từ lần 上课 gần nhất. Chỉ đọc, không ghi DB. */
async function handleProfitCommand(bot, msg) {
  const replyChatId = msg.chat.id;
  const userId = msg.from && msg.from.id != null ? String(msg.from.id) : null;
  const args = String(msg.text || '').trim().split(/\s+/).slice(1);

  try {
    if (userId == null) {
      await bot.sendMessage(replyChatId, '⛔ 无法验证身份。');
      return;
    }

    let targetChatId = String(replyChatId);
    if (args.length === 2) {
      targetChatId = normalizeReportChatIdArg(args[0]);
      if (!targetChatId) {
        await bot.sendMessage(replyChatId, `无效的群组 ID。${USAGE}`);
        return;
      }
    } else if (args.length !== 1) {
      await bot.sendMessage(replyChatId, USAGE);
      return;
    } else if (!targetChatId.startsWith('-')) {
      await bot.sendMessage(replyChatId, '私聊请指定群组。例如: /loi -1001234567890 26500');
      return;
    }

    if (!(await isUserOperator(userId, targetChatId))) {
      await bot.sendMessage(replyChatId, '⛔ 只有目标群组的操作员或管理员可以使用该命令。');
      return;
    }

    const price = parseUsdtPrice(args[args.length - 1]);
    if (!Number.isFinite(price) || price <= 0) {
      await bot.sendMessage(replyChatId, `USDT价格无效。${USAGE}`);
      return;
    }

    const group = await Group.findOne({ chatId: targetChatId });
    if (!group) {
      await bot.sendMessage(replyChatId, '该群组没有数据。');
      return;
    }
    if (!group.totalDepositVND && !group.totalWithdrawVND && !group.totalUSDT) {
      await bot.sendMessage(replyChatId, '本账期还没有交易。');
      return;
    }

    const fee = await attachPerDepositFee({}, group);
    const result = calculateProfit(group, price, fee);
    const text = formatProfitMessage(result, {
      fee,
      numberFormat: await getGroupNumberFormat(targetChatId),
      title: targetChatId === String(replyChatId) ? '' : `群组 ${targetChatId}`
    });
    await bot.sendMessage(replyChatId, text, { parse_mode: 'HTML' });
  } catch (error) {
    console.error('Error in handleProfitCommand:', error);
    await bot.sendMessage(replyChatId, '计算利润时出错。请稍后再试。');
  }
}

module.exports = { isProfitCommand, handleProfitCommand };
