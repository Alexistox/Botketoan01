const Group = require('../models/Group');
const Transaction = require('../models/Transaction');
const Card = require('../models/Card');
const Config = require('../models/Config');
const { formatSmart, formatRateValue, formatRateFactor, formatDepositRateSuffix, formatTelegramMessage, formatWithdrawRateMessage, formatSenderForReportMarkdown, isSingleNumber, isValidNumber, parseSpecialNumber, evaluateSpecialExpression, parsePlusAmountRateExpr, resolvePlusXyDefaults, resolveMinusXyDefaults, formatDateUS, formatTimeString, formatTimeShort, getUserNumberFormat, getGroupNumberFormat } = require('../utils/formatter');
const { attachPerDepositFee } = require('../utils/perDepositFee');
const { getDepositHistory, getPaymentHistory, getCardSummary } = require('./groupCommands');
const { getButtonsStatus, getInlineKeyboard } = require('./userCommands');
const { publishLiveReport, PAYMENT_PAGE_SIZE } = require('../utils/liveReport');
const { takeNextDepositDisplayId, findDepositTransactionById } = require('../utils/ledgerIds');
const { sendPrivateNotice } = require('../utils/ephemeralBotMessages');

/** Sau khi +/-/下发 thành công: xóa tin reply "1"/"2"/"3" (pic / bank). */
const maybeDeleteReplyTriggerMessage = async (bot, chatId, msg) => {
  const triggerId = msg._deleteReplyTriggerMessageId;
  if (triggerId == null) return;
  try {
    await bot.deleteMessage(chatId, triggerId);
  } catch (_) {
    /* Bot cần quyền xóa; tin có thể quá 48h */
  }
};

/**
 * Xử lý lệnh thêm tiền (+)
 */
const handlePlusCommand = async (bot, msg) => {
  try {
    const chatId = msg.chat.id;
    const senderName = msg.from.first_name;
    const senderTgId = msg.from?.id;
    const senderUsername = msg.from?.username || null;
    const senderMd = formatSenderForReportMarkdown(senderName, senderTgId, senderUsername);
    const messageText = msg.text;
    const messageId = msg.message_id.toString();
    
    // Phân tích tin nhắn
    const parts = messageText.split('+');
    if (parts.length !== 2) {
      bot.sendMessage(chatId, "指令无效。格式为：+数字 或 +数字 [卡号] [额度]");
      return;
    }
    
    // Xử lý các tham số (+14000 *12 /y CARD … — gộp khoảng trắng quanh */ trước khi tách)
    const normalizedPlus = parts[1].trim().replace(/\s*([*/])\s*/g, '$1');
    const inputParts = normalizedPlus.split(/\s+/);
    const expr = inputParts[0];
    const cardCode = inputParts.length > 1 ? inputParts[1].toUpperCase() : '';
    const cardLimit = inputParts.length > 2 ? parseSpecialNumber(inputParts[2]) : 0;

    // amount*费率/汇率 (mode mới) hoặc amount thuần — *12 = 费率 12%
    const parsedPlus = parsePlusAmountRateExpr(expr);
    if (!parsedPlus.ok) {
      bot.sendMessage(chatId, "指令无效。格式为：+数字 或 +数字*费率/汇率 或 +数字 [卡号] [额度]");
      return;
    }
    const amountVND = parsedPlus.amount;
    if (isNaN(amountVND)) {
      bot.sendMessage(chatId, "");
      return;
    }

    // Tìm hoặc tạo group
    let group = await Group.findOne({ chatId: chatId.toString() });
    if (!group) {
      await sendPrivateNotice(bot, { chatId, userId: msg.from && msg.from.id, text: "请设置汇率，费率（用 /d 费率/汇率）" });
      return;
    }
    // Đường cũ (+số thuần): vẫn cần exchangeRate. Mode *x/y: y mặc định = 1 nếu chưa /d
    if (!parsedPlus.rateMode && !group.exchangeRate) {
      await sendPrivateNotice(bot, { chatId, userId: msg.from && msg.from.id, text: "请设置汇率，费率（用 /d 费率/汇率）" });
      return;
    }
    // Lấy đơn vị tiền tệ
    const configCurrency = await Config.findOne({ key: `CURRENCY_UNIT_${chatId}` });
    const currencyUnit = configCurrency ? configCurrency.value : 'USDT';

    // Bỏ qua giao dịch +0
    if (amountVND === 0) {
      // Chỉ hiển thị thông tin hiện tại mà không ghi nhận giao dịch
      const todayDate = new Date();
      const depositData = await getDepositHistory(chatId);
      const paymentData = await getPaymentHistory(chatId);
      const cardSummary = await getCardSummary(chatId);
      
      // Lấy format của người dùng trong nhóm này
      const userFormat = await getGroupNumberFormat(chatId);
      
      // Tạo response JSON
      const responseData = {
        date: formatDateUS(todayDate),
        depositData,
        paymentData,
        rate: formatRateValue(group.rate) + "%",
        exchangeRate: formatRateValue(group.exchangeRate),
        totalAmount: formatSmart(group.totalVND),
        totalUSDT: formatSmart(group.totalUSDT),
        totalDepositUSDT: formatSmart(group.totalDepositUSDT || 0),
        totalDepositVND: formatSmart(group.totalDepositVND || 0),
        totalWithdrawUSDT: formatSmart(group.totalWithdrawUSDT || 0),
        totalWithdrawVND: formatSmart(group.totalWithdrawVND || 0),
        paidUSDT: formatSmart(group.usdtPaid),
        remainingUSDT: formatSmart(group.remainingUSDT),
        currencyUnit,
        cards: cardSummary
      };
      
      // Kiểm tra nếu có withdraw rate để hiển thị thông tin đầy đủ
      const hasWithdrawRate = group.withdrawRate !== null && group.withdrawExchangeRate !== null;
      if (hasWithdrawRate) {
        responseData.withdrawRate = formatRateValue(group.withdrawRate) + "%";
        responseData.withdrawExchangeRate = formatRateValue(group.withdrawExchangeRate);
      }
      
      // Format và gửi tin nhắn - sử dụng formatter phù hợp
      await attachPerDepositFee(responseData, group);
      const response = hasWithdrawRate ? 
        formatWithdrawRateMessage(responseData, userFormat) : 
        formatTelegramMessage(responseData, userFormat);
      
      // Kiểm tra trạng thái hiển thị buttons
      const showButtons = await getButtonsStatus(chatId);
      const keyboard = showButtons ? await getInlineKeyboard(chatId) : null;
      
      await publishLiveReport(bot, group, chatId, response, {
        parse_mode: 'HTML',
        reply_markup: keyboard
      }, depositData);
      await maybeDeleteReplyTriggerMessage(bot, chatId, msg);
      return;
    }
   
    
    // Tính USDT: mode *费率/汇率 → amount*(1-rate%/100)/y; +số thuần → (amount/y)*(1-rate/100)
    let xValue;
    let yValue;
    let rateFactor;
    let newUSDT;
    let storedRate;

    if (parsedPlus.rateMode) {
      const resolved = resolvePlusXyDefaults(parsedPlus, group);
      xValue = resolved.x; // hệ số 1 - rate%/100
      yValue = resolved.y;
      if (!Number.isFinite(xValue) || !Number.isFinite(yValue) || yValue === 0) {
        bot.sendMessage(chatId, "输入的数值无效，请检查后重试。");
        return;
      }
      newUSDT = (amountVND * xValue) / yValue;
      rateFactor = formatRateFactor(xValue);
      storedRate = resolved.ratePercent;
    } else {
      xValue = group.rate;
      yValue = group.exchangeRate;
      newUSDT = (amountVND / yValue) * (1 - xValue / 100);
      rateFactor = formatRateFactor(1 - xValue / 100);
      storedRate = xValue;
    }
    
    // Cập nhật group
    group.totalVND += amountVND;
    group.totalUSDT += newUSDT;
    group.totalDepositUSDT += newUSDT; // Tracking riêng cho deposit USDT
    group.totalDepositVND += amountVND; // Tracking riêng cho deposit VND
    
    // Tính lại remainingUSDT dựa trên logic mới
    if (group.totalDepositUSDT !== undefined && group.totalWithdrawUSDT !== undefined) {
      group.remainingUSDT = group.totalDepositUSDT - group.totalWithdrawUSDT - group.usdtPaid;
    } else {
      group.remainingUSDT = group.totalUSDT - group.usdtPaid;
    }
    
    await group.save();
    
    // Lấy format của người dùng cho hiển thị details
    const userFormat = await getGroupNumberFormat(chatId);
    
    // Tạo chi tiết giao dịch (*1 và /1 không hiện)
    let details;
    const rateSuffix = formatDepositRateSuffix(rateFactor, yValue);
    if (cardCode) {
      details = `\`${formatTimeShort(new Date())}\` *${formatSmart(amountVND, userFormat)}*${rateSuffix} = ${formatSmart(newUSDT, userFormat)} (${cardCode}) ${senderMd}`;
    } else {
      details = `\`${formatTimeShort(new Date())}\` *${formatSmart(amountVND, userFormat)}*${rateSuffix} = ${formatSmart(newUSDT, userFormat)} ${senderMd}`;
    }
    
    // Lưu giao dịch mới
    const depositDisplayId = await takeNextDepositDisplayId(chatId);
    const transaction = new Transaction({
      chatId: chatId.toString(),
      type: 'deposit',
      amount: amountVND,
      usdtAmount: newUSDT,
      message: messageText,
      details,
      senderName,
      senderId: senderTgId != null ? String(senderTgId) : null,
      senderUsername: senderUsername || '',
      cardCode,
      limit: cardLimit,
      rate: storedRate,
      exchangeRate: yValue,
      timestamp: new Date(),
      messageId,
      ...(depositDisplayId != null ? { displayId: depositDisplayId } : {})
    });
    
    await transaction.save();
    
    // Nếu có mã thẻ, cập nhật hoặc tạo thẻ mới
    if (cardCode) {
      let card = await Card.findOne({ chatId: chatId.toString(), cardCode });
      if (!card) {
        card = new Card({
          chatId: chatId.toString(),
          cardCode,
          total: amountVND,
          paid: 0,
          limit: cardLimit > 0 ? cardLimit : 0,
          hidden: false,
          lastUpdated: new Date()
        });
      } else {
        card.total += amountVND;
        if (cardLimit > 0) {
          card.limit = cardLimit;
        }
        card.lastUpdated = new Date();
      }
      await card.save();
    }
    
    // Header báo cáo vẫn theo /d nhóm; example dùng hệ số đã resolve
    let exampleValue = null;
    if (Math.abs(amountVND) < 1) {
      exampleValue = parsedPlus.rateMode
        ? (100000 * xValue) / yValue
        : (100000 / yValue) * (1 - xValue / 100);
    }

    const headerRate = group.rate != null ? group.rate : 0;
    const headerExchange = group.exchangeRate ? group.exchangeRate : yValue;
    
    // Lấy thông tin giao dịch gần đây
    const todayDate = new Date();
    const depositData = await getDepositHistory(chatId);
    const paymentData = await getPaymentHistory(chatId);
    const cardSummary = await getCardSummary(chatId);
    
    // Tạo response JSON
    const responseData = {
      date: formatDateUS(todayDate),
      depositData,
      paymentData,
      rate: formatRateValue(headerRate) + "%",
      exchangeRate: formatRateValue(headerExchange),
      totalAmount: formatSmart(group.totalVND),
      totalUSDT: formatSmart(group.totalUSDT),
      totalDepositUSDT: formatSmart(group.totalDepositUSDT || 0),
      totalDepositVND: formatSmart(group.totalDepositVND || 0),
      totalWithdrawUSDT: formatSmart(group.totalWithdrawUSDT || 0),
      totalWithdrawVND: formatSmart(group.totalWithdrawVND || 0),
      paidUSDT: formatSmart(group.usdtPaid),
      remainingUSDT: formatSmart(group.remainingUSDT),
      currencyUnit,
      cards: cardSummary
    };
    
    // Kiểm tra nếu có withdraw rate để hiển thị thông tin đầy đủ
    const hasWithdrawRate = group.withdrawRate !== null && group.withdrawExchangeRate !== null;
    if (hasWithdrawRate) {
      responseData.withdrawRate = formatRateValue(group.withdrawRate) + "%";
      responseData.withdrawExchangeRate = formatRateValue(group.withdrawExchangeRate);
    }
    
    // Thêm ví dụ nếu cần
    if (exampleValue !== null) {
      responseData.example = formatSmart(exampleValue);
    }
    
    // Format và gửi tin nhắn - sử dụng formatter phù hợp
    await attachPerDepositFee(responseData, group);
    const response = hasWithdrawRate ? 
      formatWithdrawRateMessage(responseData, userFormat) : 
      formatTelegramMessage(responseData, userFormat);
    
    // Kiểm tra trạng thái hiển thị buttons
    const showButtons = await getButtonsStatus(chatId);
    const keyboard = showButtons ? await getInlineKeyboard(chatId) : null;
    
    await publishLiveReport(bot, group, chatId, response, {
      parse_mode: 'HTML',
      reply_markup: keyboard
    }, depositData);
    await maybeDeleteReplyTriggerMessage(bot, chatId, msg);
    
  } catch (error) {
    console.error('Error in handlePlusCommand:', error);
    bot.sendMessage(msg.chat.id, "处理入款命令时出错。请稍后再试。");
  }
};

/**
 * Xử lý lệnh rút tiền (-)
 */
const handleMinusCommand = async (bot, msg) => {
  try {
    const chatId = msg.chat.id;
    const senderName = msg.from.first_name;
    const senderTgId = msg.from?.id;
    const senderUsername = msg.from?.username || null;
    const senderMd = formatSenderForReportMarkdown(senderName, senderTgId, senderUsername);
    const messageText = msg.text;
    const messageId = msg.message_id.toString();
    
    // Phân tích tin nhắn
    const parts = messageText.split('-');
    if (parts.length !== 2) {
      bot.sendMessage(chatId, "指令无效。格式为：-数字 或 -数字*费率/汇率 或 -数字 [卡号]");
      return;
    }
    
    // Xử lý các tham số (-14000 *12 /y — gộp khoảng trắng quanh */)
    const normalizedMinus = parts[1].trim().replace(/\s*([*/])\s*/g, '$1');
    const inputParts = normalizedMinus.split(/\s+/);
    const expr = inputParts[0];
    const cardCode = inputParts.length > 1 ? inputParts[1].toUpperCase() : '';

    // amount*出款费率/汇率 (liên quan /d2) hoặc amount thuần
    const parsedMinus = parsePlusAmountRateExpr(expr);
    if (!parsedMinus.ok) {
      bot.sendMessage(chatId, "指令无效。格式为：-数字 或 -数字*费率/汇率 或 -数字 [卡号]");
      return;
    }
    const amountVND = parsedMinus.amount;
    if (isNaN(amountVND)) {
      bot.sendMessage(chatId, "");
      return;
    }
   
    
    // Tìm hoặc tạo group
    let group = await Group.findOne({ chatId: chatId.toString() });
    if (!group) {
      await sendPrivateNotice(bot, { chatId, userId: msg.from && msg.from.id, text: "请设置汇率，费率（用 /d 费率/汇率）" });
      return;
    }
    
    // Đường cũ (-số thuần): cần exchangeRate. Mode *费率/汇率: y mặc định từ /d2 hoặc 1
    if (!parsedMinus.rateMode && !group.exchangeRate) {
      await sendPrivateNotice(bot, { chatId, userId: msg.from && msg.from.id, text: "请设置汇率，费率（用 /d 费率/汇率）" });
      return;
    }
    
    // Tính USDT: mode *N/y → amount*(1+N%/100)/y (/d2); không * / → d2 nếu có, không thì /d
    let xValue, yValue, minusUSDT, rateFactor, storedRate;
    let useWithdrawRate = false;
    
    if (parsedMinus.rateMode) {
      const resolved = resolveMinusXyDefaults(parsedMinus, group);
      xValue = resolved.ratePercent;
      yValue = resolved.y;
      const factor = resolved.x; // 1 + rate%/100
      if (!Number.isFinite(factor) || !Number.isFinite(yValue) || yValue === 0) {
        bot.sendMessage(chatId, "输入的数值无效，请检查后重试。");
        return;
      }
      minusUSDT = (amountVND * factor) / yValue;
      rateFactor = formatRateFactor(factor);
      storedRate = resolved.ratePercent;
      useWithdrawRate = true;
    } else if (group.withdrawRate !== null && group.withdrawExchangeRate !== null) {
      // Sử dụng 出款费率 và 出款汇率 (/d2)
      xValue = group.withdrawRate;
      yValue = group.withdrawExchangeRate;
      minusUSDT = (amountVND / yValue) * (1 + xValue / 100);
      rateFactor = formatRateFactor(1 + xValue / 100);
      storedRate = xValue;
      useWithdrawRate = true;
    } else {
      // Sử dụng 费率 và 汇率 cũ (/d)
      xValue = group.rate;
      yValue = group.exchangeRate;
      minusUSDT = (amountVND / yValue) * (1 - xValue / 100);
      rateFactor = formatRateFactor(1 - xValue / 100);
      storedRate = xValue;
    }
    
    // Cập nhật group
    group.totalVND -= amountVND;
    group.totalUSDT -= minusUSDT;
    
    // Cập nhật totalWithdrawUSDT và totalWithdrawVND
    if (useWithdrawRate) {
      group.totalWithdrawUSDT += minusUSDT;
    }
    group.totalWithdrawVND += amountVND; // Tracking VND của lệnh trừ
    
    // Tính lại remainingUSDT dựa trên logic mới
    if (group.totalDepositUSDT !== undefined && group.totalWithdrawUSDT !== undefined) {
      group.remainingUSDT = group.totalDepositUSDT - group.totalWithdrawUSDT - group.usdtPaid;
    } else {
      group.remainingUSDT = group.totalUSDT - group.usdtPaid;
    }
    
    await group.save();
    
    // Lấy đơn vị tiền tệ
    const configCurrency = await Config.findOne({ key: `CURRENCY_UNIT_${chatId}` });
    const currencyUnit = configCurrency ? configCurrency.value : 'USDT';
    
    // Lấy format của người dùng cho hiển thị details
    const userFormat = await getGroupNumberFormat(chatId);
    
    // Tạo chi tiết giao dịch (*1 và /1 không hiện)
    let details;
    const rateSuffix = formatDepositRateSuffix(rateFactor, yValue);
    if (cardCode) {
      details = `\`${formatTimeShort(new Date())}\` -*${formatSmart(amountVND, userFormat)}*${rateSuffix} = ${formatSmart(minusUSDT, userFormat)} (${cardCode}) ${senderMd}`;
    } else {
      details = `\`${formatTimeShort(new Date())}\` -*${formatSmart(amountVND, userFormat)}*${rateSuffix} = ${formatSmart(minusUSDT, userFormat)} ${senderMd}`;
    }
    // Lưu giao dịch mới
    const withdrawDisplayId = await takeNextDepositDisplayId(chatId);
    const transaction = new Transaction({
      chatId: chatId.toString(),
      type: 'withdraw',
      amount: -amountVND,
      usdtAmount: -minusUSDT,
      message: messageText,
      details,
      senderName,
      senderId: senderTgId != null ? String(senderTgId) : null,
      senderUsername: senderUsername || '',
      cardCode,
      rate: storedRate,
      exchangeRate: yValue,
      timestamp: new Date(),
      messageId,
      ...(withdrawDisplayId != null ? { displayId: withdrawDisplayId } : {})
    });
    
    await transaction.save();
    
    // Nếu có mã thẻ, cập nhật thẻ
    if (cardCode) {
      let card = await Card.findOne({ chatId: chatId.toString(), cardCode });
      if (card) {
        card.total -= amountVND;
        card.lastUpdated = new Date();
        await card.save();
      } else {
        // Tạo thẻ mới với số tiền âm
        card = new Card({
          chatId: chatId.toString(),
          cardCode,
          total: -amountVND,
          paid: 0,
          hidden: false,
          lastUpdated: new Date()
        });
        await card.save();
      }
    }
    
    // Ví dụ / header: dùng hệ số đã resolve; header nhóm vẫn theo /d /d2
    let exampleValue = null;
    if (Math.abs(amountVND) < 1) {
      if (useWithdrawRate) {
        exampleValue = (100000 / yValue) * (1 + storedRate / 100);
      } else {
        exampleValue = (100000 / yValue) * (1 - storedRate / 100);
      }
    }
    
    // Lấy thông tin giao dịch gần đây
    const todayDate = new Date();
    const depositData = await getDepositHistory(chatId);
    const paymentData = await getPaymentHistory(chatId);
    const cardSummary = await getCardSummary(chatId);
    
    // Tạo response JSON
    const responseData = {
      date: formatDateUS(todayDate),
      depositData,
      paymentData,
      totalAmount: formatSmart(group.totalVND),
      totalUSDT: formatSmart(group.totalUSDT),
      totalDepositUSDT: formatSmart(group.totalDepositUSDT || 0),
      totalDepositVND: formatSmart(group.totalDepositVND || 0),
      totalWithdrawUSDT: formatSmart(group.totalWithdrawUSDT || 0),
      totalWithdrawVND: formatSmart(group.totalWithdrawVND || 0),
      paidUSDT: formatSmart(group.usdtPaid),
      remainingUSDT: formatSmart(group.remainingUSDT),
      currencyUnit,
      cards: cardSummary
    };
    
    // Thêm thông tin rate phù hợp (header theo /d /d2 nhóm)
    if (useWithdrawRate) {
      responseData.rate = (group.rate !== null && group.rate !== undefined) ? formatRateValue(group.rate) + "%" : "未设置";
      responseData.exchangeRate = (group.exchangeRate !== null && group.exchangeRate !== undefined) ? formatRateValue(group.exchangeRate) : "未设置";
      const headerWr = group.withdrawRate != null ? group.withdrawRate : storedRate;
      const headerWy = group.withdrawExchangeRate != null ? group.withdrawExchangeRate : yValue;
      responseData.withdrawRate = formatRateValue(headerWr) + "%";
      responseData.withdrawExchangeRate = formatRateValue(headerWy);
    } else {
      responseData.rate = formatRateValue(storedRate) + "%";
      responseData.exchangeRate = formatRateValue(yValue);
    }
    
    // Thêm ví dụ nếu cần
    if (exampleValue !== null) {
      if (useWithdrawRate) {
        responseData.withdrawExample = formatSmart(exampleValue);
      } else {
        responseData.example = formatSmart(exampleValue);
      }
    }
    
    // Format và gửi tin nhắn - sử dụng formatter phù hợp
    await attachPerDepositFee(responseData, group);
    const response = useWithdrawRate ? 
      formatWithdrawRateMessage(responseData, userFormat) : 
      formatTelegramMessage(responseData, userFormat);
    
    // Kiểm tra trạng thái hiển thị buttons
    const showButtons = await getButtonsStatus(chatId);
    const keyboard = showButtons ? await getInlineKeyboard(chatId) : null;
    
    await publishLiveReport(bot, group, chatId, response, {
      parse_mode: 'HTML',
      reply_markup: keyboard
    }, depositData);
    await maybeDeleteReplyTriggerMessage(bot, chatId, msg);
    
  } catch (error) {
    console.error('Error in handleMinusCommand:', error);
    bot.sendMessage(msg.chat.id, "处理出款命令时出错。请稍后再试。");
  }
};

/**
 * Xử lý lệnh thanh toán (下发 hoặc %)
 */
const handlePercentCommand = async (bot, msg) => {
  try {
    const chatId = msg.chat.id;
    const senderName = msg.from.first_name;
    const senderTgId = msg.from?.id;
    const senderUsername = msg.from?.username || null;
    const senderMd = formatSenderForReportMarkdown(senderName, senderTgId, senderUsername);
    const messageText = msg.text;
    const messageId = msg.message_id.toString();
    
    // Phân tích tin nhắn - hỗ trợ cả 下发 và % prefix
    let parts;
    if (messageText.startsWith('下发')) {
      parts = messageText.split('下发');
    } else if (messageText.startsWith('%')) {
      parts = messageText.split('%');
    } else {
      bot.sendMessage(chatId, "指令无效。格式为：下发数字 (USDT) 或 %数字 (USDT) 或 下发数字 [卡号] 或 %数字 [卡号]");
      return;
    }
    
    if (parts.length !== 2) {
      bot.sendMessage(chatId, "指令无效。格式为：下发数字 (USDT) 或 %数字 (USDT) 或 下发数字 [卡号] 或 %数字 [卡号]");
      return;
    }
    
    // Xử lý các tham số
    const inputParts = parts[1].trim().split(' ');
    const expr = inputParts[0];
    const cardCode = inputParts.length > 1 ? inputParts[1].toUpperCase() : '';
    
    // Tính toán số tiền USDT
    let payUSDT;
    if (isValidNumber(expr)) {
      payUSDT = parseSpecialNumber(expr);
    } else {
      try {
        payUSDT = evaluateSpecialExpression(expr);
        if (isNaN(payUSDT)) {
          payUSDT = eval(expr); // fallback cho biểu thức không có số đặc biệt
        }
      } catch(err) {
        bot.sendMessage(chatId, "");
        return;
      }
    }
    
    if (isNaN(payUSDT)) {
      bot.sendMessage(chatId, "USDT金额无效。");
      return;
    }
    
    // Ignore zero-value transactions
    if (payUSDT === 0) {
      bot.sendMessage(chatId, "金额为零，不处理。");
      return;
    }
    
    // Tìm hoặc tạo group
    let group = await Group.findOne({ chatId: chatId.toString() });
    if (!group) {
      await sendPrivateNotice(bot, { chatId, userId: msg.from && msg.from.id, text: "请设置汇率，费率（用 /d 费率/汇率）" });
      return;
    }
    
    // Kiểm tra tỷ giá
    if (!group.exchangeRate) {
      await sendPrivateNotice(bot, { chatId, userId: msg.from && msg.from.id, text: "请设置汇率，费率（用 /d 费率/汇率）" });
      return;
    }
    
    // Lấy đơn vị tiền tệ
    const configCurrency = await Config.findOne({ key: `CURRENCY_UNIT_${chatId}` });
    const currencyUnit = configCurrency ? configCurrency.value : 'USDT';
    
    // Cập nhật group
    group.usdtPaid += payUSDT;
    
    // Tính lại remainingUSDT dựa trên logic mới
    if (group.totalDepositUSDT !== undefined && group.totalWithdrawUSDT !== undefined) {
      group.remainingUSDT = group.totalDepositUSDT - group.totalWithdrawUSDT - group.usdtPaid;
    } else {
      group.remainingUSDT = group.totalUSDT - group.usdtPaid;
    }
    
    await group.save();
    
    // Lấy format của người dùng cho hiển thị details  
    const userFormat = await getGroupNumberFormat(chatId);
    
    // Tạo chi tiết giao dịch
    let details;
    if (cardCode) {
      details = `\`${formatTimeShort(new Date())}\`    *${formatSmart(payUSDT, userFormat)}*  ${currencyUnit} (${cardCode}) ${senderMd}`;
    } else {
      details = `\`${formatTimeShort(new Date())}\`    *${formatSmart(payUSDT, userFormat)}*  ${currencyUnit} ${senderMd}`;
    }
    
    // Lưu giao dịch mới
    const transaction = new Transaction({
      chatId: chatId.toString(),
      type: 'payment',
      usdtAmount: payUSDT,
      message: messageText,
      details,
      senderName,
      senderId: senderTgId != null ? String(senderTgId) : null,
      senderUsername: senderUsername || '',
      cardCode,
      rate: group.rate,
      exchangeRate: group.exchangeRate,
      timestamp: new Date(),
      messageId
    });
    
    await transaction.save();
    
    // Nếu có mã thẻ, cập nhật thẻ
    if (cardCode) {
      let card = await Card.findOne({ chatId: chatId.toString(), cardCode });
      if (card) {
        card.paid += payUSDT;
        card.lastUpdated = new Date();
        await card.save();
      } else {
        // Không tạo thẻ mới khi chỉ thanh toán mà không có tiền gửi
        bot.sendMessage(chatId, `卡号 ${cardCode} 不存在。`);
        return;
      }
    }
    
    // Tính toán giá trị ví dụ
    let exampleValue = null;
    if (Math.abs(payUSDT) < 0.1) {
      exampleValue = (100000 / group.exchangeRate) * (1 - group.rate / 100);
    }
    
    // Lấy thông tin giao dịch gần đây
    const todayDate = new Date();
    const depositData = await getDepositHistory(chatId);
    const paymentData = await getPaymentHistory(chatId);
    const cardSummary = await getCardSummary(chatId);
    
    // Tạo response JSON
    const responseData = {
      date: formatDateUS(todayDate),
      depositData,
      paymentData,
      rate: formatRateValue(group.rate) + "%",
      exchangeRate: formatRateValue(group.exchangeRate),
      totalAmount: formatSmart(group.totalVND),
      totalUSDT: formatSmart(group.totalUSDT),
      totalDepositUSDT: formatSmart(group.totalDepositUSDT || 0),
      totalDepositVND: formatSmart(group.totalDepositVND || 0),
      totalWithdrawUSDT: formatSmart(group.totalWithdrawUSDT || 0),
      totalWithdrawVND: formatSmart(group.totalWithdrawVND || 0),
      paidUSDT: formatSmart(group.usdtPaid),
      remainingUSDT: formatSmart(group.remainingUSDT),
      currencyUnit,
      cards: cardSummary
    };
    
    // Kiểm tra nếu có withdraw rate để hiển thị thông tin đầy đủ
    const hasWithdrawRate = group.withdrawRate !== null && group.withdrawExchangeRate !== null;
    if (hasWithdrawRate) {
      responseData.withdrawRate = formatRateValue(group.withdrawRate) + "%";
      responseData.withdrawExchangeRate = formatRateValue(group.withdrawExchangeRate);
    }
    
    // Thêm ví dụ nếu cần
    if (exampleValue !== null) {
      responseData.example = formatSmart(exampleValue);
    }
    
    // Format và gửi tin nhắn - sử dụng formatter phù hợp
    await attachPerDepositFee(responseData, group);
    const response = hasWithdrawRate ? 
      formatWithdrawRateMessage(responseData, userFormat) : 
      formatTelegramMessage(responseData, userFormat);
    
    // Kiểm tra trạng thái hiển thị buttons
    const showButtons = await getButtonsStatus(chatId);
    const keyboard = showButtons ? await getInlineKeyboard(chatId) : null;
    
    await publishLiveReport(bot, group, chatId, response, {
      parse_mode: 'HTML',
      reply_markup: keyboard
    }, paymentData, PAYMENT_PAGE_SIZE, 'payment');
    await maybeDeleteReplyTriggerMessage(bot, chatId, msg);
    
  } catch (error) {
    console.error('Error in handlePercentCommand:', error);
    bot.sendMessage(msg.chat.id, "处理下发命令时出错。请稍后再试。");
  }
};

/**
 * Tính toán lại tất cả giá trị group từ các transactions chưa bị skip
 */
const recalculateGroupTotals = async (group) => {
  try {
    const chatId = group.chatId;
    const lastClearDate = group.lastClearDate;
    
    // Lấy tất cả transactions chưa bị skip từ lần clear cuối
    const activeTransactions = await Transaction.find({
      chatId: chatId,
      timestamp: { $gt: lastClearDate },
      skipped: { $ne: true },
      type: { $in: ['deposit', 'withdraw', 'payment'] }
    }).sort({ timestamp: -1 });
    
    // Reset all totals
    group.totalVND = 0;
    group.totalUSDT = 0;
    group.totalDepositUSDT = 0;
    group.totalDepositVND = 0;
    group.totalWithdrawUSDT = 0;
    group.totalWithdrawVND = 0;
    group.usdtPaid = 0;
    group.remainingUSDT = 0;
    
    // Recalculate from all active transactions
    for (const transaction of activeTransactions) {
      if (transaction.type === 'deposit') {
        group.totalVND += transaction.amount;
        group.totalUSDT += transaction.usdtAmount;
        group.totalDepositUSDT += transaction.usdtAmount;
        group.totalDepositVND += transaction.amount;
      } else if (transaction.type === 'withdraw') {
        group.totalVND += transaction.amount; // amount is already negative
        group.totalUSDT += transaction.usdtAmount; // usdtAmount is already negative
        group.totalWithdrawUSDT += Math.abs(transaction.usdtAmount);
        group.totalWithdrawVND += Math.abs(transaction.amount);
      } else if (transaction.type === 'payment') {
        group.usdtPaid += transaction.usdtAmount;
      }
    }
    
    // Calculate remaining USDT
    if (group.totalDepositUSDT !== undefined && group.totalWithdrawUSDT !== undefined) {
      group.remainingUSDT = group.totalDepositUSDT - group.totalWithdrawUSDT - group.usdtPaid;
    } else {
      group.remainingUSDT = group.totalUSDT - group.usdtPaid;
    }
    
    return group;
  } catch (error) {
    console.error('Error in recalculateGroupTotals:', error);
    return group;
  }
};

/**
 * Tính toán lại tất cả card totals và paid từ transactions chưa bị skip
 */
const recalculateCardTotals = async (chatId) => {
  try {
    const lastClearDate = await Group.findOne({ chatId })?.lastClearDate || new Date(0);
    
    // Lấy tất cả transactions chưa bị skip từ lần clear cuối
    const activeTransactions = await Transaction.find({
      chatId: chatId,
      timestamp: { $gt: lastClearDate },
      skipped: { $ne: true },
      type: { $in: ['deposit', 'withdraw', 'payment'] },
      cardCode: { $ne: '' }
    }).sort({ timestamp: -1 });
    
    // Get all cards for this chat
    const cards = await Card.find({ chatId });
    
    // Reset all card totals and paid amounts
    for (const card of cards) {
      card.total = 0;
      card.paid = 0;
    }
    
    // Recalculate from active transactions
    for (const transaction of activeTransactions) {
      if (transaction.cardCode) {
        let card = cards.find(c => c.cardCode === transaction.cardCode);
        
        if (!card) {
          // Create new card if it doesn't exist
          card = new Card({
            chatId: chatId,
            cardCode: transaction.cardCode,
            total: 0,
            paid: 0,
            limit: transaction.limit || 0,
            hidden: false,
            lastUpdated: new Date()
          });
          cards.push(card);
        }
        
        if (transaction.type === 'deposit') {
          card.total += transaction.amount;
        } else if (transaction.type === 'withdraw') {
          card.total += transaction.amount; // amount is already negative
        } else if (transaction.type === 'payment') {
          card.paid += transaction.usdtAmount;
        }
        
        card.lastUpdated = new Date();
      }
    }
    
    // Save all cards
    for (const card of cards) {
      await card.save();
    }
  } catch (error) {
    console.error('Error in recalculateCardTotals:', error);
  }
};

/**
 * Xử lý lệnh skip (/skip) - Xóa một giao dịch theo ID
 */
const handleSkipCommand = async (bot, msg) => {
  try {
    const chatId = msg.chat.id;
    const senderName = msg.from.first_name;
    const messageText = msg.text;
    
    // Phân tích tin nhắn để lấy ID
    const parts = messageText.split('/skip');
    if (parts.length !== 2) {
      bot.sendMessage(chatId, "指令无效。格式为：/skip [ID] 例如: /skip 3 或 /skip !2");
      return;
    }
    
    // Xử lý ID, loại bỏ khoảng trắng và ký tự !
    let idStr = parts[1].trim();
    let isPaymentId = false;
    
    if (idStr.startsWith('!')) {
      isPaymentId = true;
      idStr = idStr.substring(1);
    }
    
    // Chuyển đổi ID thành số
    const id = parseInt(idStr);
    if (isNaN(id) || id <= 0) {
      bot.sendMessage(chatId, "ID无效。应为正整数。");
      return;
    }
    
    // Tìm nhóm
    let group = await Group.findOne({ chatId: chatId.toString() });
    if (!group) {
      bot.sendMessage(chatId, "没有找到群组信息。");
      return;
    }
    
    // Lấy tất cả giao dịch trong nhóm sau lần clear cuối
    const lastClearDate = group.lastClearDate;
    
    let transactions;
    if (isPaymentId) {
      // Lấy các giao dịch payment
      transactions = await Transaction.find({
        chatId: chatId.toString(),
        type: 'payment',
        timestamp: { $gt: lastClearDate },
        skipped: { $ne: true }
      }).sort({ timestamp: -1 });
    } else {
      // Lấy các giao dịch deposit và withdraw
      transactions = await Transaction.find({
        chatId: chatId.toString(),
        type: { $in: ['deposit', 'withdraw'] },
        timestamp: { $gt: lastClearDate },
        skipped: { $ne: true }
      }).sort({ timestamp: -1 });
    }
    
    let transaction;
    if (isPaymentId) {
      if (id > transactions.length) {
        bot.sendMessage(chatId, `ID无效。下发记录中只有 ${transactions.length} 个条目。`);
        return;
      }
      transaction = transactions[transactions.length - id];
    } else {
      transaction = await findDepositTransactionById(chatId, group, id);
      if (!transaction) {
        bot.sendMessage(chatId, 'ID无效。入款记录中没有这个编号。');
        return;
      }
    }
    
    // Đánh dấu giao dịch là đã skip
    transaction.skipped = true;
    transaction.skipReason = `Skipped by ${senderName} at ${new Date().toLocaleString()}`;
    await transaction.save();
    
    // Tính toán lại toàn bộ giá trị group từ các transactions chưa bị skip
    group = await recalculateGroupTotals(group);
    await group.save();
    
    // Tính toán lại toàn bộ card totals từ các transactions chưa bị skip
    await recalculateCardTotals(chatId.toString());
    
    // Lưu transaction mới về lệnh skip
    const skipTransaction = new Transaction({
      chatId: chatId.toString(),
      type: 'skip',
      message: messageText,
      details: `Skip transaction ID: ${id}${isPaymentId ? '!' : ''} - ${transaction.details}`,
      senderName,
      timestamp: new Date()
    });
    
    await skipTransaction.save();
    
    // Lấy thông tin giao dịch gần đây sau khi skip
    const todayDate = new Date();
    const depositData = await getDepositHistory(chatId);
    const paymentData = await getPaymentHistory(chatId);
    const cardSummary = await getCardSummary(chatId);
    
    // Tạo response JSON
    const configCurrency = await Config.findOne({ key: `CURRENCY_UNIT_${chatId}` });
    const currencyUnit = configCurrency ? configCurrency.value : 'USDT';
    
    const responseData = {
      date: formatDateUS(todayDate),
      depositData,
      paymentData,
      rate: formatRateValue(group.rate) + "%",
      exchangeRate: formatRateValue(group.exchangeRate),
      totalAmount: formatSmart(group.totalVND),
      totalUSDT: formatSmart(group.totalUSDT),
      totalDepositUSDT: formatSmart(group.totalDepositUSDT || 0),
      totalDepositVND: formatSmart(group.totalDepositVND || 0),
      totalWithdrawUSDT: formatSmart(group.totalWithdrawUSDT || 0),
      totalWithdrawVND: formatSmart(group.totalWithdrawVND || 0),
      paidUSDT: formatSmart(group.usdtPaid),
      remainingUSDT: formatSmart(group.remainingUSDT),
      currencyUnit,
      cards: cardSummary
    };
    
    // Kiểm tra nếu có withdraw rate để hiển thị thông tin đầy đủ
    const hasWithdrawRate = group.withdrawRate !== null && group.withdrawExchangeRate !== null;
    if (hasWithdrawRate) {
      responseData.withdrawRate = formatRateValue(group.withdrawRate) + "%";
      responseData.withdrawExchangeRate = formatRateValue(group.withdrawExchangeRate);
    }
    
    // Lấy format của người dùng
    const userFormat = await getGroupNumberFormat(chatId);
    
    // Format và gửi tin nhắn - sử dụng formatter phù hợp
    await attachPerDepositFee(responseData, group);
    const response = hasWithdrawRate ? 
      formatWithdrawRateMessage(responseData, userFormat) : 
      formatTelegramMessage(responseData, userFormat);
    
    // Kiểm tra trạng thái hiển thị buttons
    const showButtons = await getButtonsStatus(chatId);
    const keyboard = showButtons ? await getInlineKeyboard(chatId) : null;
    
    await bot.sendMessage(chatId, `✅ 成功删除ID为 ${id}${isPaymentId ? '!' : ''} 的交易记录，所有金额已重新计算。`, { 
      parse_mode: 'HTML',
      reply_markup: keyboard
    });
    
    await publishLiveReport(bot, group, chatId, response, {
      parse_mode: 'HTML',
      reply_markup: keyboard
    }, isPaymentId ? paymentData : depositData, isPaymentId ? PAYMENT_PAGE_SIZE : undefined, isPaymentId ? 'payment' : 'deposit');
    
  } catch (error) {
    console.error('Error in handleSkipCommand:', error);
    bot.sendMessage(msg.chat.id, "处理删除命令时出错。请稍后再试。");
  }
};

module.exports = {
  handlePlusCommand,
  handleMinusCommand,
  handlePercentCommand,
  handleSkipCommand,
  recalculateGroupTotals,
  recalculateCardTotals
}; 