const assert = require('assert');
const {
  parseInlineLedgerQuery,
  displayedDepositId,
  pickDepositByReportId,
  pickPaymentByReportId,
  originalMessageLink,
  buildLedgerInlineResult
} = require('../utils/inlineLedgerLookup');

assert.deepStrictEqual(parseInlineLedgerQuery(''), { ok: true, empty: true });
assert.deepStrictEqual(parseInlineLedgerQuery('  36  '), {
  ok: true,
  empty: false,
  chatId: null,
  id: 36,
  kind: 'deposit'
});
assert.deepStrictEqual(parseInlineLedgerQuery('!2'), {
  ok: true,
  empty: false,
  chatId: null,
  id: 2,
  kind: 'payment'
});
assert.deepStrictEqual(parseInlineLedgerQuery('-100123 36'), {
  ok: true,
  empty: false,
  chatId: '-100123',
  id: 36,
  kind: 'deposit'
});
assert.deepStrictEqual(parseInlineLedgerQuery('123 !2'), {
  ok: true,
  empty: false,
  chatId: '-100123',
  id: 2,
  kind: 'payment'
});
assert.deepStrictEqual(parseInlineLedgerQuery('0'), { ok: false });
assert.deepStrictEqual(parseInlineLedgerQuery('!0'), { ok: false });
assert.deepStrictEqual(parseInlineLedgerQuery('abc'), { ok: false });
assert.deepStrictEqual(parseInlineLedgerQuery('36 extra'), { ok: false });
assert.deepStrictEqual(parseInlineLedgerQuery('-100123'), { ok: false });

// Báo cáo GitHub: mảng mới → cũ, ID cũ nhất = 1, ID mới nhất = length.
const positional = [
  { _id: 'new', details: '+300', messageId: '30' },
  { _id: 'mid', details: '+200', messageId: '20' },
  { _id: 'old', details: '+100', messageId: '10' }
];
assert.strictEqual(displayedDepositId(positional[0], 0, 3), 3);
assert.strictEqual(displayedDepositId(positional[2], 2, 3), 1);
assert.strictEqual(pickDepositByReportId(positional, 1)._id, 'old');
assert.strictEqual(pickDepositByReportId(positional, 3)._id, 'new');
assert.strictEqual(pickDepositByReportId(positional, 2)._id, 'mid');
assert.strictEqual(pickDepositByReportId(positional, 4), null);
assert.strictEqual(pickDepositByReportId([], 1), null);

// Báo cáo VPS: displayId thắng số vị trí. ID 36 vẫn đúng khi sổ đã tới 113.
const displayed = [
  { _id: 'latest', displayId: 113, details: '+113', messageId: '1130' },
  { _id: 'wanted', displayId: 36, details: '+36', messageId: '360' },
  { _id: 'older', displayId: 35, details: '+35', messageId: '350' }
];
assert.strictEqual(pickDepositByReportId(displayed, 36)._id, 'wanted');
assert.strictEqual(pickDepositByReportId(displayed, 113)._id, 'latest');
assert.strictEqual(pickDepositByReportId(displayed, 1), null);
assert.strictEqual(pickDepositByReportId(displayed, 3), null);

// Một dòng chưa có displayId vẫn lấy số vị trí như báo cáo.
const mixed = [
  { _id: 'fresh', details: '+9', messageId: '9' },
  { _id: 'stored', displayId: 36, details: '+36', messageId: '36' }
];
assert.strictEqual(displayedDepositId(mixed[0], 0, 2), 2);
assert.strictEqual(pickDepositByReportId(mixed, 2)._id, 'fresh');
assert.strictEqual(pickDepositByReportId(mixed, 36)._id, 'stored');

// 下发: cùng quy tắc vị trí, !1 là dòng cũ nhất.
const payments = [
  { _id: 'pay-new', details: '下发 20', messageId: '90' },
  { _id: 'pay-old', details: '下发 10', messageId: '80' }
];
assert.strictEqual(pickPaymentByReportId(payments, 1)._id, 'pay-old');
assert.strictEqual(pickPaymentByReportId(payments, 2)._id, 'pay-new');
assert.strictEqual(pickPaymentByReportId(payments, 3), null);

assert.strictEqual(
  originalMessageLink('-100987654321', '360'),
  'https://t.me/c/987654321/360'
);
assert.strictEqual(originalMessageLink('-100987654321', null), null);

const result = buildLedgerInlineResult({
  tx: displayed[1],
  chatId: '-100987654321',
  id: 36,
  kind: 'deposit',
  groupTitle: 'Nhóm A',
  labelGroup: false
});
assert.strictEqual(result.type, 'article');
assert.strictEqual(result.title, 'ID 36');
assert.strictEqual(result.url, 'https://t.me/c/987654321/360');
assert.ok(result.description.includes('+36'));
assert.ok(result.description.includes('https://t.me/c/987654321/360'));
assert.strictEqual(result.input_message_content.message_text, result.url);

const labeled = buildLedgerInlineResult({
  tx: payments[0],
  chatId: '-100111',
  id: 2,
  kind: 'payment',
  groupTitle: 'Nhóm B',
  labelGroup: true
});
assert.strictEqual(labeled.title, 'ID !2 · Nhóm B');
assert.ok(labeled.description.includes('Nhóm B'));
assert.strictEqual(labeled.url, 'https://t.me/c/111/90');

console.log('testInlineLedgerLookup: ok');
