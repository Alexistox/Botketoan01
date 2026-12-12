const {
  AMOUNT_VND,
  EXCHANGES
} = require('../services/p2pPriceService');

const REFRESH_CALLBACK_PREFIX = 'p2p_refresh:';
const REFRESH_BUTTON_TEXT = '重新获取';

function formatPrice(price) {
  return Math.round(Number(price)).toLocaleString('en-US');
}

function formatAmountLabel(amount) {
  if (amount >= 100_000_000) {
    return `${amount / 100_000_000}亿越南盾`;
  }
  if (amount >= 10_000) {
    return `${amount / 10_000}万越南盾`;
  }
  return `${amount.toLocaleString('en-US')} 越南盾`;
}

function buildPriceMessage(exchangeLabel, items) {
  const header =
    `📊 ${exchangeLabel} P2P USDT/VND — 买入（${formatAmountLabel(AMOUNT_VND)}）\n` +
    `跳过首位商家 · 10个报价\n` +
    `────────────────`;

  if (!items || items.length === 0) {
    return `${header}\n暂无合适数据。`;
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
    // Telegram 在价格未变化时返回 "message is not modified" — 仍视为成功
    const desc = String(editError?.response?.body?.description || editError.message || '');
    if (/message is not modified/i.test(desc)) {
      return text;
    }
    await bot.sendMessage(chatId, text, { reply_markup });
  }
  return text;
}

/**
 * 处理 /z0 /z1 /z2 — P2P 买入 USDT/VND（1亿越南盾），跳过首位商家。
 */
const handleP2pPriceCommand = async (bot, msg, exchangeKey) => {
  const chatId = msg.chat.id;
  const exchange = EXCHANGES[exchangeKey];

  if (!exchange) {
    await bot.sendMessage(chatId, '无效的交易所。');
    return;
  }

  try {
    const waiting = await bot.sendMessage(
      chatId,
      `⏳ 正在获取 ${exchange.label} P2P 价格...`
    );

    await renderPriceToMessage(bot, chatId, waiting.message_id, exchangeKey);
  } catch (error) {
    console.error(`Error in handleP2pPriceCommand (${exchangeKey}):`, error.message || error);
    await bot.sendMessage(
      chatId,
      `❌ 无法获取 ${exchange.label} P2P 价格，请稍后再试。`
    );
  }
};

/**
 * 「重新获取」按钮回调。
 * @returns {Promise<boolean>} true 表示已处理该 callback
 */
const handleP2pPriceRefreshCallback = async (bot, callbackQuery) => {
  const exchangeKey = parseRefreshCallback(callbackQuery?.data);
  if (!exchangeKey) return false;

  const chatId = callbackQuery.message?.chat?.id;
  const messageId = callbackQuery.message?.message_id;
  const exchange = EXCHANGES[exchangeKey];

  try {
    await bot.answerCallbackQuery(callbackQuery.id, {
      text: `正在更新 ${exchange.label}...`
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
        `❌ 无法获取 ${exchange.label} P2P 价格，请稍后再试。`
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
