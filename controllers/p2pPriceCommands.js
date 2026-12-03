const {
  AMOUNT_VND,
  EXCHANGES
} = require('../services/p2pPriceService');

const REFRESH_CALLBACK_PREFIX = 'p2p_refresh:';
const REFRESH_BUTTON_TEXT = 'Cập nhật lại';

function formatPrice(price) {
  return Math.round(Number(price)).toLocaleString('en-US');
}

function formatAmountLabel(amount) {
  if (amount >= 1_000_000) {
    return `${amount / 1_000_000}tr VND`;
  }
  return `${amount.toLocaleString('en-US')} VND`;
}

function buildPriceMessage(exchangeLabel, items) {
  const header =
    `📊 ${exchangeLabel} P2P USDT/VND — Mua (${formatAmountLabel(AMOUNT_VND)})\n` +
    `Bỏ qua thương nhân đầu · 10 giá trị\n` +
    `────────────────`;

  if (!items || items.length === 0) {
    return `${header}\nKhông có dữ liệu phù hợp.`;
  }

  const lines = items.map((item, index) => {
    const name = (item.nickName || '').trim();
    const pricePart = formatPrice(item.price);
    return name
      ? `${index + 1}. ${pricePart} — ${name}`
      : `${index + 1}. ${pricePart}`;
  });

  return `${header}\n${lines.join('\n')}`;
}

function buildRefreshMarkup(exchangeKey) {
  return {
    inline_keyboard: [
      [
        {
          text: REFRESH_BUTTON_TEXT,
          callback_data: `${REFRESH_CALLBACK_PREFIX}${exchangeKey}`
        }
      ]
    ]
  };
}

function parseRefreshCallback(data) {
  const raw = String(data || '');
  if (!raw.startsWith(REFRESH_CALLBACK_PREFIX)) return null;
  const key = raw.slice(REFRESH_CALLBACK_PREFIX.length);
  return EXCHANGES[key] ? key : null;
}

async function renderPriceToMessage(bot, chatId, messageId, exchangeKey) {
  const exchange = EXCHANGES[exchangeKey];
  const items = await exchange.fetch();
  const text = buildPriceMessage(exchange.label, items);
  const reply_markup = buildRefreshMarkup(exchangeKey);

  try {
    await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: messageId,
      reply_markup
    });
  } catch (editError) {
    // Telegram trả "message is not modified" khi giá không đổi — vẫn coi là OK
    const desc = String(editError?.response?.body?.description || editError.message || '');
    if (/message is not modified/i.test(desc)) {
      return text;
    }
    await bot.sendMessage(chatId, text, { reply_markup });
  }
  return text;
}

/**
 * Xử lý /z0 /z1 /z2 — giá P2P mua USDT/VND mức 100tr, bỏ qua thương nhân đầu.
 */
const handleP2pPriceCommand = async (bot, msg, exchangeKey) => {
  const chatId = msg.chat.id;
  const exchange = EXCHANGES[exchangeKey];

  if (!exchange) {
    await bot.sendMessage(chatId, 'Sàn không hợp lệ.');
    return;
  }

  try {
    const waiting = await bot.sendMessage(
      chatId,
      `⏳ Đang lấy giá ${exchange.label} P2P...`
    );

    await renderPriceToMessage(bot, chatId, waiting.message_id, exchangeKey);
  } catch (error) {
    console.error(`Error in handleP2pPriceCommand (${exchangeKey}):`, error.message || error);
    await bot.sendMessage(
      chatId,
      `❌ Không lấy được giá ${exchange.label} P2P. Vui lòng thử lại sau.`
    );
  }
};

/**
 * Callback nút «Cập nhật lại» dưới tin giá P2P.
 * @returns {Promise<boolean>} true nếu đã xử lý callback này
 */
const handleP2pPriceRefreshCallback = async (bot, callbackQuery) => {
  const exchangeKey = parseRefreshCallback(callbackQuery?.data);
  if (!exchangeKey) return false;

  const chatId = callbackQuery.message?.chat?.id;
  const messageId = callbackQuery.message?.message_id;
  const exchange = EXCHANGES[exchangeKey];

  try {
    await bot.answerCallbackQuery(callbackQuery.id, {
      text: `Đang cập nhật ${exchange.label}...`
    });
  } catch (_e) {
    /* ignore */
  }

  if (chatId == null || messageId == null) return true;

  try {
    await renderPriceToMessage(bot, chatId, messageId, exchangeKey);
  } catch (error) {
    console.error(`Error refreshing P2P price (${exchangeKey}):`, error.message || error);
    try {
      await bot.sendMessage(
        chatId,
        `❌ Không lấy được giá ${exchange.label} P2P. Vui lòng thử lại sau.`
      );
    } catch (_e) {
      /* ignore */
    }
  }
  return true;
};

const handleZ0Command = (bot, msg) => handleP2pPriceCommand(bot, msg, 'binance');
const handleZ1Command = (bot, msg) => handleP2pPriceCommand(bot, msg, 'okx');
const handleZ2Command = (bot, msg) => handleP2pPriceCommand(bot, msg, 'bybit');

module.exports = {
  handleP2pPriceCommand,
  handleP2pPriceRefreshCallback,
  handleZ0Command,
  handleZ1Command,
  handleZ2Command,
  buildPriceMessage,
  buildRefreshMarkup,
  parseRefreshCallback,
  REFRESH_CALLBACK_PREFIX,
  REFRESH_BUTTON_TEXT
};
