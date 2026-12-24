const Group = require('../models/Group');
const Transaction = require('../models/Transaction');
const AutoNotice = require('../models/AutoNotice');
const { isUserOperator } = require('../utils/permissions');
const { parseBankNotice, looksLikeUnreadNotice } = require('../utils/bankNotice');
const { waitForGroupMigration } = require('../services/groupMigration');
const { normalizeReportChatIdArg, isPicModeEnabled, setPicMode, getGroupTitle } = require('./utilCommands');
const { isServerFeeActive } = require('../services/serverFeeService');

const GROUP_ANONYMOUS_BOT_ID = 1087968824;
const DEFAULT_NOTICE_BOT_ID = '9298739187'; // @tbsdkei_bot (Tiền về)
const USAGE = '用法:\n/auto in on|off - 自动记入款 (+)\n/auto out on|off - 自动记出款 (-)\n/auto test on|off - 测试消息也入账\n/auto off - 全部关闭\n/auto <群组ID> ... - 管理指定群组，例如 /auto -1001234567890 in on';
const AUTO_FIELDS = { __proto__: null, in: 'autoNoticeIn', out: 'autoNoticeOut', test: 'autoNoticeTest' };
const NO_RATE = '请先设置汇率，费率（用 /d 费率/汇率）';

/** Tin đang chờ hoặc đang ghi: "chatId:messageId" */
const inFlight = new Set();
const queues = new Map();

const noticeKey = (chatId, messageId) => `${chatId}:${messageId}`;

/** Chỉ supergroup mới có số tin chung cho mọi bot; nhóm thường thì mỗi bot thấy một số khác. */
const isSupergroup = (chatId) => String(chatId).startsWith('-100');

const noticeBotIds = () => (process.env.AUTO_NOTICE_BOT_IDS || DEFAULT_NOTICE_BOT_ID).split(',').map((id) => id.trim());
const isTrustedNoticeBot = (from) => Boolean(from && from.is_bot && noticeBotIds().includes(String(from.id)));

/**
 * Hỏi Telegram xem một bot có đang ở trong nhóm không.
 * @returns {Promise<boolean|null>} null khi Telegram không cho xem. Lỗi mạng thì ném ra để bên gửi thử lại.
 */
const isInGroup = async (bot, chatId, userId) => {
  try {
    const member = await bot.getChatMember(chatId, Number(userId));
    return ['creator', 'administrator', 'member'].includes(member.status) || (member.status === 'restricted' && member.is_member === true);
  } catch (error) {
    const code = error.response && (error.response.statusCode || error.response.status);
    if (code !== 400 && code !== 403) throw error;
    return /inaccessible|admin/i.test(error.message) ? null : false;
  }
};
const selfId = () => process.env.TELEGRAM_BOT_TOKEN.split(':')[0];

/** true / false / null (không xem được) cho bot thông báo, chỉ cần một bot trong danh sách có mặt. */
const noticeBotPresence = async (bot, chatId) => {
  const found = await Promise.all(noticeBotIds().map((id) => isInGroup(bot, chatId, id)));
  return found.includes(true) ? true : found.includes(null) ? null : false;
};

/** Tin của bot khác. Admin ẩn danh và tin gửi thay kênh cũng có is_bot, nhưng là người thật. */
const isOtherBotMessage = (msg) =>
  Boolean(msg.from && msg.from.is_bot && !msg.sender_chat && msg.from.id !== GROUP_ANONYMOUS_BOT_ID);

/**
 * Báo vào nhóm về một tin của bot thông báo. Không reply được vào tin đó: bot này không thấy tin của bot khác
 * nên Telegram trả "message to be replied not found". Dùng link thay thế.
 */
const notify = (bot, chatId, messageId, text) => {
  const link = isSupergroup(chatId) ? `\n🔗 https://t.me/c/${String(chatId).slice(4)}/${messageId}` : '';
  return bot.sendMessage(chatId, text + link, { disable_web_page_preview: true });
};

/** Ghi lần lượt từng tin trong một nhóm: lệnh + và - đọc tổng rồi lưu lại, chạy song song sẽ mất số. */
const runInOrder = (chatId, task) => {
  const next = (queues.get(chatId) || Promise.resolve()).then(task);
  const settled = next.catch(() => {});
  queues.set(chatId, settled);
  settled.then(() => {
    if (queues.get(chatId) === settled) queues.delete(chatId);
  });
  return next;
};

const hasActiveTransaction = (chatId, messageId) =>
  Transaction.exists({ chatId: String(chatId), messageId: String(messageId), skipped: { $ne: true } });

/** false nếu khóa này đã được giữ trước đó */
const claim = async (key) => {
  try {
    await AutoNotice.create({ _id: key });
    return true;
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
};

/**
 * Ghi một giao dịch. known: { direction, amount, ref } khi bot thông báo gửi thẳng, bỏ trống thì đọc từ msg.text.
 * @returns {Promise<string>} kết quả, để ghi log và trả lời bot thông báo
 */
const bookNotice = async (bot, msg, known = null) => {
  const chatId = String(msg.chat.id);
  const group = await Group.findOne({ chatId });
  if (!group || (!group.autoNoticeIn && !group.autoNoticeOut)) return 'off';

  const notice = known || parseBankNotice(msg.text);
  if (!notice) {
    if (looksLikeUnreadNotice(msg.text)) {
      await notify(bot, chatId, msg.message_id, '⚠️ 无法识别该笔交易，未自动记账。请手动记账。');
    }
    return 'unread';
  }
  if (!(notice.direction === 'in' ? group.autoNoticeIn : group.autoNoticeOut)) return 'off';

  // Chỉ ghi khi cả hai bot đang ở trong nhóm. Nhận qua Telegram thì hiển nhiên cả hai đều có mặt.
  if (known) {
    const [self, sender] = await Promise.all([isInGroup(bot, chatId, selfId()), isInGroup(bot, chatId, msg.from.id)]);
    if (self === false) {
      console.warn(`[auto] ${chatId}/${msg.message_id}: không ghi, bot kế toán không còn trong nhóm`);
      return 'not_in_group';
    }
    if (sender === false) {
      await notify(bot, chatId, msg.message_id, '⚠️ 通知机器人已不在本群，该笔未自动记账。');
      return 'not_in_group';
    }
  }

  if (!(await isServerFeeActive())) {
    await notify(bot, chatId, msg.message_id, '⚠️ 服务器费用已到期，该笔未自动记账。');
    return 'fee_locked';
  }
  if (!group.exchangeRate) {
    await notify(bot, chatId, msg.message_id, `⚠️ 该笔未自动记账。${NO_RATE}`);
    return 'no_rate';
  }
  if (await hasActiveTransaction(chatId, msg.message_id)) return 'duplicate';
  if (!(await claim(noticeKey(chatId, msg.message_id)))) {
    // Đã giữ chỗ mà chưa từng có giao dịch: lần trước bị ngắt giữa chừng, không đoán là đã cộng tổng hay chưa
    if (await Transaction.exists({ chatId, messageId: String(msg.message_id) })) return 'duplicate';
    await notify(bot, chatId, msg.message_id, '⚠️ 该笔自动记账曾中断，请核对账单。');
    return 'interrupted';
  }
  // Tin có thể bị gửi lại với số tin khác, nên chặn thêm theo mã giao dịch
  if (notice.ref && !(await claim(noticeKey(chatId, `tx:${notice.ref}`)))) return 'duplicate';

  const { handlePlusCommand, handleMinusCommand } = require('./transactionCommands');
  const isIn = notice.direction === 'in';
  await (isIn ? handlePlusCommand : handleMinusCommand)(bot, {
    ...msg,
    text: `${isIn ? '+' : '-'}${notice.amount}`
  });
  // Hai lệnh trên tự bắt lỗi và báo vào nhóm, nên phải kiểm tra lại mới biết đã ghi hay chưa
  const booked = await hasActiveTransaction(chatId, msg.message_id);
  console.log(`[auto] ${chatId}/${msg.message_id}: ${isIn ? '+' : '-'}${notice.amount} ${booked ? 'ok' : 'FAILED'}`);
  return booked ? 'booked' : 'failed';
};

/** Mọi tin của bot khác đi vào đây và dừng ở đây, để hai bot không trả lời qua lại mãi. */
const handleBotNotice = async (bot, msg) => {
  // Đã nối thẳng thì bỏ qua bản nhận qua Telegram
  if (process.env.AUTO_NOTICE_SECRET) return;
  if (!isTrustedNoticeBot(msg.from) || !msg.text || !String(msg.chat.id).startsWith('-')) return;
  if (msg.forward_origin || msg.forward_date || msg.edit_date) return;
  const key = noticeKey(msg.chat.id, msg.message_id);
  if (inFlight.has(key)) return;
  inFlight.add(key);
  try {
    await runInOrder(String(msg.chat.id), () => bookNotice(bot, msg));
  } catch (error) {
    console.error('Error in handleBotNotice:', error);
    await notify(bot, msg.chat.id, msg.message_id, '⚠️ 自动记账出错，请核对该笔交易。');
  } finally {
    inFlight.delete(key);
  }
};

/**
 * Trả lời tin thử: nói rõ giao dịch thật có được ghi hay không. Không đọc hay ghi bảng giao dịch.
 * Trả null khi nhóm đã bật /auto test và đủ điều kiện, tức là cần ghi như giao dịch thật.
 */
const answerTestNotice = async (bot, data) => {
  const chatId = String(data.chat_id);
  const isIn = data.direction === 'in';
  const amount = `${isIn ? '+' : '-'}${data.amount.toLocaleString('en-US')}`;
  const group = await Group.findOne({ chatId });
  let text;
  if (!isSupergroup(chatId)) text = '⚠️ 本群不是超级群组，无法自动记账。';
  else if (!group || !(isIn ? group.autoNoticeIn : group.autoNoticeOut)) {
    text = `⚠️ 已收到测试，但${isIn ? '入款' : '出款'}自动记账未开启。请发送 /auto ${isIn ? 'in' : 'out'} on`;
  } else if (!(await isServerFeeActive())) text = '⚠️ 已收到测试，但服务器费用已到期，不会自动记账。';
  else if (!group.exchangeRate) text = `⚠️ 已收到测试，但不会自动记账。${NO_RATE}`;
  else if (group.autoNoticeTest) return null;
  else text = `✅ 测试成功：真实交易将记入 ${amount}`;
  try {
    await notify(bot, chatId, data.message_id, `🧪 ${text}\n（测试，未入账）`);
    return 'test_answered';
  } catch (error) {
    console.warn(`[auto] không trả lời được tin thử ở ${chatId}: ${error.message}`);
    return 'test_unanswered';
  }
};

/**
 * Giao dịch do bot thông báo gửi thẳng qua cổng nội bộ. Ném lỗi nghĩa là bên gửi cần gửi lại.
 * @param {{ chat_id, message_id, direction: 'in'|'out', amount, ref, from }} data
 */
const handleDirectNotice = async (bot, data) => {
  const chatId = String(data.chat_id);
  if (!chatId.startsWith('-')) return 'off';
  await waitForGroupMigration(chatId);
  let notice = data;
  if (data.test) {
    const answered = await answerTestNotice(bot, data);
    if (answered) return answered;
    // Bỏ ref vì mọi tin thử dùng chung một ref; đổi tên để nhận ra trong báo cáo
    notice = { ...data, ref: '', from: { ...data.from, first_name: `🧪测试 ${data.from.first_name}` } };
  }
  if (!isSupergroup(chatId)) return 'off';
  const key = noticeKey(chatId, data.message_id);
  if (inFlight.has(key)) throw new Error('đang ghi');
  inFlight.add(key);
  try {
    const msg = { message_id: data.message_id, chat: { id: Number(chatId) }, from: notice.from };
    return await runInOrder(chatId, () => bookNotice(bot, msg, notice));
  } finally {
    inFlight.delete(key);
  }
};

/** Reply 1/3 vào tin đã tự ghi: true nếu phải chặn. Đã /skip thì cho ghi lại. */
const isAlreadyAutoBooked = async (msg) => {
  const target = msg.reply_to_message;
  if (!target || !target.from || !target.from.is_bot) return false;
  const key = noticeKey(msg.chat.id, target.message_id);
  if (inFlight.has(key)) return true;
  if (!(await AutoNotice.exists({ _id: key }))) return false;
  return Boolean(await hasActiveTransaction(msg.chat.id, target.message_id));
};

const isAutoCommand = (text) => {
  const first = String(text || '').trim().split(/\s+/)[0] || '';
  return first.split('@')[0].toLowerCase() === '/auto';
};

const statusText = (group, presence, picEnabled) => {
  const label = (on) => (on ? '✅ 开启' : '❌ 关闭');
  return `🤖 自动记账\n入款 (+): ${label(group && group.autoNoticeIn)}\n出款 (-): ${label(group && group.autoNoticeOut)}\n测试消息入账: ${label(group && group.autoNoticeTest)}\n图片识别 (/pic): ${label(picEnabled)}\n通知机器人: ${presence === true ? '✅ 在群内' : presence === false ? '❌ 不在群内，不会自动记账' : '❔ 无法确认（请将本机器人设为管理员）'}`;
};

/** /auto [ID nhóm] [in|out|test on|off] | off. Có ID thì gõ được từ chat riêng hoặc nhóm khác. */
const handleAutoCommand = async (bot, msg) => {
  const replyChatId = String(msg.chat.id);
  const reply = (text) => bot.sendMessage(replyChatId, text);
  try {
    const args = msg.text.trim().toLowerCase().split(/\s+/).slice(1);
    let chatId = replyChatId;
    if (/^-?\d+$/.test(args[0] || '')) {
      chatId = normalizeReportChatIdArg(args.shift());
      if (!chatId) return await reply(`无效的群组 ID。\n${USAGE}`);
    } else if (!replyChatId.startsWith('-')) {
      return await reply(`私聊请指定群组 ID。例如: /auto -1001234567890 in on\n\n${USAGE}`);
    }
    if (!(await isUserOperator(msg.from.id, chatId))) {
      return await reply('⛔ 只有目标群组的操作员或管理员可以使用该命令。');
    }

    let change = {};
    if (args.length === 1 && args[0] === 'off') change = { autoNoticeIn: false, autoNoticeOut: false, autoNoticeTest: false };
    else if (args.length === 2 && AUTO_FIELDS[args[0]] && ['on', 'off'].includes(args[1])) {
      change = { [AUTO_FIELDS[args[0]]]: args[1] === 'on' };
    } else if (args.length) return await reply(USAGE);

    const group = await Group.findOne({ chatId });
    if (!group && chatId !== replyChatId) return await reply('该群组没有数据，请检查群组 ID。');
    const title = chatId === replyChatId ? '' : `群组: ${await getGroupTitle(bot, group)} (${chatId})\n`;
    if (Object.values(change).includes(true)) {
      if (!isSupergroup(chatId)) return await reply(`${title}请先将该群升级为超级群组，再开启自动记账。`);
      if (!group || !group.exchangeRate) return await reply(title + NO_RATE);
      if ((await isInGroup(bot, chatId, selfId())) === false) return await reply(`${title}⚠️ 本机器人不在该群，无法开启自动记账。`);
    }
    const presence = await noticeBotPresence(bot, chatId);
    if (Object.values(change).includes(true) && presence === false) {
      return await reply(`${title}⚠️ 通知机器人不在该群。请先将它加入该群，再开启自动记账。`);
    }
    const isChange = Object.keys(change).length > 0;
    // Bật tự ghi thì bật luôn /pic để reply tay được ảnh bill; tắt /auto không tắt /pic
    if (change.autoNoticeIn || change.autoNoticeOut) await setPicMode(chatId, true);
    const current = isChange ? await Group.findOneAndUpdate({ chatId }, { $set: change }, { new: true }) : group;
    return await reply(title + statusText(current, presence, await isPicModeEnabled(chatId)) + (isChange ? '' : `\n\n${USAGE}`));
  } catch (error) {
    console.error('Error in handleAutoCommand:', error);
    return reply('处理自动记账命令时出错。请稍后再试。');
  }
};

module.exports = { isOtherBotMessage, handleBotNotice, handleDirectNotice, isAlreadyAutoBooked, isAutoCommand, handleAutoCommand };
