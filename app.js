require('dotenv').config();
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

const express = require('express');
const mongoose = require('mongoose');
const TelegramBot = require('node-telegram-bot-api');
const axios = require('axios');
const NodeCache = require('node-cache');

// Import controllers và utils
const { handleMessage } = require('./controllers/messageController');
const { handleInlineButtonCallback } = require('./controllers/userCommands');
const { handleInlineLedgerQuery } = require('./controllers/inlineLedgerLookup');
const { handleMyChatMember, noteGroupMigration } = require('./controllers/adminJoinPrompt');
const { connectDB } = require('./config/db');
const { handleGroupMigration, waitForGroupMigration } = require('./services/groupMigration');
const { startServerFeeWatcher } = require('./services/serverFeeWatcher');
const { startAutoNoticeServer } = require('./services/autoNoticeServer');
const { startBroadcastScheduleWatcher } = require('./services/broadcastScheduleWatcher');

// Khởi tạo cache
const cache = new NodeCache({ stdTTL: 21600 }); // Cache in 6 hours

// Khởi tạo ứng dụng Express
const app = express();
app.use(express.json());

// Kết nối MongoDB
connectDB();

// Khởi tạo Telegram Bot
const token = process.env.TELEGRAM_BOT_TOKEN;
const bot = new TelegramBot(token, { polling: true });
const { installBotMessageLogger } = require('./utils/botMessageLogger');
installBotMessageLogger(bot);

// Xử lý tin nhắn (user + sticker + media…). Tin bot gửi được logger bọc _request.
bot.on('message', async (msg) => {
  try {
    if (noteGroupMigration(msg)) {
      await handleGroupMigration(bot, msg);
      return;
    }
    await waitForGroupMigration(msg.chat.id);
    await handleMessage(bot, msg, cache);
  } catch (error) {
    console.error('Error handling message:', error);
    bot.sendMessage(msg.chat.id, "处理消息时出错。请稍后再试。");
  }
});

// Bot vừa được thêm vào nhóm: xin quyền admin bằng một nút.
bot.on('my_chat_member', async (update) => {
  try {
    await handleMyChatMember(bot, update);
  } catch (error) {
    console.error('Error handling my_chat_member:', error);
  }
});

// Channel / thảo luận: log như chat thật (không chạy lệnh kế toán)
bot.on('channel_post', async (msg) => {
  try {
    const MessageLog = require('./models/MessageLog');
    const { logMessage } = require('./utils/telegramUtils');
    await logMessage(msg, token, MessageLog);
  } catch (error) {
    console.error('Error logging channel_post:', error);
  }
});

// Xử lý callback query từ inline keyboard
bot.on('callback_query', async (callbackQuery) => {
  try {
    await handleInlineButtonCallback(bot, callbackQuery);
  } catch (error) {
    console.error('Error handling callback query:', error);
  }
});

// Inline: @bot 36 hoặc @bot !2 trả link tin gốc, không gửi lệnh vào nhóm.
bot.on('inline_query', async (inlineQuery) => {
  await handleInlineLedgerQuery(bot, inlineQuery);
});

// Webhook for Telegram
app.post(`/bot${token}`, (req, res) => {
  bot.processUpdate(req.body);
  res.sendStatus(200);
});

// Import và sử dụng report routes + message logs dashboard
const reportRoutes = require('./routes/reportRoutes');
const messageLogRoutes = require('./routes/messageLogRoutes');
app.use('/', reportRoutes);
app.use('/', messageLogRoutes);

// Route trang chủ
app.get('/', (req, res) => {
  res.send('Bot is running');
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log('Bot started polling for updates');
});

// Theo dõi thanh toán phí máy chủ (/phithang, xufei)
startServerFeeWatcher(bot);
// Lịch gửi cố định (/cs) — persist Mongo, restart không mất
startBroadcastScheduleWatcher(bot);
// Nhận giao dịch thẳng từ bot "Tiền về" (/auto)
startAutoNoticeServer(bot);

// Xử lý lỗi không bắt được
process.on('unhandledRejection', (error) => {
  console.error('Unhandled Rejection:', error);
});

module.exports = { bot };
