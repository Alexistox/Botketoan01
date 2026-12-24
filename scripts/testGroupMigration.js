/**
 * Chuyển cài đặt và sổ khi nhóm lên supergroup. Cần transaction thật của MongoDB, nên chạy trên một
 * database tạm riêng cùng cụm (không đụng database của bot) và xóa nó khi xong.
 * Chạy: node scripts/testGroupMigration.js
 */
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Group = require('../models/Group');
const Transaction = require('../models/Transaction');
const Card = require('../models/Card');
const Config = require('../models/Config');
const User = require('../models/User');
const BroadcastGroupSet = require('../models/BroadcastGroupSet');
const BroadcastSchedule = require('../models/BroadcastSchedule');
const { handleGroupMigration, waitForGroupMigration } = require('../services/groupMigration');
const { isPicModeEnabled } = require('../controllers/utilCommands');
const { isQrModeEnabled } = require('../controllers/qrCommands');

const DB = `migration_selftest_${Date.now()}`;
const models = [Group, Transaction, Card, Config, User, BroadcastGroupSet, BroadcastSchedule];
const OLD = '-5001';
const NEW = '-1005000000001';
const OTHER = '-15001'; // đuôi trùng với ID cũ
const sent = [];
const bot = { sendMessage: async (chatId, text) => { sent.push([String(chatId), text]); } };
const toEvent = { chat: { id: Number(OLD) }, migrate_to_chat_id: Number(NEW) };
const fromEvent = { chat: { id: Number(NEW) }, migrate_from_chat_id: Number(OLD) };

const seed = async () => {
  sent.length = 0;
  await Promise.all(models.map((model) => model.deleteMany({})));
  await Promise.all([
    Group.create([OLD, OTHER].map((chatId) => ({
      chatId, rate: 2, exchangeRate: 26000, withdrawRate: 1, withdrawExchangeRate: 25500, totalVND: 700, usdtPaid: 5,
      perDepositFeeAmount: 0.2, perDepositFeeCurrency: 'USDT', autoNoticeIn: true, showCardQuota: true,
      reportToken: `t${chatId}`, operators: [{ userId: '11', username: 'op' }]
    }))),
    Transaction.create([
      { chatId: OLD, type: 'deposit', amount: 500, messageId: '7', displayId: 1, timestamp: new Date(), senderName: 'A', message: '+500' },
      { chatId: OLD, type: 'deposit', amount: 200, messageId: '8', displayId: 2, timestamp: new Date(), senderName: 'A', message: '+200' },
      { chatId: OTHER, type: 'deposit', amount: 9, messageId: '7', displayId: 1, timestamp: new Date(), senderName: 'A', message: '+9' }
    ]),
    Card.create({ chatId: OLD, cardCode: 'C1', total: 10 }),
    Config.create([
      { key: `PIC_MODE_${OLD}`, value: 'true' }, { key: `QR_MODE_${OLD}`, value: 'true' },
      { key: `CURRENCY_UNIT_${OLD}`, value: 'KRW' }, { key: `PIC_MODE_${OTHER}`, value: 'true' }
    ]),
    User.create({ userId: '11', username: 'op', allowedGroups: [OLD, OTHER],
      groupPermissions: [{ chatId: OTHER, numberFormat: 'default' }, { chatId: OLD, numberFormat: 'default' }] }),
    BroadcastGroupSet.create({ tag: 'vip', chatIds: [OLD, OTHER] }),
    BroadcastSchedule.collection.insertOne({ target: OLD, timeHHmm: '09:00' })
  ]);
};
const dump = async () => JSON.stringify(await Promise.all(models.map((model) => model.collection.find().sort({ _id: 1 }).toArray())));

const tests = {
  'chuyển đủ cài đặt và sổ, một lần dù Telegram báo hai lần': async () => {
    await seed();
    const before = await Group.findOne({ chatId: OLD }).lean();
    const other = await Group.findOne({ chatId: OTHER }).lean();
    await isQrModeEnabled(Number(NEW)); // bộ nhớ đệm đã ghi "tắt" cho ID mới
    const results = await Promise.all([handleGroupMigration(bot, toEvent), handleGroupMigration(bot, fromEvent)]);
    assert.deepEqual(results, ['moved', 'moved']);
    assert.equal(await handleGroupMigration(bot, fromEvent), 'nothing');
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], NEW);
    // Con trỏ tới báo cáo ghim ở nhóm cũ được bỏ đi, còn lại giữ nguyên
    for (const field of ['liveReportMessageIds', 'liveReportKept', 'liveReportKind']) delete before[field];
    assert.deepEqual(await Group.findOne({ chatId: NEW }).lean(), { ...before, chatId: NEW });
    assert.deepEqual(await Group.findOne({ chatId: OTHER }).lean(), other);
    assert.equal(await Group.countDocuments(), 2);
    const rows = await Transaction.find({ chatId: NEW }).sort({ displayId: 1 }).lean();
    assert.deepEqual(rows.map((t) => [t.amount, t.displayId, t.messageId, t.oldMessageId]), [[500, 1, undefined, '7'], [200, 2, undefined, '8']]);
    assert.equal(await Transaction.countDocuments({ chatId: OTHER, messageId: '7' }), 1);
    assert.equal(await Card.countDocuments({ chatId: NEW }), 1);
    assert.deepEqual((await Config.find().lean()).map((c) => c.key).sort(),
      [`CURRENCY_UNIT_${NEW}`, `PIC_MODE_${NEW}`, `PIC_MODE_${OTHER}`, `QR_MODE_${NEW}`].sort());
    assert.deepEqual([await isPicModeEnabled(NEW), await isQrModeEnabled(Number(NEW))], [true, true]);
    const user = await User.findOne({ userId: '11' }).lean();
    assert.deepEqual([user.allowedGroups, user.groupPermissions.map((p) => p.chatId)], [[OTHER, NEW], [OTHER, NEW]]);
    assert.deepEqual((await BroadcastGroupSet.findOne().lean()).chatIds, [OTHER, NEW]);
    assert.equal((await BroadcastSchedule.findOne().lean()).target, NEW);
  },
  'ID mới có bản ghi trống thì thay, đã có sổ thì không gộp': async () => {
    await seed();
    await Group.create({ chatId: NEW });
    assert.equal(await handleGroupMigration(bot, toEvent), 'moved');
    assert.equal((await Group.findOne({ chatId: NEW }).lean()).exchangeRate, 26000);
    await seed();
    await Transaction.create({ chatId: NEW, type: 'deposit', amount: 1, messageId: '1', timestamp: new Date(), senderName: 'A', message: '+1' });
    const before = await dump();
    assert.equal(await handleGroupMigration(bot, toEvent), 'conflict');
    assert.equal(await dump(), before);
    assert.ok(sent[0][1].includes('未自动合并'));
  },
  'lỗi giữa chừng: không đổi gì, thử lại thì xong; lệnh ở nhóm mới phải chờ': async () => {
    await seed();
    const before = await dump();
    const real = Card.collection.updateMany;
    let failures = 0;
    let seen = '';
    console.error = () => {};
    Card.collection.updateMany = function fail(...args) {
      failures += 1;
      if (failures <= 2) throw new Error('giả lập lỗi');
      return real.apply(this, args);
    };
    try {
      const failed = handleGroupMigration(bot, toEvent, []);
      assert.equal(await failed, 'failed');
      assert.equal(await dump(), before);
      const moving = handleGroupMigration(bot, toEvent, [50]);
      const command = waitForGroupMigration(Number(NEW)).then(async () => { seen = (await Group.findOne({ chatId: NEW }).lean()).exchangeRate; });
      assert.equal(await moving, 'moved');
      await command;
      assert.equal(seen, 26000);
    } finally {
      delete Card.collection.updateMany;
    }
  },
  'nhóm bot chưa có dữ liệu: im lặng': async () => {
    await seed();
    assert.equal(await handleGroupMigration(bot, { chat: { id: -999 }, migrate_to_chat_id: -100999 }), 'nothing');
    assert.equal(sent.length, 0);
  }
};

(async () => {
  const log = console.log;
  let failed = 0;
  await mongoose.connect(process.env.MONGODB_URI, { dbName: DB });
  assert.equal(mongoose.connection.db.databaseName, DB);
  try {
    await Promise.all(models.map((model) => model.init()));
    console.log = () => {};
    for (const [name, run] of Object.entries(tests)) {
      try { await run(); } catch (error) { failed += 1; log('SAI', name); log(error); }
    }
  } finally {
    if (mongoose.connection.db.databaseName === DB) await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
  log(failed ? `failed ${failed}/${Object.keys(tests).length}` : `all passed ${Object.keys(tests).length}`);
  process.exit(failed ? 1 : 0);
})().catch((error) => { process.stderr.write(`${error.stack}\n`); process.exit(1); });
