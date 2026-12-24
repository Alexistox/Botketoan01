/**
 * Đọc tin giao dịch của bot "Tiền về" để tự ghi sổ. Chặt hơn textParser vì không có người kiểm lại:
 * nội dung chuyển khoản do người chuyển tự viết nên không bao giờ được dùng để lấy số tiền.
 */
const AMOUNT = '(\\d{1,3}(?:[.,]\\d{3})+|\\d+)';
const UNIT = '(?:đ|vnđ|vnd)';

/** "- Tiền vào / 收入: +1.000.000 đ", "✳️ Tiền vào: 0 đ", "- 支出: -500.000 VND" */
const LABEL_LINE = new RegExp(
  `^[^\\p{L}\\p{N}]*(tiền vào|tiền ra|收入|支出)(?:\\s*/\\s*(tiền vào|tiền ra|收入|支出))?\\s*[:：]\\s*([+\\-–]?)\\s*${AMOUNT}\\s*${UNIT}\\s*$`,
  'iu'
);
/** Mẫu 3, chỉ ở dòng đầu: "+1.000.000 đ · ACB". Tin /gd có 🟢/🔴 đứng trước nên không khớp. */
const SIGNED_FIRST_LINE = new RegExp(`^([+\\-–])\\s*${AMOUNT}\\s*${UNIT}(?:\\s*·.*)?$`, 'iu');
// ℹ (Mẫu 2) được Unicode xếp vào loại chữ cái nên phải ghi riêng
const CONTENT_LINE = /^(?:[^\p{L}\p{N}]|ℹ)*(?:nội dung|转账内容)|^\s*📝/iu;
const TEST_NOTICE = /^\s*🧪/u;
const LOOKS_LIKE_NOTICE = /(?:tiền vào|tiền ra|收入|支出)[^\n]{0,20}[:：]/iu;

const labelDirection = (label) => (/^(?:tiền vào|收入)$/iu.test(label) ? 'in' : 'out');
const signDirection = (sign) => (sign === '+' ? 'in' : 'out');
const toNumber = (token) => Number(token.replace(/[.,]/g, ''));

/**
 * @param {string} text
 * @returns {{ direction: 'in'|'out', amount: number }|null} null khi không chắc chắn
 */
function parseBankNotice(text) {
  if (!text || typeof text !== 'string' || TEST_NOTICE.test(text)) return null;
  const lines = text.normalize('NFC').split('\n').map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return null;

  const first = lines[0].match(SIGNED_FIRST_LINE);
  if (first) {
    const amount = toNumber(first[2]);
    return amount > 0 ? { direction: signDirection(first[1]), amount } : null;
  }

  const found = [];
  for (const line of lines) {
    if (CONTENT_LINE.test(line)) break;
    const match = line.match(LABEL_LINE);
    if (!match) continue;
    const [, label, secondLabel, sign, token] = match;
    const amount = toNumber(token);
    if (amount === 0) continue; // Mẫu 2 luôn ghi cả hai chiều, chiều không có tiền là 0
    const direction = labelDirection(label);
    if (secondLabel && labelDirection(secondLabel) !== direction) return null;
    if (sign && signDirection(sign) !== direction) return null;
    found.push({ direction, amount });
  }
  return found.length === 1 ? found[0] : null;
}

/** Tin giao dịch thật mà không đọc được, để nhắc người dùng ghi tay. */
function looksLikeUnreadNotice(text) {
  return typeof text === 'string' && !TEST_NOTICE.test(text) && LOOKS_LIKE_NOTICE.test(text.normalize('NFC'));
}

module.exports = { parseBankNotice, looksLikeUnreadNotice };
