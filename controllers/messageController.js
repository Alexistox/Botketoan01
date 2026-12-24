const axios = require('axios');
const { extractBankInfoFromImage } = require('../utils/openai');
const { getDownloadLink, logMessage } = require('../utils/telegramUtils');
const { 
  formatSmart, 
  formatRateValue, 
  isMathExpression, 
  isSingleNumber, 
  isTrc20Address,
  formatTelegramMessage
} = require('../utils/formatter');
const { isUserOwner, isUserAdmin, isUserOperator } = require('../utils/permissions');
const userTracker = require('../utils/userTracker');

const Group = require('../models/Group');
const Transaction = require('../models/Transaction');
const Card = require('../models/Card');
const User = require('../models/User');
const Config = require('../models/Config');
const MessageLog = require('../models/MessageLog');
const {
  deleteRegisteredEphemeralErrors,
  sendAndRegisterEphemeralError,
  notifyNoOperator
} = require('../utils/ephemeralBotMessages');

const {
  handleCalculateUsdtCommand,
  handleCalculateVndCommand,
  handleMathExpression,
  normalizeReportChatIdArg,
  handleReportCommand,
  handleHelpCommand,
  handleHelp2Command,
  handleStartCommand,
  handleFormatCommand,
  handlePicCommand,
  isPicModeEnabled
} = require('./utilCommands');

const {
  handleZ0Command,
  handleZ1Command,
  handleZ2Command
} = require('./p2pPriceCommands');

const {
  handleImageBankInfo,
  handleReplyImageBankInfo,
  handleBankNotificationReply,
  handlePicModeReply
} = require('./imageCommands');

const {
  handleReportWebCommand,
  handleReportHCommand
} = require('./reportCommands');

const {
  isFeeCommand,
  handlePerDepositFeeCommand
} = require('./feeCommands');

const {
  isProfitCommand,
  handleProfitCommand
} = require('./profitCommands');

const {
  isOtherBotMessage,
  handleBotNotice,
  isAlreadyAutoBooked,
  isAutoCommand,
  handleAutoCommand
} = require('./autoLedger');

const {
  handleMessageLogsCommand
} = require('./messageLogCommands');

const {
  handleQrToggleCommand,
  handleQrMessage
} = require('./qrCommands');

const {
  isCmCommandSource,
  handleBroadcastCm,
  handleBroadcastG,
  handleBroadcastGlist,
  handleBroadcastCmlist,
  handleBroadcastSend,
  handleBroadcastDm,
  handleBroadcastDg,
  handleBroadcastCs,
  handleBroadcastCslist,
  handleBroadcastDs,
  rememberMediaGroup
} = require('./broadcastCommands');


const {
  isPhiThangCommand,
  handlePhiThangCommand,
  isXufeiCommand,
  handleXufeiCommand,
  isServerFeeActive,
  buildOpenPaymentMessage,
  canControlServerFee
} = require('../services/serverFeeService');

const replyServerFeeLocked = async (bot, chatId) => {
  try {
    const payment = await buildOpenPaymentMessage('expired');
    await bot.sendMessage(chatId, payment.text, payment.html ? { parse_mode: 'HTML' } : {});
  } catch (error) {
    console.error('replyServerFeeLocked error:', error.message);
    await bot.sendMessage(chatId, '服务器费用已到期，记账已暂停。');
  }
};

const isServerFeeExemptMessage = (text) => {
  const normalized = (text || '').trim();
  if (!normalized) return true;
  if (normalized === '开始') return true;
  const first = normalized.split(/\s+/)[0].split('@')[0].toLowerCase();
  return [
    '/help',
    '/help2',
    '/start',
    '/off',
    '/st',
    '/z0',
    '/z1',
    '/z2',
    '/t',
    '/v',
    '/phithang',
    '/xufei',
    'xufei'
  ].includes(first);
};

const looksLikeLedgerOrBotCommand = (text) => {
  const normalized = (text || '').trim();
  if (!normalized) return false;
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('+') ||
    normalized.startsWith('-') ||
    normalized.startsWith('%')
  ) {
    return true;
  }
  if (
    [
      '上课',
      '结束',
      'Start',
      '开始新账单',
      'u来u来'
    ].includes(normalized)
  ) {
    return true;
  }
  if (
    normalized.startsWith('设置') ||
    normalized.startsWith('删除') ||
    normalized.startsWith('下发') ||
    normalized.startsWith('加操作') ||
    normalized.startsWith('撤销')
  ) {
    return true;
  }
  return isMathExpression(normalized) || isSingleNumber(normalized);
};


// Hàm xử lý tin nhắn chính
const handleMessage = async (bot, msg, cache) => {
  try {
    try {
      await rememberMediaGroup(msg);
    } catch (error) {
      console.error('Error remembering media group:', error.message);
    }
    // Log message to database
    await logMessage(msg, process.env.TELEGRAM_BOT_TOKEN, MessageLog);
    
    // Log tin nhắn vào console để debug
    console.log('Received message:', JSON.stringify(msg, null, 2));

    // Tin của bot khác không bao giờ được chạy như lệnh, chỉ dùng để tự ghi sổ
    if (isOtherBotMessage(msg)) {
      await handleBotNotice(bot, msg);
      return;
    }
    
    // Lấy thông tin cơ bản từ tin nhắn
    const chatId = msg.chat.id;
    if (msg.from && !msg.from.is_bot) {
      await deleteRegisteredEphemeralErrors(bot, chatId);
    }
    const userId = msg.from.id;
    const username = msg.from.username || msg.from.first_name || 'unknown';
    const firstName = msg.from.first_name || '';
    const lastName = msg.from.last_name || '';
    const timestamp = new Date();
    // Hỗ trợ caption như văn bản lệnh (ảnh + chú thích)
    const messageText = msg.text || msg.caption || '';

    // /phithang on|off và xufei — owner, chat riêng
    if (isPhiThangCommand(messageText)) {
      await handlePhiThangCommand(bot, msg);
      return;
    }
    if (isXufeiCommand(messageText)) {
      await handleXufeiCommand(bot, msg);
      return;
    }

    // Khi phí máy chủ hết hạn: khóa sổ (chặn lệnh kế toán), vẫn cho help/giá/đổi tiền
    if (
      looksLikeLedgerOrBotCommand(messageText) &&
      !isServerFeeExemptMessage(messageText) &&
      !(await isServerFeeActive()) &&
      !(await canControlServerFee(userId))
    ) {
      await replyServerFeeLocked(bot, chatId);
      return;
    }
    
    // Kiểm tra và cập nhật thông tin user nếu có thay đổi
    const userChangeResult = await userTracker.checkAndUpdateUser(bot, msg);
    if (userChangeResult && userChangeResult.hasChanged) {
      // Gửi thông báo thay đổi vào nhóm
      await bot.sendMessage(chatId, userChangeResult.message, { parse_mode: 'Markdown' });
    }

    // Nếu người dùng gửi '开始', chuyển thành '/st' để dùng chung logic
    if (messageText === '开始') {
      const modifiedMsg = { ...msg, text: '/st' };
      await handleStartCommand(bot, chatId);
      return;
    }
    
    // Xử lý thành viên mới tham gia nhóm
    if (msg.new_chat_members) {
      const newMembers = msg.new_chat_members;
      for (const member of newMembers) {
        await sendWelcomeMessage(bot, chatId, member);
      }
      return;
    }
    
    // Xử lý các lệnh liên quan đến ảnh
    if (msg.photo) {
      if (msg.caption && msg.caption === ('/c')) {
        await handleImageBankInfo(bot, msg);
        return;
      }
      
      // Xử lý lệnh + từ caption của ảnh
      if (msg.caption && msg.caption.startsWith('+')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          // Tạo tin nhắn giả với text từ caption để xử lý như lệnh + bình thường
          const modifiedMsg = { ...msg, text: msg.caption };
          await handlePlusCommand(bot, modifiedMsg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
    }
    
    // Xử lý khi người dùng reply một tin nhắn có ảnh
    if (msg.reply_to_message && msg.reply_to_message.photo && msg.text && msg.text === ('/c')) {
      await handleReplyImageBankInfo(bot, msg);
      return;
    }
    
    // Reply 1 / 3 vào tin đã tự ghi sổ: không ghi thêm lần nữa
    if (
      msg.reply_to_message &&
      ['1', '3'].includes(require('../utils/formatter').parsePicReplyAction(msg.text).digit) &&
      (await isAlreadyAutoBooked(msg)) &&
      (await isUserOperator(userId, chatId))
    ) {
      await sendAndRegisterEphemeralError(bot, chatId, '该笔已自动入账。如需重新记账，请先 /skip 该笔。', { userId });
      return;
    }

    // Xử lý khi người dùng reply "1" vào tin nhắn thông báo ngân hàng
    if (msg.reply_to_message && msg.reply_to_message.text && msg.text && msg.text === '1') {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        await handleBankNotificationReply(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // Pic mode replies: 1, 3*12, 1*x/y …
    {
      const { parsePicReplyAction } = require('../utils/formatter');
      const picReply = msg.text ? parsePicReplyAction(msg.text) : { ok: false };
      if (
        msg.reply_to_message &&
        (msg.reply_to_message.photo || msg.reply_to_message.text) &&
        picReply.ok
      ) {
        if (await isPicModeEnabled(chatId)) {
          if (await isUserOperator(userId, chatId)) {
            await handlePicModeReply(bot, msg, msg.text);
          } else {
            await notifyNoOperator(bot, chatId, userId);
          }
          return;
        }
      }
    }
    
    // Lệnh /cm từ text hoặc caption (ảnh/GIF/video)
    const textOrCaption = (msg.text || msg.caption || '').trim();
    if (textOrCaption && isCmCommandSource(textOrCaption)) {
      if (await isUserOperator(userId, chatId)) {
        await handleBroadcastCm(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }

    // Hỗ trợ /usdt trong caption media (ảnh/video/gif/document),
    // tránh bị return sớm tại nhánh !msg.text.
    if (
      !msg.text &&
      msg.caption &&
      msg.caption.trim().toLowerCase().startsWith('/usdt')
    ) {
      if (await isUserAdmin(userId)) {
        const modifiedMsg = { ...msg, text: msg.caption.trim() };
        await handleSetUsdtAddressCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // Nếu không có văn bản, không xử lý
    if (!msg.text) {
      return;
    }
    
    // Kiểm tra và đăng ký người dùng mới
    await checkAndRegisterUser(userId, username, firstName, lastName);
    
    // Xử lý các lệnh tiếng Trung
    if (messageText === '上课' || messageText === 'Start' || messageText === '开始新账单') {
      // Kiểm tra quyền Operator — clear ngay như cũ
      if (await isUserOperator(userId, chatId)) {
        await handleClearCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    if (messageText === '结束') {
      // Báo cáo Telegram phiên hiện tại (sau 上课); web dashboard dùng /report
      await handleReportCommand(bot, chatId, firstName, userId);
      return;
    }
    
    if (messageText.startsWith('设置费率')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        await handleRateCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    if (messageText.startsWith('设置汇率')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        await handleExchangeRateCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    if (messageText.startsWith('下发') || messageText.startsWith('%')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        await handlePercentCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // Kiểm tra lệnh 价格 (chỉ khi nó là từ độc lập, không phải một phần của từ khác)
    if (messageText === '价格' || 
        messageText.startsWith('价格 ') || 
        messageText.startsWith('价格/') || 
        messageText.startsWith('价格:')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        // Chuyển đổi tin nhắn để sử dụng lệnh /d
        const modifiedMsg = { ...msg };
        if (messageText === '价格') {
          modifiedMsg.text = '/d';
        } else {
          modifiedMsg.text = '/d' + messageText.substring(2);
        }
        await handleDualRateCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }

    // Lệnh 出款 — alias /d2 (出款费率/汇率); thiếu y → mặc định 1
    if (messageText === '出款' ||
        messageText.startsWith('出款 ') ||
        messageText.startsWith('出款/') ||
        messageText.startsWith('出款:') ||
        messageText.startsWith('出款：')) {
      if (await isUserOperator(userId, chatId)) {
        let rest = messageText.slice(2);
        if (rest.startsWith(':') || rest.startsWith('：') || rest.startsWith('/')) {
          rest = rest.slice(1);
        }
        rest = rest.trim();
        const modifiedMsg = { ...msg, text: rest ? `/d2 ${rest}` : '/d2' };
        await handleWithdrawRateCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }

    // Lệnh 定时 — alias /cs (lịch gửi cố định)
    if (messageText === '定时' ||
        messageText.startsWith('定时 ') ||
        messageText.startsWith('定时/') ||
        messageText.startsWith('定时:') ||
        messageText.startsWith('定时：')) {
      if (await isUserOperator(userId, chatId)) {
        let rest = messageText.slice(2);
        if (rest.startsWith(':') || rest.startsWith('：') || rest.startsWith('/')) {
          rest = rest.slice(1);
        }
        rest = rest.trim();
        const modifiedMsg = { ...msg, text: rest ? `/cs ${rest}` : '/cs' };
        await handleBroadcastCs(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // Lệnh 撤销账单 (tương đương /skip)
    if (messageText.startsWith('撤回')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        // Chuyển đổi tin nhắn để sử dụng lệnh /skip
        const modifiedMsg = { ...msg };
        if (messageText === '撤回') {
          bot.sendMessage(chatId, "指令无效。格式为：撤回 [ID] 例如: 撤回 3 或 撤回 !2");
          return;
        } else {
          modifiedMsg.text = '/skip' + messageText.substring(2);
        }
        await handleSkipCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // Lệnh quản lý operators
    if (messageText.startsWith('设置操作')) {
      // Kiểm tra quyền Admin
      if (await isUserAdmin(userId)) {
        // Chuyển đổi tin nhắn để sử dụng lệnh /op
        const modifiedMsg = { ...msg };
        const prefixLength = messageText.startsWith('设置操作') ? 4 : 5;
        // Đảm bảo luôn có một dấu cách sau /op
        modifiedMsg.text = '/op ' + messageText.substring(prefixLength).trim();
        await handleAddOperatorInGroupCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    if (messageText.startsWith('删除操作')) {
      // Kiểm tra quyền Admin
      if (await isUserAdmin(userId)) {
        // Chuyển đổi tin nhắn để sử dụng lệnh /removeop
        const modifiedMsg = { ...msg };
        // Xác định độ dài prefix
        const prefixLength = messageText.startsWith('删除操作') ? 4 : 5;
        // Đảm bảo luôn có một dấu cách sau /removeop
        modifiedMsg.text = '/removeop ' + messageText.substring(prefixLength).trim();
        await handleRemoveOperatorInGroupCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // --- Xử lý alias tiếng Trung trước khi kiểm tra lệnh bắt đầu bằng "/" ---
    if (messageText === '操作人') {
      const modifiedMsg = { ...msg, text: '/ops' };
      await handleListOperatorsCommand(bot, modifiedMsg);
      return;
    }
    if (messageText.startsWith('添加管理员')) {
      const modifiedMsg = { ...msg };
      const prefixLength = messageText.startsWith('添加管理员') ? 5 : 6;
      modifiedMsg.text = '/ad ' + messageText.substring(prefixLength).trim();
      await handleAddAdminCommand(bot, modifiedMsg);
      return;
    }
    if (messageText.startsWith('删除管理员')) {
      const modifiedMsg = { ...msg };
      const prefixLength = messageText.startsWith('删除管理员') ? 5 : 6;
      modifiedMsg.text = '/removead ' + messageText.substring(prefixLength).trim();
      await handleRemoveAdminCommand(bot, modifiedMsg);
      return;
    }
    if (messageText.startsWith('设置地址')) {
      if (await isUserAdmin(userId)) {
        const modifiedMsg = { ...msg };
        const prefixLength = 4;
        modifiedMsg.text = '/usdt ' + messageText.substring(prefixLength).trim();
        await handleSetUsdtAddressCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    if (messageText.startsWith('确认人')) {
      if (await isUserAdmin(userId)) {
        const modifiedMsg = { ...msg };
        const prefixLength = 3;
        modifiedMsg.text = '/usdtxn ' + messageText.substring(prefixLength).trim();
        await handleUsdtConfirmCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    if (messageText.startsWith('删除确认人')) {
      if (await isUserAdmin(userId)) {
        const modifiedMsg = { ...msg };
        const prefixLength = 5;
        modifiedMsg.text = '/usdtxxn ' + messageText.substring(prefixLength).trim();
        await handleUsdtRemoveConfirmCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    if (messageText.startsWith('移除确认人')) {
      if (await isUserAdmin(userId)) {
        const modifiedMsg = { ...msg };
        const prefixLength = 5;
        modifiedMsg.text = '/usdtxxn ' + messageText.substring(prefixLength).trim();
        await handleUsdtRemoveConfirmCommand(bot, modifiedMsg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    if (messageText === 'u来u来') {
      await handleGetUsdtAddressCommand(bot, msg);
      return;
    }
    if (messageText.startsWith('删除usdt')) {
      if (await isUserAdmin(userId)) {
        await handleRemoveUsdtCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    // --- Kết thúc alias tiếng Trung ---
    
    // Xử lý các lệnh bắt đầu bằng "/"
    if (messageText.startsWith('/')) {
      const slashFirst = messageText.trim().split(/\s+/)[0].split('@')[0];
      
      if (slashFirst === '/glist') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastGlist(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (slashFirst === '/cmlist') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastCmlist(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (slashFirst === '/send') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastSend(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (slashFirst === '/g') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastG(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (slashFirst === '/dm') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastDm(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (slashFirst === '/dg') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastDg(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      if (slashFirst === '/cs') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastCs(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      if (slashFirst === '/cslist') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastCslist(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      if (slashFirst === '/ds') {
        if (await isUserOperator(userId, chatId)) {
          await handleBroadcastDs(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText === '/start') {
        bot.sendMessage(chatId, "欢迎使用交易管理机器人！");
        return;
      }
      
      if (slashFirst === '/help2') {
        await handleHelp2Command(bot, chatId);
        return;
      }

      if (messageText === '/help') {
        await handleHelpCommand(bot, chatId);
        return;
      }

      if (messageText === '/off') {
        bot.sendMessage(chatId, "感谢大家的辛勤付出，祝大家发财！ 💰💸🍀");
        return;
      }
      
      // Các lệnh quản lý admin - chỉ owner
      if (messageText.startsWith('/ad ')) {
        await handleAddAdminCommand(bot, msg);
        return;
      }
      
      if (messageText.startsWith('/removead ')) {
        await handleRemoveAdminCommand(bot, msg);
        return;
      }
      
      if (messageText === '/admins') {
        await handleListAdminsCommand(bot, msg);
        return;
      }
      
      // Lệnh liệt kê danh sách nhóm
      if (messageText === '/listgroups') {
        await handleListGroupsCommand(bot, msg);
        return;
      }
      
      // Các lệnh quản lý operator - admin và owner
      if (messageText.startsWith('/op ')) {
        await handleAddOperatorInGroupCommand(bot, msg);
        return;
      }
      
      if (messageText.startsWith('/removeop ')) {
        await handleRemoveOperatorInGroupCommand(bot, msg);
        return;
      }
      
      if (messageText === '/ops') {
        await handleListOperatorsCommand(bot, msg);
        return;
      }
      
      if (messageText.startsWith('/m ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleCurrencyUnitCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      // Lệnh chuyển đổi tiền tệ - tất cả user
      if (messageText.startsWith('/t ')) {
        await handleCalculateUsdtCommand(bot, msg);
        return;
      }
      
      if (messageText.startsWith('/v ')) {
        await handleCalculateVndCommand(bot, msg);
        return;
      }

      // Giá P2P USDT/VND cột mua mức 100tr, bỏ qua thương nhân đầu
      if (slashFirst === '/z0') {
        await handleZ0Command(bot, msg);
        return;
      }
      if (slashFirst === '/z1') {
        await handleZ1Command(bot, msg);
        return;
      }
      if (slashFirst === '/z2') {
        await handleZ2Command(bot, msg);
        return;
      }
      
      if (messageText === '/nid' || messageText.startsWith('/nid ') || messageText.startsWith('/nid@')) {
        await handleSetLedgerIdCommand(bot, msg);
        return;
      }

      if (messageText.startsWith('/skip ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleSkipCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText.startsWith('/d ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleDualRateCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (isFeeCommand(messageText)) {
        await handlePerDepositFeeCommand(bot, msg);
        return;
      }

      if (isProfitCommand(messageText)) {
        await handleProfitCommand(bot, msg);
        return;
      }

      if (isAutoCommand(messageText)) {
        await handleAutoCommand(bot, msg);
        return;
      }

      if (messageText.startsWith('/d2 ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleWithdrawRateCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText.startsWith('/qr ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleQrToggleCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText.startsWith('/x ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleHideCardCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText.startsWith('/sx ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleShowCardCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText === '/hiddenCards') {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleListHiddenCardsCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText.startsWith('/delete')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleDeleteCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      // Lệnh quản lý inline buttons
      if (messageText.startsWith('/inline ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleAddInlineCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText.startsWith('/removeinline ')) {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleRemoveInlineCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText === '/buttons') {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await displayInlineButtons(bot, chatId);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      // Lệnh thiết lập địa chỉ USDT - chỉ admin và owner
      if (messageText.startsWith('/usdt ')) {
        if (await isUserAdmin(userId)) {
          await handleSetUsdtAddressCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      if (messageText === '/u') {
        await handleGetUsdtAddressCommand(bot, msg);
        return;
      }
      
      if (messageText === '/users') {
        await handleListUsersCommand(bot, msg);
        return;
      }
      
      {
        const reportParts = messageText.trim().split(/\s+/).filter(Boolean);
        const reportCmd = reportParts[0] ? reportParts[0].split('@')[0] : '';
        if (reportCmd === '/report' || reportCmd === '/report1') {
          // /report h [群组ID] — lịch sử rich/Excel theo từng phiên 上课
          const histArg = reportParts[1] && String(reportParts[1]).toLowerCase();
          if (reportCmd === '/report' && histArg === 'h') {
            let reportHOpts = {};
            if (reportParts.length >= 3) {
              const targetId = normalizeReportChatIdArg(reportParts[2]);
              if (!targetId) {
                bot.sendMessage(
                  chatId,
                  "无效的群组 ID。示例：`/report h -1001234567890` 或 `/report h 1234567890`"
                );
                return;
              }
              reportHOpts = { reportChatId: targetId };
            }
            await handleReportHCommand(bot, msg, reportHOpts);
            return;
          }
          // /report [群组ID] — website dashboard (thay /report1)
          let reportWebOpts = {};
          if (reportCmd === '/report' && reportParts.length >= 2) {
            const targetId = normalizeReportChatIdArg(reportParts[1]);
            if (!targetId) {
              bot.sendMessage(
                chatId,
                "无效的群组 ID。示例：`/report -1001234567890` 或 `/report 1234567890`"
              );
              return;
            }
            reportWebOpts = { reportChatId: targetId };
          }
          await handleReportWebCommand(bot, msg, reportWebOpts);
          return;
        }
      }

      if (slashFirst === '/messagelogs') {
        await handleMessageLogsCommand(bot, msg);
        return;
      }
      
      if (messageText.startsWith('/format')) {
        await handleFormatCommand(bot, msg);
        return;
      }
      
      if (messageText.startsWith('/pic ')) {
        // Có ID nhóm thì handlePicCommand tự kiểm tra quyền ở nhóm đích
        if (/^\/pic\s+-?\d+(\s|$)/.test(messageText) || await isUserOperator(userId, chatId)) {
          await handlePicCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      // Lệnh thiết lập owner - chỉ owner
      if (messageText.startsWith('/setowner')) {
        if (await isUserOwner(userId)) {
          await handleSetOwnerCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      // Lệnh xóa operator - chỉ owner bảo trì
      if (messageText.startsWith('/remove ')) {
        if (await isUserOwner(userId)) {
          await handleRemoveCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }
      
      // Lệnh migrate data - chỉ owner bảo trì
      if (messageText === '/migrate') {
        if (await isUserOwner(userId)) {
          await handleMigrateDataCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      // Thêm xử lý cho lệnh /onbut và /offbut
      if (messageText === '/onbut') {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleEnableButtonsCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      if (messageText === '/offbut') {
        // Kiểm tra quyền Operator
        if (await isUserOperator(userId, chatId)) {
          await handleDisableButtonsCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      if (messageText === '/st') {
        await handleStartCommand(bot, chatId);
        return;
      }

      // Xử lý lệnh /chat
      if (messageText.startsWith('/chat')) {
        await handleChatWithButtons2Command(bot, msg);
        return;
      }

      // Lệnh xác nhận địa chỉ USDT - chỉ admin và owner
      if (messageText.startsWith('/usdtxn')) {
        if (await isUserAdmin(userId)) {
          await handleUsdtConfirmCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      // Lệnh xóa xác nhận địa chỉ USDT - chỉ admin và owner
      if (messageText.startsWith('/usdtxxn')) {
        if (await isUserAdmin(userId)) {
          await handleUsdtRemoveConfirmCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

      if (messageText.startsWith('/rmusdt')) {
        if (await isUserAdmin(userId)) {
          await handleRemoveUsdtCommand(bot, msg);
        } else {
          await notifyNoOperator(bot, chatId, userId);
        }
        return;
      }

    }
    // Xử lý lệnh /inline2
    if (messageText.startsWith('/inline2 ')) {
      await handleAddInline2Command(bot, msg);
      return;
    }
    // Xử lý lệnh /removeinline2
    if (messageText.startsWith('/removeinline2 ')) {
      await handleRemoveInline2Command(bot, msg);
      return;
    }
    // Xử lý lệnh /buttons2
    if (messageText === '/buttons2') {
      await handleButtons2Command(bot, msg);
      return;
    }
    
    // Xử lý tin nhắn + và -
    if (messageText.startsWith('+')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        await handlePlusCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    if (messageText.startsWith('-')) {
      // Kiểm tra quyền Operator
      if (await isUserOperator(userId, chatId)) {
        await handleMinusCommand(bot, msg);
      } else {
        await notifyNoOperator(bot, chatId, userId);
      }
      return;
    }
    
    // Xử lý biểu thức toán học
    if (isMathExpression(messageText)) {
      if (!isSingleNumber(messageText)) {
        await handleMathExpression(bot, chatId, messageText, firstName);
        return;
      }
    }
    
    // Thêm xử lý media + caption cho lệnh /usdt
    if ((msg.photo || msg.video || msg.animation || msg.sticker) && msg.caption && msg.caption.match(/^T.{33}$/)) {
      // Nếu caption là địa chỉ USDT hợp lệ
      await handleSetUsdtAddressCommand(bot, msg);
      return;
    }
    // Nếu là reply vào media và text là /usdt <address>
    if (msg.reply_to_message && (msg.reply_to_message.photo || msg.reply_to_message.video || msg.reply_to_message.animation || msg.reply_to_message.sticker) && msg.text && msg.text.startsWith('/usdt ')) {
      await handleSetUsdtAddressCommand(bot, msg);
      return;
    }
    
    // Xử lý tin nhắn QR (nếu QR mode được bật)
    if (messageText && !messageText.startsWith('/') && !messageText.startsWith('+') && !messageText.startsWith('-')) {
      const qrHandled = await handleQrMessage(bot, msg);
      if (qrHandled) {
        return;
      }
    }
  } catch (error) {
    console.error('Error in handleMessage:', error);
  }
};

// Hàm kiểm tra và đăng ký người dùng mới
const checkAndRegisterUser = async (userId, username, firstName, lastName) => {
  try {
    let user = await User.findOne({ userId: userId.toString() });
    
    if (!user) {
      // Kiểm tra xem đã có owner chưa
      const ownerExists = await User.findOne({ isOwner: true });
      
      // Nếu chưa có owner, user đầu tiên sẽ là owner và admin
      const isFirstUser = !ownerExists;
      
      user = new User({
        userId: userId.toString(),
        username,
        firstName,
        lastName,
        isOwner: isFirstUser,
        isAdmin: isFirstUser,
        groupPermissions: []
      });
      
      await user.save();
      
      if (isFirstUser) {
        console.log(`User ${username} (ID: ${userId}) is now the bot owner and admin`);
      }
    }
    
    return user;
  } catch (error) {
    console.error('Error in checkAndRegisterUser:', error);
    return null;
  }
};

// Hàm gửi tin nhắn chào mừng
const sendWelcomeMessage = async (bot, chatId, member) => {
  const welcomeName = member.first_name;
  const welcomeMessage = `欢迎 ${welcomeName} 加入群组！! 🎉`;
  bot.sendMessage(chatId, welcomeMessage);
};

// Phần còn lại của file sẽ import các controller khác
const { 
  handleClearCommand,
  handleSetLedgerIdCommand,
  handleRateCommand,
  handleExchangeRateCommand,
  handleDualRateCommand,
  handleWithdrawRateCommand,
  handleDeleteCommand
} = require('./groupCommands');

const {
  handlePlusCommand,
  handleMinusCommand,
  handlePercentCommand,
  handleSkipCommand
} = require('./transactionCommands');

const {
  handleHideCardCommand,
  handleShowCardCommand,
  handleListHiddenCardsCommand
} = require('./cardCommands');

const {
  handleListUsersCommand,
  handleCurrencyUnitCommand,
  handleSetUsdtAddressCommand,
  handleSetOwnerCommand,
  handleRemoveCommand,
  handleMigrateDataCommand,
  handleAddAdminCommand,
  handleRemoveAdminCommand,
  handleListAdminsCommand,
  handleAddOperatorInGroupCommand,
  handleRemoveOperatorInGroupCommand,
  handleListOperatorsCommand,
  handleListGroupsCommand,
  handleAddInlineCommand,
  handleRemoveInlineCommand,
  displayInlineButtons,
  handleGetUsdtAddressCommand,
  handleEnableButtonsCommand,
  handleDisableButtonsCommand,
  handleAddInline2Command,
  handleRemoveInline2Command,
  handleButtons2Command,
  handleChatWithButtons2Command,
  handleUsdtConfirmCommand,
  handleUsdtRemoveConfirmCommand,
  handleRemoveUsdtCommand
} = require('./userCommands');

module.exports = {
  handleMessage
}; 