/**
 * Nhóm thường nâng cấp lên supergroup thì Telegram đổi ID nhóm.
 * Chuyển toàn bộ cài đặt và sổ của nhóm sang ID mới, để không thành một nhóm trống.
 */
const mongoose = require('mongoose');
const Group = require('../models/Group');
const Transaction = require('../models/Transaction');
const Card = require('../models/Card');
const Config = require('../models/Config');
const User = require('../models/User');
const BroadcastGroupSet = require('../models/BroadcastGroupSet');
const BroadcastSchedule = require('../models/BroadcastSchedule');
const { forgetQrMode } = require('../controllers/qrCommands');

const RETRY_DELAYS_MS = [1000, 3000, 8000, 15000];
/** Lần chuyển đang chạy: ID mới -> Promise. Telegram báo cùng một lần nâng cấp ở cả nhóm cũ lẫn nhóm mới. */
const running = new Map();

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @returns {Promise<'moved'|'nothing'|'conflict'>} */
async function moveAll(oldId, newId, session) {
  const options = { session };
  const oldGroup = await Group.findOne({ chatId: oldId }).session(session).lean();
  const hasData = Boolean(oldGroup)
    || Boolean(await Config.exists({ key: new RegExp(`_${oldId}$`) }).session(session))
    || Boolean(await Transaction.exists({ chatId: oldId }).session(session));
  if (!hasData) return 'nothing';
  // ID mới đã có sổ riêng: không tự gộp hai sổ
  if (await Transaction.exists({ chatId: newId }).session(session)) return 'conflict';

  if (oldGroup) {
    // Bản ghi mặc định vừa được tạo cho ID mới, chưa có giao dịch nào
    await Group.collection.deleteOne({ chatId: newId }, options);
    await Group.collection.updateOne({ _id: oldGroup._id }, {
      $set: { chatId: newId },
      // Báo cáo đang ghim nằm ở nhóm cũ
      $unset: { liveReportMessageIds: '', liveReportKept: '', liveReportKind: '' }
    }, options);
  }
  // Supergroup đánh số tin lại từ đầu: giữ số cũ ở messageId sẽ làm tin mới bị nhầm là đã ghi sổ
  await Transaction.collection.updateMany({ chatId: oldId }, [
    { $set: { chatId: newId, oldMessageId: '$messageId' } },
    { $unset: 'messageId' }
  ], options);
  await Card.collection.updateMany({ chatId: oldId }, { $set: { chatId: newId } }, options);

  for (const row of await Config.find({ key: new RegExp(`_${oldId}$`) }).session(session).lean()) {
    const key = row.key.slice(0, -oldId.length) + newId;
    await Config.collection.deleteOne({ key }, options);
    await Config.collection.updateOne({ _id: row._id }, { $set: { key } }, options);
  }

  await User.collection.updateMany({ 'groupPermissions.chatId': oldId }, { $set: { 'groupPermissions.$[g].chatId': newId } },
    { ...options, arrayFilters: [{ 'g.chatId': oldId }] });
  for (const [model, field] of [[User, 'allowedGroups'], [BroadcastGroupSet, 'chatIds']]) {
    const ids = (await model.find({ [field]: oldId }).session(session).select('_id').lean()).map((row) => row._id);
    await model.collection.updateMany({ _id: { $in: ids } }, { $addToSet: { [field]: newId } }, options);
    await model.collection.updateMany({ _id: { $in: ids } }, { $pull: { [field]: oldId } }, options);
  }
  await BroadcastSchedule.collection.updateMany({ target: oldId }, { $set: { target: newId } }, options);
  return 'moved';
}

/** Chuyển trong một transaction của MongoDB: hoặc xong hết, hoặc không đổi gì. */
async function migrateGroupData(oldId, newId) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => moveAll(oldId, newId, session));
  } finally {
    await session.endSession();
  }
}

async function run(bot, oldId, newId, delays) {
  let result = 'failed';
  for (let attempt = 0; ; attempt += 1) {
    try {
      result = await migrateGroupData(oldId, newId);
      break;
    } catch (error) {
      console.error(`[migrate] ${oldId} -> ${newId} lần ${attempt + 1}: ${error.message}`);
      if (attempt >= delays.length) break;
      await wait(delays[attempt]);
    }
  }
  forgetQrMode(newId);
  console.log(`[migrate] ${oldId} -> ${newId}: ${result}`);
  const text = {
    moved: `✅ 群组已升级为超级群组，原有设置和账目已全部保留。\n新群组 ID: ${newId}`,
    conflict: `⚠️ 群组已升级，但新群组已有账目，未自动合并。\n旧群组 ID: ${oldId}\n新群组 ID: ${newId}`,
    failed: `⚠️ 群组已升级，但设置和账目转移失败，请联系管理员，暂勿记账。\n旧群组 ID: ${oldId}\n新群组 ID: ${newId}`
  }[result];
  if (text) {
    await bot.sendMessage(newId, text).catch((error) => console.warn(`[migrate] không báo được ở ${newId}: ${error.message}`));
  }
  return result;
}

/** Gọi với tin dịch vụ migrate_to_chat_id / migrate_from_chat_id của Telegram. */
function handleGroupMigration(bot, msg, delays = RETRY_DELAYS_MS) {
  const oldId = String(msg.migrate_to_chat_id ? msg.chat.id : msg.migrate_from_chat_id);
  const newId = String(msg.migrate_to_chat_id || msg.chat.id);
  if (!running.has(newId)) {
    running.set(newId, run(bot, oldId, newId, delays).finally(() => running.delete(newId)));
  }
  return running.get(newId);
}

/** Lệnh ở nhóm mới phải chờ chuyển xong, nếu không sẽ tạo một nhóm trống. */
const waitForGroupMigration = async (chatId) => { await running.get(String(chatId)); };

module.exports = { handleGroupMigration, waitForGroupMigration };
