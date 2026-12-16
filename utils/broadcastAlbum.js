const BroadcastMediaGroup = require('../models/BroadcastMediaGroup');

const ALBUM_SETTLE_MS = 800;
const ALBUM_PIC_CLAIM_MS = 20000;
const albumPicClaims = new Map();

function normalizeMessageIds(ids, fallbackId) {
  const set = new Set();
  for (const id of [...(ids || []), fallbackId]) {
    if (id == null || id === '') continue;
    const n = Number(id);
    if (Number.isInteger(n) && n > 0) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

function photoItemFromMessage(message) {
  if (!message || !Array.isArray(message.photo) || !message.photo.length || message.message_id == null) {
    return null;
  }
  const fileId = message.photo[message.photo.length - 1].file_id;
  if (!fileId) return null;
  return {
    messageId: Number(message.message_id),
    fileId: String(fileId),
    caption: typeof message.caption === 'string' ? message.caption : ''
  };
}

function mergeAlbumPhotoItems(items, direct) {
  const byId = new Map();
  for (const item of items || []) {
    const messageId = Number(item && item.messageId);
    const fileId = item && item.fileId ? String(item.fileId) : '';
    if (!Number.isInteger(messageId) || messageId <= 0 || !fileId) continue;
    byId.set(messageId, {
      messageId,
      fileId,
      caption: typeof item.caption === 'string' ? item.caption : ''
    });
  }
  if (direct && direct.fileId && Number.isInteger(direct.messageId) && direct.messageId > 0) {
    byId.set(direct.messageId, {
      messageId: direct.messageId,
      fileId: String(direct.fileId),
      caption: typeof direct.caption === 'string' ? direct.caption : ''
    });
  }
  return [...byId.values()].sort((a, b) => a.messageId - b.messageId);
}

async function rememberMediaGroup(msg) {
  if (!msg || !msg.media_group_id || !msg.chat || msg.message_id == null) return;
  const messageId = Number(msg.message_id);
  const photo = photoItemFromMessage(msg);
  const filter = {
    chatId: String(msg.chat.id),
    mediaGroupId: String(msg.media_group_id)
  };
  await BroadcastMediaGroup.updateOne(
    filter,
    { $addToSet: { messageIds: messageId } },
    { upsert: true }
  );
  if (!photo) return;
  const updated = await BroadcastMediaGroup.updateOne(
    { ...filter, 'items.messageId': messageId },
    { $set: { 'items.$.fileId': photo.fileId, 'items.$.caption': photo.caption } }
  );
  if (!updated.matchedCount) {
    await BroadcastMediaGroup.updateOne(filter, { $push: { items: photo } });
  }
}

function releaseAlbumPicPhoto(key) {
  if (key) albumPicClaims.delete(key);
}

function claimAlbumPicPhoto(key, now = Date.now()) {
  if (!key) return true;
  const prev = albumPicClaims.get(key);
  if (prev != null && now - prev < ALBUM_PIC_CLAIM_MS) return false;
  albumPicClaims.set(key, now);
  if (albumPicClaims.size > 500) {
    for (const [storedKey, seenAt] of albumPicClaims) {
      if (now - seenAt >= ALBUM_PIC_CLAIM_MS) albumPicClaims.delete(storedKey);
    }
  }
  return true;
}

async function listPicAlbumPhotos(message) {
  const direct = photoItemFromMessage(message);
  if (!message || !message.media_group_id || !message.chat) {
    return direct ? [direct] : [];
  }
  const row = await BroadcastMediaGroup.findOne({
    chatId: String(message.chat.id),
    mediaGroupId: String(message.media_group_id)
  }).lean();
  return mergeAlbumPhotoItems(row && row.items, direct);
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
  photoItemFromMessage,
  mergeAlbumPhotoItems,
  rememberMediaGroup,
  claimAlbumPicPhoto,
  releaseAlbumPicPhoto,
  listPicAlbumPhotos,
  ALBUM_PIC_CLAIM_MS,
  resolveAlbumMessageIds,
  copyBroadcastMessages,
  ALBUM_SETTLE_MS
};
