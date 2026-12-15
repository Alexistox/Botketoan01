const BroadcastMediaGroup = require('../models/BroadcastMediaGroup');

const ALBUM_SETTLE_MS = 800;

function normalizeMessageIds(ids, fallbackId) {
  const set = new Set();
  for (const id of [...(ids || []), fallbackId]) {
    if (id == null || id === '') continue;
    const n = Number(id);
    if (Number.isInteger(n) && n > 0) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

async function rememberMediaGroup(msg) {
  if (!msg || !msg.media_group_id || !msg.chat || msg.message_id == null) return;
  await BroadcastMediaGroup.updateOne(
    { chatId: String(msg.chat.id), mediaGroupId: String(msg.media_group_id) },
    { $addToSet: { messageIds: Number(msg.message_id) } },
    { upsert: true }
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Một tin thường trả về đúng id của nó.
 * Album phải có ít nhất 2 id đã thấy; nếu chưa đủ thì ok: false.
 */
async function resolveAlbumMessageIds(message) {
  if (!message || message.message_id == null) {
    return { ok: false, reason: 'missing' };
  }
  const fallback = Number(message.message_id);
  if (!message.media_group_id || !message.chat) {
    return { ok: true, messageIds: [fallback] };
  }
  await rememberMediaGroup(message);
  await sleep(ALBUM_SETTLE_MS);
  const row = await BroadcastMediaGroup.findOne({
    chatId: String(message.chat.id),
    mediaGroupId: String(message.media_group_id)
  }).lean();
  const messageIds = normalizeMessageIds(row && row.messageIds, fallback);
  if (messageIds.length < 2) {
    return { ok: false, reason: 'incomplete' };
  }
  return { ok: true, messageIds };
}

async function copyBroadcastMessages(bot, toChatId, fromChatId, messageIds) {
  const ids = normalizeMessageIds(messageIds);
  if (!ids.length) throw new Error('missing message id');
  if (ids.length === 1) {
    await bot.copyMessage(toChatId, fromChatId, ids[0]);
    return;
  }
  await bot._request('copyMessages', {
    form: {
      chat_id: toChatId,
      from_chat_id: fromChatId,
      message_ids: JSON.stringify(ids)
    }
  });
}

module.exports = {
  normalizeMessageIds,
  rememberMediaGroup,
  resolveAlbumMessageIds,
  copyBroadcastMessages,
  ALBUM_SETTLE_MS
};
