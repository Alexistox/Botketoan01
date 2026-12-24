/**
 * Reply 1 / 2 / 3 / 1*12 vào tin giao dịch: phải lấy số tiền giao dịch, không lấy số dư.
 * Không gọi Telegram hay DB. Chạy: node scripts/testBankNoticeReply.js
 */
const assert = require('node:assert/strict');
const tx = require('../controllers/transactionCommands');
let sent = null;
for (const name of ['handlePlusCommand', 'handleMinusCommand', 'handlePercentCommand']) {
  tx[name] = async (bot, msg) => { sent = msg.text; };
}
const { handlePicModeReply, handleBankNotificationReply } = require('../controllers/imageCommands');
const bot = { sendMessage: async () => ({ message_id: 9 }), deleteMessage: async () => true };

/** Năm mẫu tin của bot "Tiền về" (Bot-thongbao-sodu/src/template.js). */
const bankNotices = (type, amount, balance) => {
  const isIn = type === 'in';
  const s = isIn ? '+' : '-';
  const line = (text) => (balance ? `${text}\n` : '');
  const ck = 'NGUYEN VAN A chuyen FT00000000000001 GD 0000ABC1d234E5FG 241226-12:46:23';
  return {
    'Mẫu 1': `Có giao dịch mới!\n- Tiền ${isIn ? 'vào' : 'ra'}: ${s}${amount} đ\n- Tài khoản: 12345678 tại ACB\n- Tên: NGUYEN VAN A\n- Lúc: 24/12/2026 12:46:23\n${line(`- Số dư: ${balance} đ`)}- mã tham chiếu: 0001\n- Nội dung CK: ${ck}`,
    'Mẫu 2': `--------- ID: 1234567 ---------\n✳️ Tiền vào: ${isIn ? amount : 0} đ\n➖ Tiền ra: ${isIn ? 0 : amount} đ\n${line(`⛳ Số dư: ${balance} đ`)}🏦 Tài khoản: 12345678 ACB\n👤 Tên: NGUYEN VAN A\nℹ️ Nội dung: ${ck}\n⚓ mã tham chiếu: 0001\n⏰ Lúc: 24/12/2026 12:46:23`,
    'Mẫu 3': `${s}${amount} đ · ACB NGUYEN VAN A\n${ck}\n${line(`Số dư: ${balance} đ`)}`.trim(),
    '中文': `有新交易!\n- ${isIn ? '收入' : '支出'}: ${s}${amount} VND\n- 账号: 12345678 (ACB)\n- 户名: NGUYEN VAN A\n- 时间: 24/12/2026 12:46:23\n${line(`- 余额: ${balance} VND`)}- 参考号: 0001\n- 转账内容: ${ck}`,
    'Việt + 中文': `Có giao dịch mới! / 有新交易!\n- Tiền ${isIn ? 'vào' : 'ra'} / ${isIn ? '收入' : '支出'}: ${s}${amount} đ\n- Tài khoản / 账号: 12345678 (ACB)\n- Tên / 户名: NGUYEN VAN A\n- Lúc / 时间: 24/12/2026 12:46:23\n${line(`- Số dư / 余额: ${balance} đ`)}- Mã tham chiếu / 参考号: 0001\n- Nội dung CK / 转账内容: ${ck}`
  };
};

const AMOUNTS = [['1.000.000', 1000000], ['500.000', 500000], ['5.000', 5000], ['1,000,000', 1000000], ['500,000', 500000]];
const BALANCES = ['', '25.000.000', '1.200', '25,000,000'];

const reply = async (handler, text, body) => {
  sent = null;
  const msg = { text, chat: { id: -1001 }, from: { id: 1 }, message_id: 2, reply_to_message: { message_id: 1, text: body } };
  await handler(bot, msg, text);
  return sent;
};

(async () => {
  let count = 0;
  const failed = [];
  const check = (label, actual, expected) => {
    count += 1;
    if (actual !== expected) failed.push(`${label}: ${actual} !== ${expected}`);
  };
  for (const type of ['in', 'out']) {
    for (const [text, n] of AMOUNTS) {
      for (const balance of BALANCES) {
        for (const [name, body] of Object.entries(bankNotices(type, text, balance))) {
          const label = `${name} ${type} ${text} / ${balance || '-'}`;
          check(`${label} [1]`, await reply(handleBankNotificationReply, '1', body), `+${n}`);
          check(`${label} [1*12]`, await reply(handlePicModeReply, '1*12', body), `+${n}*12`);
          check(`${label} [2]`, await reply(handlePicModeReply, '2', body), `%${n}`);
          check(`${label} [3]`, await reply(handlePicModeReply, '3', body), `-${n}`);
        }
      }
    }
  }
  const acb = 'ACB: TK 51491307(VND) - 20,000 luc 20:45 24/12/2026. So du 50,000';
  check('ACB một dòng [3]', await reply(handlePicModeReply, '3', acb), '-20000');
  check('chữ thường [3]', await reply(handlePicModeReply, '3', '金额: 600,000 VND'), '-600000');
  assert.deepEqual(failed.slice(0, 10), [], `${failed.length} / ${count} sai`);
  console.log(`all passed ${count}`);
  process.exit(0);
})().catch((error) => { console.error(error.message); process.exit(1); });
