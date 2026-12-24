const {
  parseExtractedMoneyText,
  parseSpecialNumber,
  normalizeExtractedMoneyToken
} = require('../utils/formatter');
const {
  extractMoneyFromText,
  extractMoneyFromBankNotification
} = require('../utils/textParser');
const { parseBankInfoFromLabels } = require('../utils/qrBankKeywords');

const cases = [
  ['vision 20 000', () => parseExtractedMoneyText('20 000'), 20000],
  ['vision 20 000 đ', () => parseExtractedMoneyText('20 000 đ'), 20000],
  ['vision 20.000', () => parseExtractedMoneyText('20.000'), 20000],
  ['vision 20.000 đ', () => parseExtractedMoneyText('20.000 đ'), 20000],
  ['vision 20000', () => parseExtractedMoneyText('20000'), 20000],
  ['vision narrow space', () => parseExtractedMoneyText('20\u202F000'), 20000],
  ['vision nbsp', () => parseExtractedMoneyText('20\u00A0000 đ'), 20000],
  ['vision 1 234 567', () => parseExtractedMoneyText('1 234 567'), 1234567],
  ['vision 1.234.567', () => parseExtractedMoneyText('1.234.567'), 1234567],
  ['vision 10,000,000', () => parseExtractedMoneyText('10,000,000'), 10000000],
  ['vision 2500000.50', () => parseExtractedMoneyText('2500000.50'), 2500000.5],
  ['vision 3.500.000,75', () => parseExtractedMoneyText('3.500.000,75'), 3500000.75],
  ['vision 500,000', () => parseExtractedMoneyText('500,000 đ'), 500000],
  ['vision null', () => parseExtractedMoneyText('null'), null],
  ['vision ignore account', () => parseExtractedMoneyText('Số tiền 20 000 đ, STK 1044359772'), 20000],
  ['vision json', () => parseExtractedMoneyText('{"amount":"20 000"}'), 20000],
  ['vision decimal stays', () => parseExtractedMoneyText('20.50'), 20.5],
  ['user math 20.000 stays decimal', () => parseSpecialNumber('20.000'), 20],
  ['unit 26.5k', () => parseSpecialNumber('26.5k'), 26500],
  ['unit 1.5m', () => parseSpecialNumber('1.5m'), 1500000],
  ['unit 1,5m', () => parseSpecialNumber('1,5m'), 1500000],
  ['unit 1.5万', () => parseSpecialNumber('1.5万'), 15000],
  ['unit 1.5亿', () => parseSpecialNumber('1.5亿'), 150000000],
  ['unit 1.5m+500k', () => parseSpecialNumber('1.5m+500k'), 2000000],
  ['unit 1,500k', () => parseSpecialNumber('1,500k'), 1500000],
  ['unit 1m5', () => parseSpecialNumber('1m5'), 1500000],
  ['text 20 000 đ', () => extractMoneyFromText('Thành công\n20 000 đ'), 20000],
  ['text 20.000 đ', () => extractMoneyFromText('Số tiền: 20.000 đ'), 20000],
  ['text 500,000 đ', () => extractMoneyFromText('500,000 đ'), 500000],
  ['text narrow 20 000', () => extractMoneyFromText('20\u202F000 đ'), 20000],
  [
    'bank 入款',
    () => extractMoneyFromBankNotification('-  入款: +600,000 đ\n- 账户: 101036888'),
    600000
  ],
  [
    'bank 20 000 đ',
    () => extractMoneyFromBankNotification('Thành công\n20 000 đ\nSTK 1044359772'),
    20000
  ],
  ['token 20 000 vnd', () => normalizeExtractedMoneyToken('20 000 vnd'), '20000'],
  ['token 500.000', () => normalizeExtractedMoneyToken('500.000 vnd'), '500000'],
  ['token 810,000', () => normalizeExtractedMoneyToken('810,000 vnd'), '810,000'],
  [
    'qr spaced',
    () => parseBankInfoFromLabels(
      '金额 : 20 000 vnd\n' +
      '银行名称 : Vietcombank\n' +
      'số tk: 1234567890123\n' +
      'tên chủ tài khoản : Nguyễn Văn A'
    ).amount,
    20000
  ],
  [
    'qr dotted',
    () => parseBankInfoFromLabels(
      '金额 : 500.000 vnd\n' +
      '银行名称 : Vietcombank\n' +
      'số tk: 1234567890123\n' +
      'tên chủ tài khoản : Nguyễn Văn A'
    ).amount,
    500000
  ]
];

let failed = 0;
for (const [name, fn, expected] of cases) {
  let got;
  try {
    got = fn();
  } catch (error) {
    failed += 1;
    console.error('FAIL', name, error.message);
    continue;
  }
  const ok = Object.is(got, expected);
  if (!ok) {
    failed += 1;
    console.error('FAIL', name, 'got', got, 'expected', expected);
  }
}

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('all passed', cases.length);
