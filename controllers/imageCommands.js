const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { extractBankInfoFromImage, extractMoneyAmountFromImage } = require('../utils/openai');
const { getDownloadLink } = require('../utils/telegramUtils');
const { extractMoneyFromText, extractTransactionAmount } = require('../utils/textParser');
const {
  sendAndRegisterEphemeralError
} = require('../utils/ephemeralBotMessages');
const { startTyping } = require('../utils/chatAction');

/**
 * Xử lý lệnh trích xuất thông tin ngân hàng từ ảnh
 */
const handleImageBankInfo = async (bot, msg) => {
  const chatId = msg.chat.id;
  const stopTyping = startTyping(bot, chatId);
  try {
    // Lấy ảnh có độ phân giải cao nhất
    const photos = msg.photo;
    const photoFileId = photos[photos.length - 1].file_id;
    
    // Lấy đường dẫn tải ảnh
    const downloadUrl = await getDownloadLink(photoFileId, process.env.TELEGRAM_BOT_TOKEN);
    
    if (!downloadUrl) {
      await sendAndRegisterEphemeralError(bot, chatId, "❌ 无法获取图片文件信息.", { userId: msg.from.id });
      return;
    }
    
    // Tải ảnh
    const response = await axios.get(downloadUrl, { responseType: 'arraybuffer' });
    const imageBuffer = Buffer.from(response.data);
    
    // Trích xuất thông tin ngân hàng từ ảnh
    const bankInfo = await extractBankInfoFromImage(imageBuffer);
    
    if (bankInfo) {
      const currentDate = new Date().toLocaleDateString('vi-VN');
      
      // Tạo mã theo định dạng yêu cầu: 1 chữ cái + 2 số
      const randomLetter = String.fromCharCode(65 + Math.floor(Math.random() * 26)); // A-Z
      const randomNumber = Math.floor(Math.random() * 100).toString().padStart(2, '0'); // 00-99
      const uniqueCode = randomLetter + randomNumber;
      
      // Tạo tin nhắn
      const formattedMessage = 
        `${uniqueCode} - ${currentDate}\n` +
        `${bankInfo.bankName || "[未找到]"}\n` +
        `${bankInfo.bankNameEnglish || "[未找到]"}\n` +
        `${bankInfo.accountNumber || "[未找到]"}\n` +
        `${bankInfo.accountName || "[未找到]"}`;
      
      bot.sendMessage(chatId, formattedMessage);
    } else {
      await sendAndRegisterEphemeralError(bot, chatId, "❌ 无法从该图片识别出银行账户信息.", { userId: msg.from.id });
    }
  } catch (error) {
    console.error('Error in handleImageBankInfo:', error);
    await sendAndRegisterEphemeralError(bot, msg.chat.id, "处理图片时出错，请重试。", { userId: msg.from.id });
  } finally {
    stopTyping();
  }
};

/**
 * Xử lý lệnh trích xuất thông tin ngân hàng từ ảnh được reply
 */
const handleReplyImageBankInfo = async (bot, msg) => {
  const chatId = msg.chat.id;

  // Kiểm tra nếu tin nhắn được reply có chứa ảnh
  if (!msg.reply_to_message || !msg.reply_to_message.photo) {
    await sendAndRegisterEphemeralError(bot, chatId, "❌ 请回复一条含有图片的消息。", { userId: msg.from.id });
    return;
  }

  const stopTyping = startTyping(bot, chatId);
  try {
    // Lấy ảnh có độ phân giải cao nhất từ tin nhắn được reply
    const photos = msg.reply_to_message.photo;
    const photoFileId = photos[photos.length - 1].file_id;
    
    // Lấy đường dẫn tải ảnh
    const downloadUrl = await getDownloadLink(photoFileId, process.env.TELEGRAM_BOT_TOKEN);
    
    if (!downloadUrl) {
      await sendAndRegisterEphemeralError(bot, chatId, "❌ 无法获取图片文件信息.", { userId: msg.from.id });
      return;
    }
    
    // Tải ảnh
    const response = await axios.get(downloadUrl, { responseType: 'arraybuffer' });
    const imageBuffer = Buffer.from(response.data);
    
    // Trích xuất thông tin ngân hàng từ ảnh
    const bankInfo = await extractBankInfoFromImage(imageBuffer);
    
    if (bankInfo) {
      const currentDate = new Date().toLocaleDateString('vi-VN');
      
      // Tạo mã theo định dạng yêu cầu: 1 chữ cái + 2 số
      const randomLetter = String.fromCharCode(65 + Math.floor(Math.random() * 26)); // A-Z
      const randomNumber = Math.floor(Math.random() * 100).toString().padStart(2, '0'); // 00-99
      const uniqueCode = randomLetter + randomNumber;
      
      // Tạo tin nhắn
      const formattedMessage = 
        `${uniqueCode} - ${currentDate}\n` +
        `${bankInfo.bankName || "[未找到]"}\n` +
        `${bankInfo.bankNameEnglish || "[未找到]"}\n` +
        `${bankInfo.accountNumber || "[未找到]"}\n` +
        `${bankInfo.accountName || "[未找到]"}`;
      
      bot.sendMessage(chatId, formattedMessage);
    } else {
      await sendAndRegisterEphemeralError(bot, chatId, "❌ 无法从该图片识别出银行账户信息.", { userId: msg.from.id });
    }
  } catch (error) {
    console.error('Error in handleReplyImageBankInfo:', error);
    await sendAndRegisterEphemeralError(bot, msg.chat.id, "处理图片时出错，请重试。", { userId: msg.from.id });
  } finally {
    stopTyping();
  }
};





/**
 * Xử lý khi reply "1" vào tin nhắn thông báo ngân hàng
 */
const handleBankNotificationReply = async (bot, msg) => {
  try {
    const chatId = msg.chat.id;
    
    // Kiểm tra nếu tin nhắn được reply có chứa text
    if (!msg.reply_to_message || !msg.reply_to_message.text) {
      await sendAndRegisterEphemeralError(bot, chatId, "❌ 请回复一条含有文字的消息。", { userId: msg.from.id });
      return;
    }
    
    const repliedText = msg.reply_to_message.text;
    
    // Kiểm tra tin nhắn có phải là thông báo ngân hàng không
    const isBankNotification = isBankNotificationMessage(repliedText);
    
    if (!isBankNotification) {
      return;
    }
    
    // Thông báo đang xử lý
    const processingMsg = await bot.sendMessage(chatId, "⏳ 正在识别银行通知中的金额…");
    
    // Trích xuất số tiền (ưu tiên biên lai / tiền vào; fallback dùng parser chung)
    const moneyAmount = extractTransactionAmount(repliedText);
    
    // Xóa tin nhắn xử lý
    bot.deleteMessage(chatId, processingMsg.message_id);
    
    if (moneyAmount && moneyAmount > 0) {
      // messageId giao dịch = tin được reply (link id trong báo cáo); xóa tin "1" sau khi + xong
      const fakeMsg = {
        ...msg,
        text: `+${moneyAmount}`,
        chat: { id: chatId },
        from: msg.from,
        message_id: msg.reply_to_message.message_id,
        _deleteReplyTriggerMessageId: msg.message_id
      };
      
      // Import và gọi function xử lý lệnh +
      const { handlePlusCommand } = require('./transactionCommands');
      await handlePlusCommand(bot, fakeMsg);
      
    } else {
    }
    
  } catch (error) {
    console.error('Error in handleBankNotificationReply:', error);
    await sendAndRegisterEphemeralError(bot, msg.chat.id, "处理银行通知回复时出错，请重试。", { userId: msg.from.id });
  }
};

/**
 * Kiểm tra tin nhắn có phải là thông báo ngân hàng không
 */
const isBankNotificationMessage = (text) => {
  if (!text || typeof text !== 'string') {
    return false;
  }
  
  // Các từ khóa thông báo ngân hàng tiếng Việt
  const vietnameseBankKeywords = [
    'tiền vào', 'tiền ra', 'tài khoản', 'số dư', 'chuyển khoản', 'giao dịch',
    'ngân hàng', 'ATM', 'internet banking', 'mobile banking',
    'chuyển tiền', 'nạp tiền', 'rút tiền', 'thanh toán',
    'ACB', 'Vietcombank', 'Techcombank', 'BIDV', 'VietinBank', 'Agribank',
    'Sacombank', 'MB Bank', 'VPBank', 'TPBank', 'HDBank', 'SHB',
    'nội dung ck', 'nội dung CK', 'số tk', 'số tài khoản',
    'lúc:', 'thời gian:', 'ngày:', 'gio:', 'giờ:'
  ];
  
  // Các từ khóa thông báo ngân hàng tiếng Anh
  const englishBankKeywords = [
    'account', 'balance', 'transfer', 'deposit', 'withdrawal', 'transaction',
    'bank', 'banking', 'payment', 'received', 'sent', 'credited', 'debited',
    'available balance', 'current balance', 'account number', 'ref no',
    'reference number', 'transaction id', 'txn id'
  ];
  
  // Các từ khóa thông báo ngân hàng tiếng Trung
  const chineseBankKeywords = [
    '入账', '入款', '出账', '转账', '余额', '账户', '银行', '支付', '收款', '付款',
    '交易', '流水', '账单', '汇款', '存款', '取款', '充值', '时间', '备注'
  ];
  
  // Patterns cho format số tiền và thời gian
  const moneyPattern = /[\d,]+\.?\d*\s*(?:đ|vnd|usd|usdt|yuan|rmb|元)/i;
  const timePattern = /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}|\d{2}:\d{2}:\d{2}|\d{2}\/\d{2}\/\d{4}/;
  const accountPattern = /\d{8,}/; // Số tài khoản thường có ít nhất 8 chữ số
  
  const textLower = text.toLowerCase();
  
  // Kiểm tra có từ khóa ngân hàng không
  const hasVietnameseKeywords = vietnameseBankKeywords.some(keyword => textLower.includes(keyword));
  const hasEnglishKeywords = englishBankKeywords.some(keyword => textLower.includes(keyword));
  const hasChineseKeywords = chineseBankKeywords.some(keyword => text.includes(keyword));
  
  // Kiểm tra có pattern tiền/thời gian/tài khoản không
  const hasMoneyPattern = moneyPattern.test(text);
  const hasTimePattern = timePattern.test(text);
  const hasAccountPattern = accountPattern.test(text);
  
  // Tin nhắn được coi là thông báo ngân hàng nếu:
  // 1. Có từ khóa ngân hàng VÀ có pattern tiền hoặc tài khoản
  // 2. Có ít nhất 2 trong 3 patterns (tiền, thời gian, tài khoản)
  const hasBankKeywords = hasVietnameseKeywords || hasEnglishKeywords || hasChineseKeywords;
  const hasMultiplePatterns = [hasMoneyPattern, hasTimePattern, hasAccountPattern].filter(Boolean).length >= 2;
  
  return (hasBankKeywords && (hasMoneyPattern || hasAccountPattern)) || hasMultiplePatterns;
};

/**
 * Xử lý reply 1, 2, 3 trong chế độ pic mode
 */
const handlePicModeReply = async (bot, msg, replyNumber) => {
  const chatId = msg.chat.id;
  const { parsePicReplyAction, buildPicCommandText } = require('../utils/formatter');
  // msg.text có thể là "3*12"; replyNumber legacy "1"|"2"|"3"
  const action = parsePicReplyAction(msg.text || replyNumber || '');
  const tryDeletePicTriggerMessage = async () => {
    try {
      await bot.deleteMessage(chatId, msg.message_id);
    } catch (_) {
      /* Bot cần quyền xóa; tin có thể quá 48h */
    }
  };

  try {
    if (!action.ok) {
      await tryDeletePicTriggerMessage();
      return;
    }
    // Kiểm tra nếu tin nhắn được reply có chứa ảnh hoặc text
    if (!msg.reply_to_message || (!msg.reply_to_message.photo && !msg.reply_to_message.text)) {
      await sendAndRegisterEphemeralError(bot, chatId, "❌ 请回复一条含有图片或文字的消息", { userId: msg.from.id });
      await tryDeletePicTriggerMessage();
      return;
    }
    
    let moneyAmount = null;

    // Ảnh đơn hoặc cả album: mỗi ảnh một lệnh
    if (msg.reply_to_message.photo) {
      const { listPicAlbumPhotos, claimAlbumPicPhoto, releaseAlbumPicPhoto } = require('../utils/broadcastAlbum');
      const albumPhotos = await listPicAlbumPhotos(msg.reply_to_message);
      if (!albumPhotos.length) {
        await sendAndRegisterEphemeralError(bot, chatId, "❌ 无法获取图片文件信息.", { userId: msg.from.id });
        await tryDeletePicTriggerMessage();
        return;
      }
      const stopTyping = startTyping(bot, chatId);
      let booked = 0;
      let skippedDup = 0;
      const albumKey = msg.reply_to_message.media_group_id
        ? [chatId, msg.reply_to_message.media_group_id, msg.from && msg.from.id, action.digit, action.rateSuffix || ''].join(':')
        : '';
      try {
        const { handlePlusCommand, handleMinusCommand, handlePercentCommand } = require('./transactionCommands');
        for (const item of albumPhotos) {
          const claimKey = albumKey ? `${albumKey}:${item.messageId}` : '';
          if (claimKey && !claimAlbumPicPhoto(claimKey)) {
            skippedDup += 1;
            continue;
          }
          let keepClaim = false;
          try {
            let amount = item.caption ? extractMoneyFromText(item.caption) : null;
            if (!amount || amount <= 0) {
              const downloadUrl = await getDownloadLink(item.fileId, process.env.TELEGRAM_BOT_TOKEN);
              if (!downloadUrl) continue;
              const response = await axios.get(downloadUrl, { responseType: 'arraybuffer' });
              amount = await extractMoneyAmountFromImage(Buffer.from(response.data));
            }
            if (!amount || amount <= 0) continue;
            keepClaim = true;
            const fakeMsg = {
              ...msg,
              text: buildPicCommandText(action.digit, amount, action.rateSuffix),
              chat: { id: chatId },
              from: msg.from,
              message_id: item.messageId,
              _deleteReplyTriggerMessageId: msg.message_id
            };
            switch (action.digit) {
              case '1':
                await handlePlusCommand(bot, fakeMsg);
                break;
              case '2':
                await handlePercentCommand(bot, fakeMsg);
                break;
              case '3':
                await handleMinusCommand(bot, fakeMsg);
                break;
              default:
                break;
            }
            booked += 1;
          } catch (itemError) {
            keepClaim = false;
            console.error('Pic album item failed:', item.messageId, itemError.message);
          } finally {
            if (claimKey && !keepClaim) releaseAlbumPicPhoto(claimKey);
          }
        }
      } finally {
        stopTyping();
      }
      if (!booked && !skippedDup) {
        await sendAndRegisterEphemeralError(bot, chatId, "❌ 无法从该图片识别出金额信息。", { userId: msg.from.id });
        await tryDeletePicTriggerMessage();
      } else if (!booked) {
        await tryDeletePicTriggerMessage();
      }
      return;
    }
    // Xử lý text
    else if (msg.reply_to_message.text) {
      // Thông báo cho người dùng biết đang xử lý text
      const processingMsg = await bot.sendMessage(chatId, "⏳ 正在识别文字中的金额…");
      
      // Trích xuất số tiền từ text
      const repliedText = msg.reply_to_message.text;
      moneyAmount = isBankNotificationMessage(repliedText)
        ? extractTransactionAmount(repliedText)
        : extractMoneyFromText(repliedText);
      
      // Xóa tin nhắn xử lý
      bot.deleteMessage(chatId, processingMsg.message_id);
    }
    
    if (moneyAmount && moneyAmount > 0) {
      const commandText = buildPicCommandText(action.digit, moneyAmount, action.rateSuffix);

      // messageId giao dịch = tin được reply (ảnh/biên lai); xóa tin "1"/"2"/"3" sau khi lệnh xong
      const fakeMsg = {
        ...msg,
        text: commandText,
        chat: { id: chatId },
        from: msg.from,
        message_id: msg.reply_to_message.message_id,
        _deleteReplyTriggerMessageId: msg.message_id
      };
      
      // Import và gọi function xử lý lệnh tương ứng
      const { handlePlusCommand, handleMinusCommand, handlePercentCommand } = require('./transactionCommands');
      
      switch (action.digit) {
        case '1':
          await handlePlusCommand(bot, fakeMsg);
          break;
        case '2':
          await handlePercentCommand(bot, fakeMsg);
          break;
        case '3':
          await handleMinusCommand(bot, fakeMsg);
          break;
      }
      
    } else {
      const messageType = msg.reply_to_message.photo ? '图片' : '文字';
      await sendAndRegisterEphemeralError(bot, chatId, `❌ 无法从该${messageType}识别出金额信息。`, { userId: msg.from.id });
      await tryDeletePicTriggerMessage();
    }
  } catch (error) {
    console.error('Error in handlePicModeReply:', error);
    await sendAndRegisterEphemeralError(bot, msg.chat.id, "处理图片模式回复时出错，请重试。", { userId: msg.from.id });
    await tryDeletePicTriggerMessage();
  }
};

module.exports = {
  handleImageBankInfo,
  handleReplyImageBankInfo,
  handleBankNotificationReply,
  handlePicModeReply
}; 