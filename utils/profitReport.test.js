const test = require('node:test');
const assert = require('node:assert/strict');
const { parseUsdtPrice, calculateProfit, formatProfitMessage } = require('./profitReport');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const deposit = { totalDepositVND: 100e6, totalWithdrawVND: 0, totalDepositUSDT: 3920, totalUSDT: 3920 };
const fee10 = { perDepositFeeAmount: 1, perDepositFeeCurrency: 'USDT', perDepositFeeCount: 10, perDepositFeeTotalUsdt: 10 };

test('phí chỉ tính một lần', () => {
  const r = calculateProfit(deposit, 25000, fee10);
  near(r.profitBeforeFee, 80);
  near(r.profit, 90);
  near(r.payable, 3910);
  near(r.profitVnd, 2250000);
  near(r.marginPercent, 2.25);
  near(calculateProfit(deposit, r.breakEvenPrice, fee10).profit, 0);
  const text = formatProfitMessage(r, { fee: fee10 });
  assert.match(text, /每笔费用合计: 1\*10 = 10 USDT/);
  assert.match(text, /总利润<\/b>: <b>90 USDT/);
  assert.match(text, /保本价格: 25,575\.45/);
});

test('không bật phí thì không có dòng phí', () => {
  const r = calculateProfit(deposit, 25000);
  near(r.profit, 80);
  assert.doesNotMatch(formatProfitMessage(r), /每笔费用合计/);
});

test('có cả nạp và rút', () => {
  const r = calculateProfit({ ...deposit, totalWithdrawVND: 25e6, totalUSDT: 2900 }, 25000);
  near(r.profit, 100);
  near(r.withdrawnUsdt, 1020);
});

test('rút nhiều hơn nạp: giữ dấu âm, vẫn ra lời', () => {
  const r = calculateProfit({ totalDepositVND: 0, totalWithdrawVND: 2.5e6, totalDepositUSDT: 0, totalUSDT: -102 }, 25000);
  near(r.profit, 2);
  assert.equal(r.marginPercent, null);
  assert.equal(r.breakEvenPrice, null);
});

test('giá cao thì lỗ', () => {
  const r = calculateProfit(deposit, 27000);
  assert.ok(r.profit < 0);
  assert.match(formatProfitMessage(r), /总亏损<\/b>: <b>-216\.30 USDT/);
});

test('/bivnd: quy đổi, và khi thiếu /d2', () => {
  const vnd = { perDepositFeeAmount: 50000, perDepositFeeCurrency: 'VND', perDepositFeeCount: 5, perDepositFeeTotalUsdt: 10 };
  assert.match(formatProfitMessage(calculateProfit(deposit, 25000, vnd), { fee: vnd }), /50,000\*5 = 250,000 VND = 10 USDT/);
  const blocked = { ...vnd, perDepositFeeBlocked: true, perDepositFeeTotalUsdt: 0 };
  const r = calculateProfit(deposit, 25000, blocked);
  near(r.profit, 80);
  assert.match(formatProfitMessage(r, { fee: blocked }), /请先设置 \/d2/);
});

test('đọc giá', () => {
  for (const s of ['26500', '26,500', '26.500', '26.5k']) assert.equal(parseUsdtPrice(s), 26500, s);
  assert.equal(parseUsdtPrice('26500.5'), 26500.5);
  assert.ok(!(parseUsdtPrice('abc') > 0));
});
