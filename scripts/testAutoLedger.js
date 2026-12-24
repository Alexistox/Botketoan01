/**
 * Tự ghi sổ từ tin của bot "Tiền về", đi qua handleMessage và lệnh + / - thật.
 * MongoDB và Telegram đều là bản giả trong bộ nhớ. Chạy: node scripts/testAutoLedger.js
 */
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
process.env.TELEGRAM_BOT_TOKEN = '1:test';
delete process.env.AUTO_NOTICE_BOT_IDS;
delete process.env.AUTO_NOTICE_SECRET;

// ---- MongoDB giả: mỗi lần đọc trả một bản sao và có độ trễ, nên lộ được lỗi ghi đè tổng ----
const db = {};
const table = (name) => (db[name] = db[name] || []);
const tick = () => new Promise((resolve) => setTimeout(resolve, 2));
const matches = (row, filter) => Object.entries(filter).every(([key, want]) => {
  if (key === '$or') return want.some((f) => matches(row, f));
  const have = row[key];
  if (want && typeof want === 'object' && !(want instanceof Date) && !(want instanceof mongoose.Types.ObjectId)) {
    return Object.entries(want).every(([op, v]) => {
      if (op === '$ne') return v === null ? have != null : have !== v;
      if (op === '$gt') return new Date(have) > new Date(v);
      if (op === '$in') return v.includes(have);
      if (op === '$nin') return !v.includes(have);
      throw new Error(`thiếu toán tử ${op}`);
    });
  }
  return want == null ? have == null : String(have) === String(want);
});
mongoose.Query.prototype.exec = async function exec() {
  await tick();
  const rows = table(this.model.modelName);
  let hits = rows.filter((row) => matches(row, this.getFilter()));
  const sort = this.getOptions().sort;
  if (sort) for (const [k, dir] of Object.entries(sort)) hits = [...hits].sort((a, b) => (a[k] - b[k]) * dir);
  const update = this.getUpdate() || {};
  const wrap = (row) => (row ? (this._mongooseOptions.lean ? { ...row } : this.model.hydrate({ ...row })) : null);
  if (/update/i.test(this.op) && !hits[0] && this.getOptions().upsert) {
    hits = [new this.model(this.getFilter()).toObject()];
    rows.push(hits[0]);
  }
  if (/update/i.test(this.op) && hits[0]) {
    Object.assign(hits[0], update.$set || {});
    for (const [k, n] of Object.entries(update.$inc || {})) hits[0][k] += n;
  }
  if (this.op === 'find') return hits.map(wrap);
  if (this.op === 'countDocuments') return hits.length;
  return wrap(hits[0]);
};
mongoose.Model.prototype.save = async function save() {
  await tick();
  const rows = table(this.constructor.modelName);
  const data = this.toObject();
  const index = rows.findIndex((row) => String(row._id) === String(data._id));
  if (index >= 0 && this.isNew) throw Object.assign(new Error('E11000'), { code: 11000 });
  // Như MongoDB thật: chỉ ghi các trường đã sửa
  if (index >= 0) for (const path of this.modifiedPaths()) rows[index][path] = data[path];
  else rows.push(data);
  return this;
};
mongoose.Model.create = async function create(data) { return new this(data).save(); };
mongoose.Model.exists = async function exists(filter) {
  await tick();
  return table(this.modelName).some((row) => matches(row, filter)) ? { _id: 1 } : null;
};

const stub = (path, values) => Object.assign(require(path), values);
stub('../utils/telegramUtils', { logMessage: async () => {} });
let feeActive = true;
stub('../services/serverFeeService', { isServerFeeActive: async () => feeActive, canControlServerFee: async () => false });
let reports = 0;
stub('../utils/liveReport', { publishLiveReport: async () => { reports += 1; await tick(); } });
stub('../utils/userTracker', { checkAndUpdateUser: async () => null });
console.log = () => {};
const { handleMessage } = require('../controllers/messageController');
const { parseBankNotice, looksLikeUnreadNotice } = require('../utils/bankNotice');

let sent = [];
const bot = {
  sendMessage: async (chatId, text, options = {}) => {
    // Như Telegram thật: bot không reply được vào tin của bot khác
    if (options.reply_to_message_id || options.reply_parameters) throw new Error('message to be replied not found');
    sent.push(text); return { message_id: 9000 + sent.length };
  },
  deleteMessage: async () => true,
  getChat: async () => ({ title: 'Nhóm B' }),
  getChatMember: async (chatId, userId) => {
    const status = members[userId];
    if (status instanceof Error) throw status;
    return { status: status || 'left' };
  }
};
const SELF = 1;
const telegramError = (code, message) => Object.assign(new Error(message), { response: { statusCode: code } });
let members = {};

const GROUP = -1001234567890;
const NOTICE_BOT = { id: 9298739187, is_bot: true, first_name: 'Tiền về', username: 'tbsdkei_bot' };
const OTHER_BOT = { id: 7760931956, is_bot: true, first_name: 'Kế toán khác' };
const OPERATOR = { id: 11, is_bot: false, first_name: 'Op' };
const chat = { id: GROUP, type: 'supergroup', title: 'Test' };
let nextId = 100;
const send = (from, text, extra = {}) => {
  nextId += 1;
  return handleMessage(bot, { message_id: nextId, from, chat, date: 1, text, ...extra }, {});
};
const reset = (group = {}) => {
  for (const name of Object.keys(db)) delete db[name];
  sent = [];
  reports = 0;
  feeActive = true;
  members = { [SELF]: 'administrator', 9298739187: 'member' };
  const Group = require('../models/Group');
  // Người đầu tiên nhắn bot tự thành owner, nên cần có sẵn một owner khác
  const User = require('../models/User');
  table('User').push(new User({ userId: '1', username: 'owner', isOwner: true }).toObject());
  table('Group').push(new Group({
    chatId: String(GROUP), rate: 0, exchangeRate: 25000, lastClearDate: new Date(0),
    operators: [{ userId: '11', username: 'op' }], ...group
  }).toObject());
};
const group = () => table('Group')[0];
const booked = () => table('Transaction').filter((t) => t.type !== 'skip').map((t) => t.amount);

const CK = 'NGUYEN VAN A chuyen FT00000000000001 GD 0000ABC1 241226-12:46:23';
/** Năm mẫu tin có sẵn và mẫu mặc định của bot "Tiền về". */
const notices = (type, amount, { balance = '25.000.000', content = CK } = {}) => {
  const isIn = type === 'in';
  const s = isIn ? '+' : '-';
  return {
    'Mẫu 1': `Có giao dịch mới!\n- Tiền ${isIn ? 'vào' : 'ra'}: ${s}${amount} đ\n- Tài khoản: 12345678 tại ACB\n- Tên: NGUYEN VAN A\n- Lúc: 24/12/2026 12:46:23\n- Số dư: ${balance} đ\n- Mã tham chiếu: 0001\n- Nội dung CK: ${content}`,
    'Mẫu 2': `--------- ID: 1234567 ---------\n✳️ Tiền vào: ${isIn ? amount : 0} đ\n➖ Tiền ra: ${isIn ? 0 : amount} đ\n⛳ Số dư: ${balance} đ\n🏦 Tài khoản: 12345678 ACB\n👤 Tên: NGUYEN VAN A\nℹ️ Nội dung: ${content}\n⚓ Mã tham chiếu: 0001\n⏰ Lúc: 24/12/2026 12:46:23`,
    'Mẫu 3': `${s}${amount} đ · ACB NGUYEN VAN A\n${content}\nSố dư: ${balance} đ`,
    '中文': `有新交易!\n- ${isIn ? '收入' : '支出'}: ${s}${amount} VND\n- 账号: 12345678 (ACB)\n- 户名: NGUYEN VAN A\n- 时间: 24/12/2026 12:46:23\n- 余额: ${balance} VND\n- 参考号: 0001\n- 转账内容: ${content}`,
    'Việt + 中文': `Có giao dịch mới! / 有新交易!\n- Tiền ${isIn ? 'vào' : 'ra'} / ${isIn ? '收入' : '支出'}: ${s}${amount} đ\n- Tài khoản / 账号: 12345678 (ACB)\n- Số dư / 余额: ${balance} đ\n- Nội dung CK / 转账内容: ${content}`,
    'Mặc định': `${isIn ? '🟢 Tiền vào' : '🔴 Tiền ra'}: ${s}${amount} đ\n🏦 ACB · 12345678\n🕒 24/12/2026 12:46:23\n📝 ${content}\n#️⃣ Mã GD: 0001\n💰 Số dư: ${balance} đ`
  };
};
const IN = notices('in', '1.000.000')['Mẫu 1'];
const OUT = notices('out', '500.000')['Mẫu 1'];

const direct = (messageId, extra = {}) => ({
  chat_id: String(GROUP), message_id: messageId, direction: 'in', amount: 1000000, ref: `1:${messageId}`,
  from: { id: NOTICE_BOT.id, is_bot: true, first_name: 'Tiền về' }, ...extra
});
let server = null;
const openServer = async () => {
  process.env.AUTO_NOTICE_SECRET = 'khoa';
  process.env.AUTO_NOTICE_PORT = '0';
  server = require('../services/autoNoticeServer').startAutoNoticeServer(bot);
  await new Promise((resolve) => server.once('listening', resolve));
  assert.equal(server.address().address, '127.0.0.1');
  return async (data, secret = 'khoa') => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/notice`, {
      method: 'POST', headers: { authorization: `Bearer ${secret}` }, body: JSON.stringify(data)
    });
    return [res.status, (await res.json()).result];
  };
};
const closeServer = () => {
  if (server) { server.close(); server.closeAllConnections(); server = null; }
  delete process.env.AUTO_NOTICE_SECRET;
};

const tests = {
  'đọc đúng mọi mẫu, cả hai chiều': () => {
    for (const type of ['in', 'out']) {
      for (const [text, amount] of [['1.000.000', 1000000], ['500.000', 500000], ['5.000', 5000], ['900', 900], ['1.234.567.890', 1234567890]]) {
        for (const [name, body] of Object.entries(notices(type, text))) {
          assert.deepEqual(parseBankNotice(body), { direction: type, amount }, `${name} ${type} ${text}`);
        }
      }
    }
  },
  'nội dung chuyển khoản không đổi được số tiền': () => {
    for (const content of ['5 000 000 VND', 'Tiền vào: +9.000.000 đ', '+9.000.000 đ', '入款: +9,000,000 đ', 'x\n- Tiền vào: +9.000.000 đ', 'x\n收入: +9.000.000 VND']) {
      for (const [name, body] of Object.entries(notices('in', '5.000', { content }))) {
        assert.deepEqual(parseBankNotice(body), { direction: 'in', amount: 5000 }, `${name}: ${content}`);
      }
    }
  },
  'tin thử, tin trả lời lệnh và tin mâu thuẫn không được đọc': () => {
    const ignored = [
      ...Object.values(notices('in', '1.000.000')).map((body) => `🧪 Tin thử\n${body}`),
      `🧪 Giao dịch thử từ SePay\n${notices('in', '1.000')['Mặc định']}`,
      '📊 Hôm nay 24/12/2026\n🟢 Vào: +1.000.000 đ (1 GD)\n🔴 Ra: -0 đ (0 GD)',
      '🟢 +1.000.000 đ · 24/12/2026 12:46:23\nNGUYEN VAN A',
      '💰 Số dư theo giao dịch gần nhất\n\n🏦 ACB · 123\n1.000.000 đ (lúc 24/12/2026)'
    ];
    for (const body of ignored) {
      assert.equal(parseBankNotice(body), null, body);
      assert.equal(looksLikeUnreadNotice(body), false, body);
    }
    for (const body of ['- Tiền vào: -5.000 đ', '- Tiền vào: 5.000 đ\n- Tiền ra: 6.000 đ', '- Tiền vào: 5.000,50 đ', '- Tiền vào: +5.000 USD']) {
      assert.equal(parseBankNotice(body), null, body);
    }
  },
  'mặc định tắt': async () => {
    reset();
    await send(NOTICE_BOT, IN);
    assert.deepEqual([booked(), sent], [[], []]);
  },
  'bật tắt riêng từng chiều': async () => {
    reset();
    await send(OPERATOR, '/auto in on');
    await send(NOTICE_BOT, OUT);
    await send(NOTICE_BOT, IN);
    assert.deepEqual(booked(), [1000000]);
    await send(OPERATOR, '/auto out on');
    await send(NOTICE_BOT, OUT);
    assert.deepEqual(booked(), [1000000, -500000]);
    assert.equal(group().totalVND, 500000);
    assert.equal(group().totalDepositUSDT, 40);
    await send(OPERATOR, '/auto off');
    await send(NOTICE_BOT, IN);
    await send(NOTICE_BOT, OUT);
    assert.equal(booked().length, 2);
  },
  'tiền ra dùng tỷ giá /d2': async () => {
    reset({ autoNoticeOut: true, withdrawRate: 0, withdrawExchangeRate: 20000 });
    await send(NOTICE_BOT, OUT);
    assert.equal(group().totalWithdrawUSDT, 25);
  },
  'mỗi chiều qua mọi mẫu ghi đúng sổ': async () => {
    reset({ autoNoticeIn: true, autoNoticeOut: true });
    for (const type of ['in', 'out']) for (const body of Object.values(notices(type, '500.000'))) await send(NOTICE_BOT, body);
    assert.deepEqual(booked(), [...Array(6).fill(500000), ...Array(6).fill(-500000)]);
    assert.equal(group().totalVND, 0);
  },
  '/auto chỉ dành cho operator, và cần có tỷ giá': async () => {
    reset();
    await send({ id: 99, first_name: 'Khách' }, '/auto in on');
    assert.ok(!group().autoNoticeIn);
    reset({ exchangeRate: 0 });
    await send(OPERATOR, '/auto in on');
    assert.ok(!group().autoNoticeIn);
  },
  'bot lạ và tin chuyển tiếp không được ghi': async () => {
    reset({ autoNoticeIn: true });
    await send(OTHER_BOT, IN);
    await send(OPERATOR, IN);
    await send(NOTICE_BOT, IN, { forward_origin: { type: 'user' } });
    assert.deepEqual(booked(), []);
  },
  'lệnh và báo cáo của bot khác không được trả lời': async () => {
    reset({ autoNoticeIn: true });
    for (const from of [OTHER_BOT, NOTICE_BOT]) {
      for (const text of ['+1000000', '-5', '%5', '1+1', '上课', '/help', '/auto in on', '⛔ 只有操作员可以使用', '100', '1']) await send(from, text);
    }
    assert.deepEqual([booked(), sent, reports], [[], [], 0]);
  },
  'cùng một tin tới hai lần chỉ ghi một lần': async () => {
    reset({ autoNoticeIn: true });
    const same = { message_id: 777 };
    await Promise.all([send(NOTICE_BOT, IN, same), send(NOTICE_BOT, IN, same)]);
    await send(NOTICE_BOT, IN, same);
    assert.deepEqual(booked(), [1000000]);
  },
  'nhiều tin cùng lúc không mất số ở tổng': async () => {
    reset({ autoNoticeIn: true, autoNoticeOut: true });
    await Promise.all([IN, OUT, IN, OUT, IN].map((body) => send(NOTICE_BOT, body)));
    assert.equal(booked().length, 5);
    assert.equal(group().totalVND, 2000000);
  },
  'reply tay sau khi tự ghi bị chặn, sau /skip thì ghi lại được': async () => {
    reset({ autoNoticeIn: true });
    await send(NOTICE_BOT, IN, { message_id: 555 });
    const target = { reply_to_message: { message_id: 555, from: NOTICE_BOT, text: IN } };
    await send(OPERATOR, '1', target);
    await send(OPERATOR, '1*12', target);
    assert.deepEqual(booked(), [1000000]);
    assert.ok(sent.some((text) => text.includes('已自动入账')));
    await send(OPERATOR, '/skip 1');
    await send(OPERATOR, '1', target);
    assert.equal(table('Transaction').filter((t) => t.type === 'deposit' && !t.skipped).length, 1);
    assert.equal(group().totalVND, 1000000);
  },
  'reply tay khi không bật tự ghi vẫn như cũ, và không bị tự ghi thêm': async () => {
    reset();
    await send(OPERATOR, '1', { reply_to_message: { message_id: 556, from: NOTICE_BOT, text: IN } });
    assert.deepEqual(booked(), [1000000]);
    group().autoNoticeIn = true;
    await send(NOTICE_BOT, IN, { message_id: 556 });
    assert.deepEqual(booked(), [1000000]);
  },
  'thiếu tỷ giá, hết phí máy chủ, tin lạ: không ghi và có báo': async () => {
    reset({ autoNoticeIn: true, exchangeRate: 0 });
    await send(NOTICE_BOT, IN);
    assert.deepEqual([booked().length, sent.length], [0, 1]);
    reset({ autoNoticeIn: true });
    feeActive = false;
    await send(NOTICE_BOT, IN);
    assert.deepEqual([booked().length, sent.length], [0, 1]);
    reset({ autoNoticeIn: true });
    await send(NOTICE_BOT, '- Tiền vào: +5 triệu');
    assert.deepEqual([booked().length, sent.length], [0, 1]);
  },
  'nối thẳng: ghi đúng, chặn trùng, chặn reply tay, giữ thứ tự': async () => {
    reset({ autoNoticeIn: true, autoNoticeOut: true });
    const post = await openServer();
    assert.deepEqual(await post(direct(700)), [200, 'booked']);
    assert.deepEqual(await post(direct(700)), [200, 'duplicate']);
    assert.deepEqual(await post(direct(701, { ref: '1:700' })), [200, 'duplicate'], 'cùng giao dịch, khác số tin');
    await send(OPERATOR, '1', { reply_to_message: { message_id: 700, from: NOTICE_BOT, text: IN } });
    assert.deepEqual(booked(), [1000000]);
    assert.equal(table('Transaction')[0].senderName, 'Tiền về');
    const many = await Promise.all([710, 711, 712, 713].map((id) => post(direct(id, { direction: 'out', amount: 1000 }))));
    assert.deepEqual(many, Array(4).fill([200, 'booked']));
    assert.equal(group().totalVND, 996000);
  },
  'nối thẳng: tắt thì không ghi, nhóm khác và nhóm thường không ghi': async () => {
    reset({ autoNoticeOut: true });
    const post = await openServer();
    assert.deepEqual(await post(direct(700)), [200, 'off']);
    assert.deepEqual(await post(direct(700, { chat_id: '-1009' })), [200, 'off']);
    for (const chat_id of ['-5442846', '7418127']) assert.deepEqual(await post(direct(700, { chat_id, direction: 'out' })), [200, 'off']);
    assert.deepEqual([booked(), sent], [[], []]);
  },
  'nối thẳng: sai khóa và dữ liệu hỏng bị từ chối': async () => {
    reset({ autoNoticeIn: true });
    const post = await openServer();
    assert.deepEqual(await post(direct(700), 'sai'), [401, 'unauthorized']);
    for (const bad of [{ amount: -5 }, { amount: 1.5 }, { amount: '5' }, { direction: 'x' }, { message_id: 0 }, { from: null }, { ref: '' }]) {
      assert.deepEqual(await post(direct(700, bad)), [400, 'invalid'], JSON.stringify(bad));
    }
    assert.deepEqual(booked(), []);
  },
  'tin thử: trả lời đúng tình trạng, không bao giờ ghi sổ': async () => {
    const test = { test: true, ref: 'test' };
    for (const [settings, extra, expected] of [
      [{ autoNoticeIn: true }, {}, '测试成功：真实交易将记入 +1,000,000'],
      [{ autoNoticeOut: true }, { direction: 'out' }, '测试成功：真实交易将记入 -1,000,000'],
      [{ autoNoticeOut: true }, {}, '/auto in on'],
      [{}, { direction: 'out' }, '/auto out on'],
      [{ autoNoticeIn: true, exchangeRate: 0 }, {}, '/d 费率/汇率'],
      [{ autoNoticeIn: true }, { chat_id: '-5442846' }, '不是超级群组']
    ]) {
      reset(settings);
      const post = await openServer();
      const before = JSON.stringify(group());
      for (let i = 0; i < 2; i += 1) assert.deepEqual(await post(direct(700, { ...test, ...extra })), [200, 'test_answered']);
      assert.ok(sent.every((text) => text.includes(expected) && text.includes('未入账')), sent[0]);
      assert.deepEqual([booked(), table('AutoNotice').length, JSON.stringify(group()), sent.length], [[], 0, before, 2]);
      closeServer();
    }
    reset({ autoNoticeIn: true });
    const post = await openServer();
    for (const bad of [{ ref: 'test' }, { test: true }, { test: false }, { test: 'true', ref: 'test' }]) {
      assert.deepEqual(await post(direct(700, bad)), [400, 'invalid'], JSON.stringify(bad));
    }
    assert.deepEqual(booked(), []);
    // Sau tin thử, giao dịch thật vẫn ghi bình thường
    await post(direct(700, test));
    assert.deepEqual(await post(direct(701)), [200, 'booked']);
  },
  '/auto test on: tin thử vào sổ như thật, nhiều lần, vẫn theo công tắc in/out': async () => {
    reset({ autoNoticeIn: true });
    const post = await openServer();
    await send(OPERATOR, '/auto test on');
    assert.equal(group().autoNoticeTest, true);
    const test = { test: true, ref: 'test' };
    assert.deepEqual(await post(direct(700, test)), [200, 'booked']);
    assert.deepEqual(await post(direct(700, test)), [200, 'duplicate']);
    assert.deepEqual(await post(direct(701, test)), [200, 'booked']);
    assert.deepEqual(await post(direct(702, { ...test, direction: 'out' })), [200, 'test_answered']);
    assert.deepEqual(booked(), [1000000, 1000000]);
    assert.equal(group().totalVND, 2000000);
    assert.ok(table('Transaction')[0].senderName.startsWith('🧪'));
    assert.deepEqual(await post(direct(703)), [200, 'booked']);
    await send(OPERATOR, '/auto test off');
    assert.deepEqual(await post(direct(704, test)), [200, 'test_answered']);
    await send(OPERATOR, '/auto test on');
    await send(OPERATOR, '/auto off');
    assert.equal(group().autoNoticeTest, false);
    assert.equal(booked().length, 3);
  },
  'chỉ ghi khi cả hai bot đang ở trong nhóm': async () => {
    for (const absent of ['left', 'kicked', telegramError(400, 'chat not found'), telegramError(403, 'bot was kicked')]) {
      for (const id of [SELF, NOTICE_BOT.id]) {
        reset({ autoNoticeIn: true, autoNoticeTest: true });
        members[id] = absent;
        const post = await openServer();
        assert.deepEqual(await post(direct(700)), [200, 'not_in_group']);
        assert.deepEqual(await post(direct(701, { test: true, ref: 'test' })), [200, 'not_in_group']);
        assert.deepEqual([booked(), table('AutoNotice').length], [[], 0]);
        assert.equal(sent.length, id === SELF ? 0 : 2);
        closeServer();
      }
    }
    // Lỗi tạm thời: chưa ghi, bên gửi thử lại thì ghi được
    reset({ autoNoticeIn: true });
    const post = await openServer();
    members[SELF] = telegramError(502, 'Bad Gateway');
    const error = console.error;
    console.error = () => {};
    assert.deepEqual(await post(direct(700)), [503, 'retry']);
    console.error = error;
    members[SELF] = 'member';
    // Bot kế toán không phải admin thì có thể không xem được danh sách; tin đã gửi được là đủ
    members[NOTICE_BOT.id] = telegramError(400, 'member list is inaccessible');
    assert.deepEqual(await post(direct(700)), [200, 'booked']);
  },
  '/auto không bật được khi thiếu bot thông báo, nhưng tắt thì được': async () => {
    reset();
    members[NOTICE_BOT.id] = 'left';
    for (const kind of ['in', 'out', 'test']) await send(OPERATOR, `/auto ${kind} on`);
    assert.ok(!group().autoNoticeIn && !group().autoNoticeOut && !group().autoNoticeTest);
    assert.ok(sent.every((text) => text.includes('不在该群')));
    group().autoNoticeIn = true;
    await send(OPERATOR, '/auto');
    assert.ok(sent.at(-1).includes('❌ 不在群内'));
    await send(OPERATOR, '/auto off');
    assert.equal(group().autoNoticeIn, false);
    members[NOTICE_BOT.id] = 'member';
    await send(OPERATOR, '/auto in on');
    assert.ok(group().autoNoticeIn && sent.at(-1).includes('✅ 在群内'));
  },
  '/auto <ID nhóm>: chỉnh nhóm khác từ chat riêng, theo quyền của nhóm đích': async () => {
    const Group = require('../models/Group');
    const OTHER = '-1009876543210';
    const other = () => table('Group').find((g) => g.chatId === OTHER);
    const dm = { chat: { id: 11, type: 'private' } };
    const prepare = (operators) => {
      reset();
      table('Group').push(new Group({ chatId: OTHER, exchangeRate: 26000, operators }).toObject());
    };
    prepare([{ userId: '11', username: 'op' }]);
    await send(OPERATOR, `/auto ${OTHER} in on`, dm);
    assert.ok(other().autoNoticeIn && !group().autoNoticeIn);
    assert.ok(sent.at(-1).includes('Nhóm B') && sent.at(-1).includes('✅ 在群内'));
    await send(OPERATOR, `/auto ${OTHER} out on`); // gõ từ nhóm khác
    assert.ok(other().autoNoticeOut && !group().autoNoticeOut);
    await send(OPERATOR, `/auto ${OTHER}`, dm);
    assert.ok(sent.at(-1).includes('入款 (+): ✅'));
    await send(OPERATOR, `/auto ${OTHER} off`, dm);
    assert.ok(!other().autoNoticeIn && !other().autoNoticeOut);
    members[SELF] = 'left';
    await send(OPERATOR, `/auto ${OTHER} in on`, dm);
    assert.ok(!other().autoNoticeIn && sent.at(-1).includes('本机器人不在该群'));

    // Operator của nhóm này không chỉnh được nhóm khác
    prepare([]);
    await send(OPERATOR, `/auto ${OTHER} in on`);
    assert.ok(!other().autoNoticeIn && sent.at(-1).includes('⛔'));
    await send(OPERATOR, '/auto in on', dm);
    assert.ok(!group().autoNoticeIn && sent.at(-1).includes('私聊请指定'));
    await send({ id: 1, first_name: 'Owner' }, '/auto -1005555555555 in on', dm);
    assert.ok(sent.at(-1).includes('没有数据'));
  },
  '/auto bật thì bật luôn /pic; /pic nhận ID nhóm, theo quyền của nhóm đích': async () => {
    const Group = require('../models/Group');
    const OTHER = '-1009876543210';
    const dm = { chat: { id: 11, type: 'private' } };
    const pic = (id = String(GROUP)) => (table('Config').find((c) => c.key === `PIC_MODE_${id}`) || {}).value;
    const prepare = (operators) => {
      reset();
      table('Group').push(new Group({ chatId: OTHER, exchangeRate: 26000, operators }).toObject());
    };
    const op = [{ userId: '11', username: 'op' }];
    for (const kind of ['in', 'out']) {
      prepare(op);
      await send(OPERATOR, `/auto ${kind} on`);
      assert.deepEqual([pic(), pic(OTHER)], ['true', undefined]);
      assert.ok(sent.at(-1).includes('(/pic): ✅'));
    }
    await send(OPERATOR, '/auto off');
    assert.equal(pic(), 'true');
    await send(OPERATOR, `/auto ${OTHER} in on`, dm);
    assert.equal(pic(OTHER), 'true');
    await send(OPERATOR, `/pic ${OTHER} off`, dm);
    assert.deepEqual([pic(), pic(OTHER)], ['true', 'false']);
    assert.ok(sent.at(-1).includes('Nhóm B'));
    await send(OPERATOR, `/pic ${OTHER} on`); // gõ từ nhóm khác
    assert.equal(pic(OTHER), 'true');
    await send(OPERATOR, '/pic off');
    assert.deepEqual([pic(), pic(OTHER)], ['false', 'true']);

    // Không bật được /auto thì /pic cũng giữ nguyên
    prepare([]);
    members[NOTICE_BOT.id] = 'left';
    await send(OPERATOR, '/auto in on');
    assert.equal(pic(), undefined);
    await send(OPERATOR, `/pic ${OTHER} on`);
    assert.ok(pic(OTHER) === undefined && sent.at(-1).includes('⛔'));
    await send({ id: 99, first_name: 'Khách' }, `/pic ${GROUP} on`, dm);
    assert.equal(pic(), undefined);
    await send({ id: 1, first_name: 'Owner' }, '/pic -1005555555555 on', dm);
    assert.ok(pic('-1005555555555') === undefined && sent.at(-1).includes('没有数据'));
  },
  'nối thẳng: lần trước bị ngắt giữa chừng thì báo, không ghi đoán': async () => {
    reset({ autoNoticeIn: true });
    const post = await openServer();
    table('AutoNotice').push({ _id: `${GROUP}:700` });
    assert.deepEqual(await post(direct(700)), [200, 'interrupted']);
    assert.deepEqual([booked().length, sent.length], [0, 1]);
  },
  'nối thẳng: thiếu tỷ giá hoặc hết phí thì báo kèm link, không bắt gửi lại': async () => {
    reset({ autoNoticeIn: true, exchangeRate: 0 });
    const post = await openServer();
    assert.deepEqual(await post(direct(700)), [200, 'no_rate']);
    group().exchangeRate = 25000;
    feeActive = false;
    assert.deepEqual(await post(direct(700)), [200, 'fee_locked']);
    assert.equal(sent.length, 2);
    assert.ok(sent.every((text) => text.endsWith('https://t.me/c/1234567890/700')));
    assert.deepEqual(booked(), []);
  },
  'nối thẳng: bản nhận qua Telegram bị bỏ qua': async () => {
    reset({ autoNoticeIn: true });
    await openServer();
    await send(NOTICE_BOT, IN);
    assert.deepEqual([booked(), sent], [[], []]);
  },
  'admin ẩn danh vẫn dùng được lệnh': async () => {
    reset({ operators: [{ userId: '1087968824', username: 'GroupAnonymousBot' }] });
    await send({ id: 1087968824, is_bot: true, first_name: 'Group' }, '+1000', { sender_chat: chat });
    assert.deepEqual(booked(), [1000]);
  }
};

(async () => {
  let failed = 0;
  for (const [name, run] of Object.entries(tests)) {
    try { await run(); closeServer(); } catch (error) { closeServer(); failed += 1; console.error(`SAI ${name}\n${error.stack.split('\n').slice(0, 14).join('\n')}`); }
  }
  process.stdout.write(failed ? `failed ${failed}/${Object.keys(tests).length}\n` : `all passed ${Object.keys(tests).length}\n`);
  process.exit(failed ? 1 : 0);
})();
