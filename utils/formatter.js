/**
 * Định dạng số thông minh: không có dấu phẩy phần nghìn, dấu chấm phần thập phân
 * @param {Number} num - Số cần định dạng
 * @param {String} format - Loại format ('default' hoặc 'formatted')
 * @returns {String} - Chuỗi đã định dạng
 */
const formatSmart = (num, format = 'formatted') => {
  if (format === 'formatted') {
    return formatNumberWithCommas(num);
  }
  
  const floorVal = Math.floor(Math.abs(num));
  const fraction = Math.abs(num) - floorVal;
  
  if (fraction < 1e-9) {
    // Số nguyên: chỉ hiển thị số không có định dạng
    return Math.round(num).toString();
  } else {
    // Số thập phân: hiển thị với 2 chữ số sau dấu chấm
    return num.toFixed(2);
  }
};

/**
 * Định dạng số có dấu phẩy ngăn cách hàng nghìn và dấu chấm thập phân
 * @param {Number} num - Số cần định dạng
 * @returns {String} - Chuỗi đã định dạng với dấu phẩy
 */
const formatNumberWithCommas = (num) => {
  const floorVal = Math.floor(Math.abs(num));
  const fraction = Math.abs(num) - floorVal;
  
  let result = '';
  
  if (fraction < 1e-9) {
    // Số nguyên: thêm dấu phẩy ngăn cách hàng nghìn
    result = Math.round(num).toLocaleString('en-US');
  } else {
    // Số thập phân: thêm dấu phẩy và hiển thị 2 chữ số sau dấu chấm
    result = num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }
  
  return result;
};

/**
 * Định dạng giá trị tỷ lệ (rate)
 * @param {Number} num - Số cần định dạng
 * @returns {String} - Chuỗi đã định dạng với dấu chấm thập phân
 */
const formatRateValue = (num) => {
  // Đảm bảo num là số
  num = parseFloat(num);
  if (isNaN(num)) {
    return "0";
  }
  
  // Nếu là số nguyên, trả về không có số thập phân
  if (Number.isInteger(num)) {
    return num.toString();
  }
  
  // Nếu là số thập phân, đảm bảo sử dụng dấu chấm và loại bỏ các số 0 ở cuối
  return num.toString().replace(/\.?0+$/, '');
};

/**
 * Định dạng hệ số *x trong dòng giao dịch: (1 ± rate/100).
 * Tối đa 3 chữ số thập phân; nếu chữ số thứ 3 khác 0 thì hiện đủ 3,
 * không làm tròn mất thành 2 chữ số như toFixed(2) trước đây.
 * Ví dụ: 0.985 → "0.985", 0.98 → "0.98", 1 → "1.00"
 * @param {Number} num
 * @returns {String}
 */
const formatRateFactor = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n)) {
    return '0';
  }

  const rounded3 = Math.round(n * 1000) / 1000;
  const with3 = rounded3.toFixed(3);

  if (with3.endsWith('0')) {
    return rounded3.toFixed(2);
  }
  return with3;
};

/** true khi hệ số *x trung tính (hiển thị "/" thay vì *1.00/) */
const isNeutralRateFactor = (rateFactorStr) => {
  const n = Number(rateFactorStr);
  return Number.isFinite(n) && Math.abs(n - 1) < 1e-9;
};

/** true khi 汇率 y = 1 (không cần hiện /1) */
const isNeutralExchangeRate = (yValue) => {
  const n = Number(yValue);
  return Number.isFinite(n) && Math.abs(n - 1) < 1e-9;
};

const SUPERSCRIPT_MAP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '.': '·', '-': '⁻' };
const SUBSCRIPT_MAP = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '.': '.', '-': '₋' };

const toScriptDigits = (value, map) =>
  String(value).replace(/[0-9.\-]/g, (ch) => map[ch] || ch);

/**
 * Hậu tố x/y sau số tiền trong dòng giao dịch: x chỉ số trên, y chỉ số dưới.
 * Bỏ phần trung tính: y=1 → chỉ x (⁰·⁹²); x=1 → ⁄₁₄₆₀₀; cả hai =1 → "".
 */
const formatDepositRateSuffix = (rateFactor, yValue) => {
  const xNeutral = isNeutralRateFactor(rateFactor);
  const yNeutral = isNeutralExchangeRate(yValue);
  if (xNeutral && yNeutral) return '';
  const sup = toScriptDigits(rateFactor, SUPERSCRIPT_MAP);
  const sub = toScriptDigits(yValue, SUBSCRIPT_MAP);
  if (xNeutral) return ` ⁄${sub}`;
  if (yNeutral) return ` ${sup}`;
  return ` ${sup}⁄${sub}`;
};

/**
 * Chuyển giá trị báo cáo (số thô hoặc chuỗi đã format có dấu phẩy nghìn) sang số.
 * parseFloat("5,186,000") chỉ được 5 — gây sai tổng 总入款/总出款.
 */
const coerceReportNumber = (value) => {
  if (value == null || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const s = String(value).replace(/,/g, '').trim();
  if (s === '') return 0;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

const escapeTelegramMarkdownLinkText = (text) =>
  String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/`/g, '\\`');

const escapeTelegramMarkdownCodeContent = (text) => String(text).replace(/`/g, "'");

/**
 * Tên người gửi trong báo cáo (Markdown): chỉ chữ, không dùng mention/link Telegram.
 */
const formatSenderForReportMarkdown = (displayName, _telegramUserId, _telegramUsername) => {
  const raw = displayName == null ? '' : String(displayName).trim();
  const label = raw || '用户';
  return escapeTelegramMarkdownLinkText(label);
};

/**
 * Kiểm tra xem chuỗi có phải biểu thức toán học hợp lệ không
 * @param {String} msg - Chuỗi cần kiểm tra
 * @returns {Boolean} - true nếu là biểu thức toán học
 */
const isMathExpression = (msg) => {
  // Hỗ trợ số đặc biệt: m, k, w, 万, y, 个亿 và dấu phẩy/phân cách thập phân
  const mathRegex = /^[0-9+\-*/(),.\s万个亿mkwy]+$/;
  return mathRegex.test(msg);
};

/**
 * Kiểm tra xem chuỗi có phải là một số đơn giản không
 * Bao gồm cả các số với ký hiệu đặc biệt như 12w, 545w, 1m, 2k, 3万, 1个亿, 1y
 * @param {String} msg - Chuỗi cần kiểm tra
 * @returns {Boolean} - true nếu là số đơn giản (không cần tính toán)
 */
const isSingleNumber = (msg) => {
  const trimmedMsg = msg.trim();
  
  // Kiểm tra số thông thường (123, 123.45, -123.45)
  const regularNumberRegex = /^-?\d+(\.\d+)?$/;
  if (regularNumberRegex.test(trimmedMsg)) {
    return true;
  }
  
  // Kiểm tra số với ký hiệu đặc biệt đơn giản (không có phép toán)
  // Các pattern: 12w, 545w, 1m, 2k, 3万, 1个亿, 1y, 12w5, 1m2, 3万4, etc.
  const specialNumberRegex = /^-?\d*\.?\d*[mkwy万个亿]$/;
  if (specialNumberRegex.test(trimmedMsg)) {
    return true;
  }
  
  // Kiểm tra số với 个亿 đơn giản
  const yiNumberRegex = /^-?\d*\.?\d*个亿$/;
  if (yiNumberRegex.test(trimmedMsg)) {
    return true;
  }
  
  // Kiểm tra số ghép đơn giản (12w5, 1m2, 3万4, 1个亿2, 1y3)
  const compoundNumberRegex = /^-?\d+[mkwy万个亿]\d+$/;
  if (compoundNumberRegex.test(trimmedMsg)) {
    return true;
  }
  
  // Kiểm tra số ghép với 个亿 (1个亿2, 2个亿5)
  const yiCompoundRegex = /^-?\d+个亿\d+$/;
  if (yiCompoundRegex.test(trimmedMsg)) {
    return true;
  }
  
  return false;
};

/**
 * Kiểm tra xem chuỗi có thể parse thành số không (bao gồm các định dạng đặc biệt)
 * @param {String} msg - Chuỗi cần kiểm tra
 * @returns {Boolean} - true nếu có thể parse thành số
 */
const isValidNumber = (msg) => {
  // Kiểm tra xem có chứa các ký tự số đặc biệt không
  const specialNumberRegex = /^[0-9+\-*/().\s万个亿mkwy,]+$/;
  if (!specialNumberRegex.test(msg)) {
    return false;
  }
  
  const parsed = parseSpecialNumber(msg);
  return !isNaN(parsed) && isFinite(parsed);
};

/**
 * Chuẩn hóa định dạng số với các dấu phân cách khác nhau
 * Hỗ trợ các định dạng số của các nước khác nhau:
 * - US: 1,234,567.89 (dấu phẩy phân cách hàng nghìn, dấu chấm thập phân)
 * - EU: 1.234.567,89 (dấu chấm phân cách hàng nghìn, dấu phẩy thập phân)
 * - Mixed: 2,765,566+3.454.635 (hỗn hợp trong cùng một biểu thức)
 * @param {String} str - Chuỗi số cần chuẩn hóa
 * @returns {String} - Chuỗi số đã được chuẩn hóa
 */
const normalizeNumberFormat = (str) => {
  // Tìm tất cả dấu phân cách (. và ,)
  const commaCount = (str.match(/,/g) || []).length;
  const dotCount = (str.match(/\./g) || []).length;
  
  // Nếu không có dấu phân cách nào, return nguyên
  if (commaCount === 0 && dotCount === 0) {
    return str;
  }
  
  // Logic xử lý dựa trên số lượng dấu phân cách
  
  // Trường hợp 1: Chỉ có dấu phẩy
  if (commaCount > 0 && dotCount === 0) {
    // Nếu có nhiều dấu phẩy, chắc chắn là phân cách hàng nghìn (US format)
    if (commaCount > 1) {
      return str.replace(/,/g, '');
    }
    
    // Nếu chỉ có 1 dấu phẩy, kiểm tra vị trí và context
    const commaPos = str.lastIndexOf(',');
    const afterComma = str.substring(commaPos + 1);
    const beforeComma = str.substring(0, commaPos);
    
    // Nếu sau dấu phẩy có đúng 3 chữ số, rất có khả năng là phân cách hàng nghìn
    if (afterComma.length === 3 && /^\d+$/.test(afterComma)) {
      return str.replace(/,/g, '');
    }
    
    // Nếu sau dấu phẩy có 1-2 chữ số, thường là thập phân (EU format)
    if (afterComma.length <= 2 && /^\d+$/.test(afterComma) && beforeComma.length >= 1) {
      // Chuyển thành dấu chấm cho thập phân
      return str.replace(',', '.');
    }
    
    // Các trường hợp khác, loại bỏ dấu phẩy
    return str.replace(/,/g, '');
  }
  
  // Trường hợp 2: Chỉ có dấu chấm
  if (dotCount > 0 && commaCount === 0) {
    // Nếu có nhiều dấu chấm, chắc chắn là phân cách hàng nghìn (EU format)
    if (dotCount > 1) {
      return str.replace(/\./g, '');
    }
    
    // Nếu chỉ có 1 dấu chấm, kiểm tra vị trí và context
    const dotPos = str.lastIndexOf('.');
    const afterDot = str.substring(dotPos + 1);
    const beforeDot = str.substring(0, dotPos);
    
    // Nếu sau dấu chấm có <= 3 chữ số và toàn bộ là số, có thể là thập phân
    if (afterDot.length <= 3 && /^\d+$/.test(afterDot)) {
      // Nếu số trước dấu chấm >= 4 chữ số VÀ sau dấu chấm có đúng 3 chữ số, có thể là phân cách hàng nghìn
      if (beforeDot.length >= 4 && afterDot.length === 3) {
        return str.replace(/\./g, '');
      }
      // Ngược lại, giữ nguyên như thập phân (US format)
      return str;
    }
    // Các trường hợp khác, loại bỏ dấu chấm
    return str.replace(/\./g, '');
  }
  
  // Trường hợp 3: Có cả dấu chấm và phẩy (Mixed format)
  if (commaCount > 0 && dotCount > 0) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    
    // Dấu nào xuất hiện sau cùng là dấu thập phân
    if (lastComma > lastDot) {
      // Dấu phẩy là thập phân (EU format), dấu chấm là phân cách hàng nghìn
      return str.replace(/\./g, '').replace(',', '.');
    } else {
      // Dấu chấm là thập phân (US format), dấu phẩy là phân cách hàng nghìn
      return str.replace(/,/g, '');
    }
  }
  
  return str;
};

const UNICODE_MONEY_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * Token số tiền đọc từ biên lai / model, không dùng cho biểu thức người dùng gõ.
 * "20 000" / "20.000" (nghìn kiểu VN, VPBank) → "20000".
 * "20.50" giữ thập phân. "0.001" không bị nuốt thành nghìn.
 * @param {String} input
 * @returns {String}
 */
const normalizeExtractedMoneyToken = (input) => {
  if (input == null) return '';
  let s = String(input).trim().replace(UNICODE_MONEY_SPACES, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*(?:vnd|vnđ|đồng|dong|đ|usd|usdt)\.?$/i, '').trim();

  const spaced = s.match(/^(\d{1,3}(?: \d{3})+)([.,]\d{1,2})?$/);
  if (spaced) {
    const intPart = spaced[1].replace(/ /g, '');
    if (!spaced[2]) return intPart;
    return intPart + spaced[2].replace(',', '.');
  }

  const compact = s.replace(/ /g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(compact)) {
    const head = compact.split('.')[0];
    if (head !== '0') {
      if (compact.includes(',')) {
        return compact.replace(/\./g, '').replace(',', '.');
      }
      return compact.replace(/\./g, '');
    }
  }
  return compact;
};

/**
 * Đọc số tiền từ câu trả lời model hoặc dòng biên lai.
 * Ưu tiên nhóm nghìn (khoảng trắng / chấm / phẩy) trước số trần,
 * để "20 000" không bị cắt thành 20 và không lấy số tài khoản dài hơn.
 * @param {String} content
 * @returns {Number|null}
 */
const parseExtractedMoneyText = (content) => {
  if (content == null) return null;
  const trimmed = String(content).trim();
  if (!trimmed) return null;
  if (/^(null|không tìm thấy|khong tim thay|none|n\/a)$/i.test(trimmed)) return null;

  let text = trimmed;
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const obj = JSON.parse(jsonMatch[0]);
      if (obj && obj.amount != null && String(obj.amount).trim() !== '') {
        text = String(obj.amount);
      }
    } catch (_) {
      /* giữ nguyên text */
    }
  }

  const normalizedSpaces = text.replace(UNICODE_MONEY_SPACES, ' ');
  const tiers = [
    /\d{1,3}(?: +\d{3})+(?:[.,]\d{1,2})?/,
    /\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?/,
    /\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?/,
    /\d+(?:[.,]\d+)?/
  ];
  for (const re of tiers) {
    const match = normalizedSpaces.match(re);
    if (!match) continue;
    const amount = parseSpecialNumber(normalizeExtractedMoneyToken(match[0]));
    if (!Number.isNaN(amount)) return amount;
  }
  return null;
};

/**
 * Parse số với các định dạng đặc biệt
 * @param {String} input - Chuỗi số cần parse
 * @returns {Number} - Số đã được chuyển đổi
 * 
 * Examples:
 * 1m = 1,000,000
 * 1m2 = 1,200,000  
 * 1m24 = 1,240,000
 * 1m269 = 1,269,000
 * 5m6 = 5,600,000 (NEW: 5×1,000,000 + 6×100,000)
 * 5m63 = 5,630,000 (NEW: 5×1,000,000 + 63×10,000)
 * 5m634 = 5,634,000 (NEW: 5×1,000,000 + 634×1,000)
 * 1k = 1,000
 * 1k2 = 1,200
 * 1k24 = 1,240
 * 7k8 = 7,800 (NEW: 7×1,000 + 8×100)
 * 7k83 = 7,830 (NEW: 7×1,000 + 83×10)
 * 7k834 = 7,834 (NEW: 7×1,000 + 834×1)
 * 2m5k = 2,005,000
 * 1w = 10,000
 * 3w4 = 34,000 (NEW: 3×10,000 + 4×1,000)
 * 3w32 = 33,200 (NEW: 3×10,000 + 32×100)
 * 3w324 = 33,240 (NEW: 3×10,000 + 324×10)
 * 1000w = 10,000,000
 * 1万 = 10,000
 * 3万4 = 34,000 (NEW: 3×10,000 + 4×1,000)
 * 3万32 = 33,200 (NEW: 3×10,000 + 32×100)
 * 3万324 = 33,240 (NEW: 3×10,000 + 324×10)
 * 1个亿 = 100,000,000
 * 1亿 = 100,000,000 (亿 = y)
 * 3个亿4 = 340,000,000 (NEW: 3×100,000,000 + 4×10,000,000)
 * 3个亿45 = 345,000,000 (NEW: 3×100,000,000 + 45×1,000,000)
 * 2亿35 = 235,000,000 (ghép, giống 2个亿35)
 * 1y = 100,000,000
 * 3y4 = 340,000,000 (NEW: 3×100,000,000 + 4×10,000,000)
 * 3y45 = 345,000,000 (NEW: 3×100,000,000 + 45×1,000,000)
 * 1,000,000 = 1,000,000
 * 1.000.000 = 1,000,000 (European format)
 * 1.000.000,2 = 1,000,000.2 (European decimal)
 * 1,000,000.3 = 1,000,000.3 (US decimal)
 */
const UNIT_VALUES = { k: 1e3, w: 1e4, 万: 1e4, m: 1e6, y: 1e8, 亿: 1e8, 个亿: 1e8 };
// 1.5m, 26.5k, 1,5m: dấu trước 1-2 chữ số (hoặc dấu chấm) rồi tới đơn vị là thập phân. 1,500k vẫn là nghìn.
const DECIMAL_UNIT_REGEX = /(?<![\d.,])(\d*)(?:\.(\d+)|,(\d{1,2}))(个亿|亿|y|万|w|m|k)/g;

const parseSpecialNumber = (input) => {
  if (!input) return NaN;
  
  let str = input.toString().trim().toLowerCase();
  
  // Cộng riêng số thập phân kèm đơn vị trước, vì normalizeNumberFormat sẽ xóa dấu của "1.5m" thành "15m"
  let result = 0;
  str = str.replace(DECIMAL_UNIT_REGEX, (match, whole, dotPart, commaPart, unit) => {
    const value = parseFloat(`${whole || 0}.${dotPart || commaPart}`) * UNIT_VALUES[unit];
    result += Number(value.toFixed(6));
    return '';
  });
  if (result && !/\d/.test(str)) return result;
  
  // Xử lý định dạng số với dấu phân cách phức tạp
  str = normalizeNumberFormat(str);
  
  // Nếu là số bình thường, return luôn
  if (/^-?\d+(\.\d+)?$/.test(str)) {
    return result + parseFloat(str);
  }
  
  let processed = str;
  
  // Xử lý 个亿 với logic đặc biệt (3个亿4 = 3,400,000,000)
  const yiMatches = processed.match(/(\d+)个亿(\d+)/g);
  if (yiMatches) {
    yiMatches.forEach(match => {
      const parts = match.match(/(\d+)个亿(\d+)/);
      if (parts) {
        const beforeYi = parseFloat(parts[1]); // 3
        const afterYi = parts[2]; // 4, 40, 400...
        let value = beforeYi * 100000000; // 3 * 100,000,000 = 300,000,000
        
        if (afterYi) {
          const digits = afterYi.length;
          const multiplier = Math.pow(10, Math.max(0, 8 - digits)); // 8-1=7, 8-2=6, 8-3=5
          value += parseFloat(afterYi) * multiplier; // 4*10000000, 40*1000000, 400*100000
        }
        
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý 个亿 đơn lẻ
  const yiSingleMatches = processed.match(/(\d*\.?\d*)个亿/g);
  if (yiSingleMatches) {
    yiSingleMatches.forEach(match => {
      const num = parseFloat(match.replace('个亿', '')) || 1;
      result += num * 100000000;
      processed = processed.replace(match, '');
    });
  }
  
  // Xử lý 亿 ghép không có chữ 个 (3亿4 giống 3个亿4)
  const yiShortGhepMatches = processed.match(/(\d+)亿(\d+)/g);
  if (yiShortGhepMatches) {
    yiShortGhepMatches.forEach(match => {
      const parts = match.match(/(\d+)亿(\d+)/);
      if (parts) {
        const beforeYi = parseFloat(parts[1]);
        const afterYi = parts[2];
        let value = beforeYi * 100000000;
        if (afterYi) {
          const digits = afterYi.length;
          const multiplier = Math.pow(10, Math.max(0, 8 - digits));
          value += parseFloat(afterYi) * multiplier;
        }
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý 亿 đơn lẻ: y=亿, ví dụ 1亿 = 100,000,000 (không trùng 1个亿 đã xử lý trên)
  const yiShortSingleMatches = processed.match(/(\d*\.?\d*)亿/g);
  if (yiShortSingleMatches) {
    yiShortSingleMatches.forEach(match => {
      const num = parseFloat(match.replace('亿', '')) || 1;
      result += num * 100000000;
      processed = processed.replace(match, '');
    });
  }
  
  // Xử lý y với logic đặc biệt (3y4 = 3,400,000,000); y = 亿
  const yGhepMatches = processed.match(/(\d+)y(\d+)/g);
  if (yGhepMatches) {
    yGhepMatches.forEach(match => {
      const parts = match.match(/(\d+)y(\d+)/);
      if (parts) {
        const beforeY = parseFloat(parts[1]); // 3
        const afterY = parts[2]; // 4, 40, 400...
        let value = beforeY * 100000000; // 3 * 100,000,000 = 300,000,000
        
        if (afterY) {
          const digits = afterY.length;
          const multiplier = Math.pow(10, Math.max(0, 8 - digits)); // 8-1=7, 8-2=6, 8-3=5
          value += parseFloat(afterY) * multiplier; // 4*10000000, 40*1000000, 400*100000
        }
        
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý y đơn lẻ (亿 = 100,000,000)
  const yMatches = processed.match(/(\d*\.?\d*)y/g);
  if (yMatches) {
    yMatches.forEach(match => {
      const num = parseFloat(match.replace('y', '')) || 1;
      result += num * 100000000;
      processed = processed.replace(match, '');
    });
  }
  
  // Xử lý 万 với logic đặc biệt (3万4 = 34,000)
  const wanGhepMatches = processed.match(/(\d+)万(\d+)/g);
  if (wanGhepMatches) {
    wanGhepMatches.forEach(match => {
      const parts = match.match(/(\d+)万(\d+)/);
      if (parts) {
        const beforeWan = parseFloat(parts[1]); // 3
        const afterWan = parts[2]; // 4, 32, 324...
        let value = beforeWan * 10000; // 3 * 10,000 = 30,000
        
        if (afterWan) {
          const digits = afterWan.length;
          const multiplier = Math.pow(10, Math.max(0, 4 - digits)); // 4-1=3, 4-2=2, 4-3=1
          value += parseFloat(afterWan) * multiplier; // 4*1000, 32*100, 324*10
        }
        
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý 万 đơn lẻ (10,000)
  const wanMatches = processed.match(/(\d*\.?\d*)万/g);
  if (wanMatches) {
    wanMatches.forEach(match => {
      const num = parseFloat(match.replace('万', '')) || 1;
      result += num * 10000;
      processed = processed.replace(match, '');
    });
  }
  
  // Xử lý w với logic đặc biệt (3w4 = 34,000)
  const wGhepMatches = processed.match(/(\d+)w(\d+)/g);
  if (wGhepMatches) {
    wGhepMatches.forEach(match => {
      const parts = match.match(/(\d+)w(\d+)/);
      if (parts) {
        const beforeW = parseFloat(parts[1]); // 3
        const afterW = parts[2]; // 4, 32, 324...
        let value = beforeW * 10000; // 3 * 10,000 = 30,000
        
        if (afterW) {
          const digits = afterW.length;
          const multiplier = Math.pow(10, Math.max(0, 4 - digits)); // 4-1=3, 4-2=2, 4-3=1
          value += parseFloat(afterW) * multiplier; // 4*1000, 32*100, 324*10
        }
        
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý w đơn lẻ (wan = 10,000)
  const wMatches = processed.match(/(\d*\.?\d*)w/g);
  if (wMatches) {
    wMatches.forEach(match => {
      const num = parseFloat(match.replace('w', '')) || 1;
      result += num * 10000;
      processed = processed.replace(match, '');
    });
  }
  
  // Xử lý m với logic đặc biệt (5m6 = 5,600,000)
  const mGhepMatches = processed.match(/(\d+)m(\d+)/g);
  if (mGhepMatches) {
    mGhepMatches.forEach(match => {
      const parts = match.match(/(\d+)m(\d+)/);
      if (parts) {
        const beforeM = parseFloat(parts[1]); // 5
        const afterM = parts[2]; // 6, 63, 634...
        let value = beforeM * 1000000; // 5 * 1,000,000 = 5,000,000
        
        if (afterM) {
          const digits = afterM.length;
          const multiplier = Math.pow(10, Math.max(0, 6 - digits)); // 6-1=5, 6-2=4, 6-3=3
          value += parseFloat(afterM) * multiplier; // 6*100000, 63*10000, 634*1000
        }
        
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý m đơn lẻ với logic cũ (1m2 = 1,200,000)
  const mMatches = processed.match(/(\d*\.?\d*)m(\d*)/g);
  if (mMatches) {
    mMatches.forEach(match => {
      const parts = match.match(/(\d*\.?\d*)m(\d*)/);
      if (parts) {
        const beforeM = parseFloat(parts[1]) || 1;
        let mValue = beforeM * 1000000;
        
        // Xử lý phần sau m (như 1m2 = 1,200,000)
        const afterM = parts[2];
        if (afterM && /^\d+$/.test(afterM)) {
          const digits = afterM.length;
          const multiplier = Math.pow(10, Math.max(0, 6 - digits));
          mValue += parseFloat(afterM) * multiplier;
        }
        
        result += mValue;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý k với logic đặc biệt (7k8 = 7,800)
  const kGhepMatches = processed.match(/(\d+)k(\d+)/g);
  if (kGhepMatches) {
    kGhepMatches.forEach(match => {
      const parts = match.match(/(\d+)k(\d+)/);
      if (parts) {
        const beforeK = parseFloat(parts[1]); // 7
        const afterK = parts[2]; // 8, 83, 834...
        let value = beforeK * 1000; // 7 * 1,000 = 7,000
        
        if (afterK) {
          const digits = afterK.length;
          const multiplier = Math.pow(10, Math.max(0, 3 - digits)); // 3-1=2, 3-2=1, 3-3=0
          value += parseFloat(afterK) * multiplier; // 8*100, 83*10, 834*1
        }
        
        result += value;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý k đơn lẻ với logic cũ (1k2 = 1,200)
  const kMatches = processed.match(/(\d*\.?\d*)k(\d*)/g);
  if (kMatches) {
    kMatches.forEach(match => {
      const parts = match.match(/(\d*\.?\d*)k(\d*)/);
      if (parts) {
        const beforeK = parseFloat(parts[1]) || 1;
        let kValue = beforeK * 1000;
        
        // Xử lý phần sau k (như 1k2 = 1,200)
        const afterK = parts[2];
        if (afterK && /^\d+$/.test(afterK)) {
          const digits = afterK.length;
          const multiplier = Math.pow(10, Math.max(0, 3 - digits));
          kValue += parseFloat(afterK) * multiplier;
        }
        
        result += kValue;
        processed = processed.replace(match, '');
      }
    });
  }
  
  // Xử lý số còn lại
  const remaining = processed.replace(/[^\d.]/g, '');
  if (remaining && !isNaN(parseFloat(remaining))) {
    result += parseFloat(remaining);
  }
  
  return result;
};

/**
 * Evaluate biểu thức toán học với các định dạng số đặc biệt
 * Hỗ trợ các định dạng số của các nước khác nhau trong cùng một biểu thức
 * @param {String} expr - Biểu thức cần tính
 * @returns {Number} - Kết quả tính toán
 */
const evaluateSpecialExpression = (expr) => {
  if (!expr) return NaN;
  
  let processedExpr = expr.toString().trim();
  
  // Thay thế từng pattern theo thứ tự ưu tiên
  // Ghép số patterns (ưu tiên cao)
  processedExpr = processedExpr.replace(/(\d+)个亿(\d+)/g, (match, p1, p2) => {
    const beforeYi = parseFloat(p1);
    let value = beforeYi * 100000000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 8 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d+)亿(\d+)/g, (match, p1, p2) => {
    const beforeYi = parseFloat(p1);
    let value = beforeYi * 100000000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 8 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d+)y(\d+)/g, (match, p1, p2) => {
    const beforeY = parseFloat(p1);
    let value = beforeY * 100000000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 8 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d+)万(\d+)/g, (match, p1, p2) => {
    const beforeWan = parseFloat(p1);
    let value = beforeWan * 10000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 4 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d+)w(\d+)/g, (match, p1, p2) => {
    const beforeW = parseFloat(p1);
    let value = beforeW * 10000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 4 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d+)m(\d+)/g, (match, p1, p2) => {
    const beforeM = parseFloat(p1);
    let value = beforeM * 1000000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 6 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d+)k(\d+)/g, (match, p1, p2) => {
    const beforeK = parseFloat(p1);
    let value = beforeK * 1000;
    if (p2) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 3 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  // Xử lý các pattern đơn lẻ
  processedExpr = processedExpr.replace(/(\d*\.?\d*)个亿/g, (match, p1) => {
    const num = parseFloat(p1) || 1;
    return (num * 100000000).toString();
  });
  
  processedExpr = processedExpr.replace(/(\d*\.?\d*)亿/g, (match, p1) => {
    const num = parseFloat(p1) || 1;
    return (num * 100000000).toString();
  });
  
  processedExpr = processedExpr.replace(/(\d*\.?\d*)y/g, (match, p1) => {
    const num = parseFloat(p1) || 1;
    return (num * 100000000).toString();
  });
  
  processedExpr = processedExpr.replace(/(\d*\.?\d*)万/g, (match, p1) => {
    const num = parseFloat(p1) || 1;
    return (num * 10000).toString();
  });
  
  processedExpr = processedExpr.replace(/(\d*\.?\d*)w/g, (match, p1) => {
    const num = parseFloat(p1) || 1;
    return (num * 10000).toString();
  });
  
  processedExpr = processedExpr.replace(/(\d*\.?\d*)m(\d*)/g, (match, p1, p2) => {
    const beforeM = parseFloat(p1) || 1;
    let value = beforeM * 1000000;
    if (p2 && /^\d+$/.test(p2)) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 6 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  processedExpr = processedExpr.replace(/(\d*\.?\d*)k(\d*)/g, (match, p1, p2) => {
    const beforeK = parseFloat(p1) || 1;
    let value = beforeK * 1000;
    if (p2 && /^\d+$/.test(p2)) {
      const digits = p2.length;
      const multiplier = Math.pow(10, Math.max(0, 3 - digits));
      value += parseFloat(p2) * multiplier;
    }
    return value.toString();
  });
  
  // Chuẩn hóa định dạng số trước khi eval
  // Tách và xử lý từng số trong biểu thức với regex cải tiến
  // Tìm tất cả các số có dấu phân cách (có thể là hàng nghìn hoặc thập phân)
  // Xử lý các số phức tạp trước (có nhiều dấu phân cách)
  processedExpr = processedExpr.replace(/(\d+[.,]\d+(?:[.,]\d+)*)/g, (match) => {
    return normalizeNumberFormat(match);
  });
  
  // Xử lý các số đơn lẻ có dấu phân cách (trường hợp đặc biệt)
  // Ví dụ: 1,234 hoặc 1.234 (có thể là 1234 hoặc 1.234)
  processedExpr = processedExpr.replace(/(\d+[.,]\d+)/g, (match) => {
    // Nếu chưa được xử lý bởi normalizeNumberFormat, xử lý lại
    if (match.includes(',') || match.includes('.')) {
      return normalizeNumberFormat(match);
    }
    return match;
  });
  
  // Xử lý các số đơn giản có dấu phân cách (chỉ có 1 dấu)
  processedExpr = processedExpr.replace(/(\d+[.,]\d+)/g, (match) => {
    return normalizeNumberFormat(match);
  });
  
  try {
    return eval(processedExpr);
  } catch (error) {
    return NaN;
  }
};

/**
 * Kiểm tra xem chuỗi có phải là địa chỉ TRC20 hợp lệ không
 * @param {String} str - Chuỗi cần kiểm tra
 * @returns {Boolean} - true nếu là địa chỉ TRC20 hợp lệ
 */
const isTrc20Address = (str) => {
  const re = /^T[A-Za-z0-9]{33}$/;
  return re.test(str);
};

/**
 * Format date in US style (YYYY/MM/DD) — fallback text khi client chưa hỗ trợ date entity
 * @param {Date} date - Date to format
 * @returns {String} - Formatted date string
 */
const formatDateUS = (date) => {
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  const year = date.getFullYear();
  return `${year}/${month}/${day}`;
};

/**
 * Định dạng thời gian theo định dạng 24h (HH:mm:ss) theo múi giờ Campuchia (Asia/Phnom_Penh)
 * @param {Date} date - Đối tượng ngày cần định dạng
 * @returns {String} - Chuỗi thời gian đã định dạng (ví dụ: 14:05:00)
 */
const formatTimeString = (date) => {
  // Luôn HH:mm:ss 24h (không AM/PM), timezone sổ cái
  return date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Phnom_Penh',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
};

/** Giờ:phút 24h cho dòng giao dịch trong báo cáo (không có giây). */
const formatTimeShort = (date) =>
  date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Phnom_Penh',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit'
  });

const escapeHtml = (text) =>
  String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Telegram Date Formatting (HTML).
 * format: r | w?[dD]?[tT]? — hoặc '' để hiện đúng fallback (ép 24h, tránh locale AM/PM).
 * @param {Date|string|number} date
 * @param {string} [format]
 * @param {string} [fallbackText]
 * @returns {string}
 */
const formatTelegramDateTimeHtml = (date, format = '', fallbackText = '') => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return escapeHtml(fallbackText || '');
  }
  const unix = Math.floor(d.getTime() / 1000);
  const fallback =
    fallbackText ||
    (format === 'd' || format === 'D' || format === 'w' || /^w?[dD]$/.test(format)
      ? formatDateUS(d)
      : formatTimeString(d));
  const formatAttr = format ? ` format="${escapeHtml(format)}"` : '';
  return `<tg-time unix="${unix}"${formatAttr}>${escapeHtml(fallback)}</tg-time>`;
};

/**
 * Đổi fragment Markdown legacy trong dòng details sang HTML an toàn.
 * Hỗ trợ *bold*, \`code\`, [text](url), và \\* → *
 */
const markdownFragmentToHtml = (fragment) => {
  if (!fragment) return '';
  let s = String(fragment);
  // Bỏ escape Markdown cũ của dấu *
  s = s.replace(/\\\*/g, '\u0001');
  // Links [text](url)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
    return `\u0002${encodeURIComponent(label)}\u0003${encodeURIComponent(url)}\u0004`;
  });
  // Inline code
  s = s.replace(/`([^`]+)`/g, (_, code) => `\u0005${encodeURIComponent(code)}\u0006`);
  // Bold *text*
  s = s.replace(/\*([^*]+)\*/g, (_, bold) => `\u0007${encodeURIComponent(bold)}\u0008`);
  s = escapeHtml(s);
  s = s.replace(/\u0001/g, '*');
  s = s.replace(/\u0002([^\u0003]+)\u0003([^\u0004]+)\u0004/g, (_, label, url) => {
    return `<a href="${decodeURIComponent(url)}">${escapeHtml(decodeURIComponent(label))}</a>`;
  });
  s = s.replace(/\u0005([^\u0006]+)\u0006/g, (_, code) => `<code>${escapeHtml(decodeURIComponent(code))}</code>`);
  s = s.replace(/\u0007([^\u0008]+)\u0008/g, (_, bold) => `<b>${escapeHtml(decodeURIComponent(bold))}</b>`);
  return s;
};

/**
 * Render dòng giao dịch: giờ dùng Date Formatting, phần còn lại từ details Markdown → HTML.
 * @param {{ details?: string, timestamp?: Date|string|number, messageId?: string, chatLink?: string }} entry
 * @param {string} markerHtml
 * @param {string} idLabel - text id trong link (vd "3" hoặc "!2")
 * @param {boolean} [idPrefixed=false] - true → (id[3](link)), false → ([!2](link))
 */
const formatReportEntryLineHtml = (entry, markerHtml, idLabel, idPrefixed = false) => {
  const details = entry?.details || '';
  const ts = entry?.timestamp ? new Date(entry.timestamp) : null;
  const timeMatch = details.match(/^`([^`]+)`(\s*)/);
  let rest = details;
  let timeHtml = '';

  if (ts && !Number.isNaN(ts.getTime())) {
    // Không dùng format=T (client có thể hiện AM/PM); hiện fallback 24h cố định
    timeHtml = formatTelegramDateTimeHtml(ts, '', formatTimeShort(ts));
    rest = timeMatch ? details.slice(timeMatch[0].length) : details.replace(/^\S+\s*/, '');
  } else if (timeMatch) {
    timeHtml = `<code>${escapeHtml(timeMatch[1])}</code>`;
    rest = details.slice(timeMatch[0].length);
  }

  const restHtml = markdownFragmentToHtml(rest);
  let line = `${timeHtml}${timeMatch && timeMatch[2] ? timeMatch[2] : ' '}${markerHtml || ''}${restHtml}`;

  if (entry?.messageId && entry?.chatLink) {
    const safeHref = escapeHtml(entry.chatLink);
    const safeId = escapeHtml(String(idLabel));
    if (idPrefixed) {
      line += ` (id<a href="${safeHref}">${safeId}</a>)`;
    } else {
      line += ` (<a href="${safeHref}">${safeId}</a>)`;
    }
  }
  return line;
};

/**
 * Lấy định dạng số của người dùng theo nhóm
 */
const getUserNumberFormat = async (userId, chatId) => {
  try {
    const User = require('../models/User');
    const user = await User.findOne({ userId: userId.toString() });
    
    if (!user) return 'formatted';
    
    // Tìm cài đặt cho nhóm cụ thể
    const groupSetting = user.groupPermissions.find(gp => gp.chatId === chatId.toString());
    
    return groupSetting ? groupSetting.numberFormat : 'formatted';
  } catch (error) {
    console.error('Error getting user number format:', error);
    return 'formatted';
  }
};

/**
 * Lấy định dạng số chung của nhóm
 */
const getGroupNumberFormat = async (chatId) => {
  try {
    const Group = require('../models/Group');
    const group = await Group.findOne({ chatId: chatId.toString() });
    
    return group ? group.numberFormat : 'formatted';
  } catch (error) {
    console.error('Error getting group number format:', error);
    return 'formatted';
  }
};

/**
 * Marker HTML cho dòng giao dịch mới nhất trong báo cáo.
 */
const newestEntryMarker = (isNewest) => (isNewest ? '<b>🆕</b> ' : '');

/**
 * Chèn marker ngay sau `` `HH:MM:SS` `` (trước số tiền / phần còn lại của details).
 * Giữ cho tương thích nội bộ / test cũ (Markdown).
 */
const insertNewestMarkerAfterTime = (details, marker) => {
  if (!marker || !details) return details || '';
  return details.replace(/^(`[^`]+`)(\s*)/, '$1$2' + marker);
};

/**
 * Báo cáo + / - / % (HTML + Telegram Date Formatting).
 * Ngày/giờ hiện theo timezone local của từng người xem; bấm được để copy / calendar / reminder.
 * @param {Object} jsonData - Dữ liệu cần format
 * @param {String} numberFormat - Định dạng số ('default' hoặc 'formatted')
 * @returns {String} - Chuỗi HTML đã định dạng
 */

function perDepositFeeActive(jsonData) {
  return !!(jsonData && jsonData.perDepositFeeAmount > 0 && jsonData.perDepositFeeCurrency);
}

function depositBillCount(jsonData) {
  if (perDepositFeeActive(jsonData) && jsonData.perDepositFeeCount != null) {
    return Number(jsonData.perDepositFeeCount) || 0;
  }
  if (jsonData.depositData && jsonData.depositData.entries && jsonData.depositData.entries.length > 0) {
    return jsonData.depositData.totalCount || jsonData.depositData.entries.length;
  }
  return 0;
}

function formatFeeNumber(num, numberFormat) {
  const text = formatSmart(num, numberFormat);
  if (!String(text).includes('.')) return text;
  return String(text).replace(/0+$/, '').replace(/\.$/, '');
}

function depositFeeSuffix(jsonData, numberFormat) {
  if (!perDepositFeeActive(jsonData)) return '';
  const count = depositBillCount(jsonData);
  const amount = Number(jsonData.perDepositFeeAmount) || 0;
  const product = amount * count;
  const amountText = escapeHtml(formatFeeNumber(amount, numberFormat));
  const productText = escapeHtml(formatFeeNumber(product, numberFormat));
  if (jsonData.perDepositFeeBlocked) {
    return `: ${amountText}*${count} = ${productText} VND（请先设置 /d2）`;
  }
  if (jsonData.perDepositFeeCurrency === 'VND') {
    const usdtText = escapeHtml(formatFeeNumber(Number(jsonData.perDepositFeeTotalUsdt) || 0, numberFormat));
    return `: ${amountText}*${count} = ${productText} VND = ${usdtText}u`;
  }
  return `: ${amountText}*${count} = ${productText}u`;
}

function depositHeaderEnd(jsonData, numberFormat) {
  const fee = depositFeeSuffix(jsonData, numberFormat);
  return fee || ':';
}

function feeDeductionUsdt(jsonData) {
  if (!perDepositFeeActive(jsonData) || jsonData.perDepositFeeBlocked) return 0;
  return Number(jsonData.perDepositFeeTotalUsdt) || 0;
}

const formatTelegramMessage = (jsonData, numberFormat = 'formatted') => {
  let output = '';

  const currentDate = new Date();
  const dateHtml = formatTelegramDateTimeHtml(currentDate, 'd', formatDateUS(currentDate));

  if (jsonData.depositData && jsonData.depositData.entries && jsonData.depositData.entries.length > 0) {
    const depositCount = depositBillCount(jsonData);
    output += `${dateHtml} <b>已入账</b> (${depositCount}笔)${depositHeaderEnd(jsonData, numberFormat)}\n`;

    jsonData.depositData.entries.forEach((entry, index) => {
      if (!(entry.messageId && entry.chatLink)) return;
      const id = entry.id || (entry.index + 1);
      output += `${formatReportEntryLineHtml(entry, newestEntryMarker(index === 0), id, true)}\n`;
    });
    output += '\n';
  } else {
    output += `${dateHtml} <b>已入账</b>(${depositBillCount(jsonData)}笔)${depositHeaderEnd(jsonData, numberFormat)}\n\n`;
  }

  if (jsonData.paymentData && jsonData.paymentData.entries && jsonData.paymentData.entries.length > 0) {
    const paymentCount = jsonData.paymentData.totalCount || jsonData.paymentData.entries.length;
    output += `<b>已下发</b> (${paymentCount}笔):\n`;

    jsonData.paymentData.entries.forEach((entry, index) => {
      if (!(entry.messageId && entry.chatLink)) return;
      const id = `!${entry.id || (entry.index + 1)}`;
      output += `${formatReportEntryLineHtml(entry, newestEntryMarker(index === 0), id, false)}\n`;
    });
    output += '\n';
  } else {
    output += '<b>已下发</b>(0笔):\n\n';
  }

  const totalVnd = coerceReportNumber(jsonData.totalAmount);
  const totalUsdt = coerceReportNumber(jsonData.totalUSDT);
  const currencyUnit = escapeHtml(jsonData.currencyUnit || 'USDT');
  output += `总入款💰: ${escapeHtml(formatSmart(totalVnd, numberFormat))}|  ${escapeHtml(formatSmart(totalUsdt, numberFormat))}  ${currencyUnit}\n`;
  const rateInfo = `费率： ${escapeHtml(String(jsonData.rate))}\n汇率： ${escapeHtml(String(jsonData.exchangeRate))}\n`;

  let rateInfoWithExample = rateInfo;
  if (jsonData.example) {
    rateInfoWithExample += `\n例如: 100000 = ${escapeHtml(formatSmart(coerceReportNumber(jsonData.example), numberFormat))} ${escapeHtml(jsonData.currencyUnit || 'USDT')}`;
  }

  output += `${rateInfoWithExample}\n`;

  const simpleShouldPay = coerceReportNumber(jsonData.totalUSDT) - feeDeductionUsdt(jsonData);
  const simplePaid = coerceReportNumber(jsonData.paidUSDT);
  const simpleUnpaid = perDepositFeeActive(jsonData) && !jsonData.perDepositFeeBlocked
    ? simpleShouldPay - simplePaid
    : coerceReportNumber(jsonData.remainingUSDT);

  output += `应下发 : ${escapeHtml(formatSmart(simpleShouldPay, numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;
  output += `已下发 : ${escapeHtml(formatSmart(simplePaid, numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;
  output += `未下发 : ${escapeHtml(formatSmart(simpleUnpaid, numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}`;

  if (jsonData.cards && jsonData.cards.length > 0) {
    output += `\n卡额度 💳:\n${jsonData.cards.map((c) => escapeHtml(String(c))).join('\n')}`;
  }

  return output;
};

/**
 * Format tin nhắn Telegram với thông tin đầy đủ bao gồm 出款费率 và 出款汇率 (HTML + Date Formatting)
 */
const formatWithdrawRateMessage = (jsonData, numberFormat = 'formatted') => {
  let output = '';

  const currentDate = new Date();
  const dateHtml = formatTelegramDateTimeHtml(currentDate, 'd', formatDateUS(currentDate));

  if (jsonData.depositData && jsonData.depositData.entries && jsonData.depositData.entries.length > 0) {
    const depositCount = depositBillCount(jsonData);
    output += `${dateHtml} <b>已入账</b> (${depositCount}笔)${depositHeaderEnd(jsonData, numberFormat)}\n`;

    jsonData.depositData.entries.forEach((entry, index) => {
      if (!(entry.messageId && entry.chatLink)) return;
      const id = entry.id || (entry.index + 1);
      output += `${formatReportEntryLineHtml(entry, newestEntryMarker(index === 0), id, true)}\n`;
    });
    output += '\n';
  } else {
    output += `${dateHtml} <b>已入账</b>(${depositBillCount(jsonData)}笔)${depositHeaderEnd(jsonData, numberFormat)}\n\n`;
  }

  if (jsonData.paymentData && jsonData.paymentData.entries && jsonData.paymentData.entries.length > 0) {
    const paymentCount = jsonData.paymentData.totalCount || jsonData.paymentData.entries.length;
    output += `<b>已下发</b> (${paymentCount}笔):\n`;

    jsonData.paymentData.entries.forEach((entry, index) => {
      if (!(entry.messageId && entry.chatLink)) return;
      const id = `!${entry.id || (entry.index + 1)}`;
      output += `${formatReportEntryLineHtml(entry, newestEntryMarker(index === 0), id, false)}\n`;
    });
    output += '\n';
  } else {
    output += '<b>已下发</b>(0笔):\n\n';
  }

  const hasDepositTotals =
    coerceReportNumber(jsonData.totalDepositVND) !== 0 ||
    coerceReportNumber(jsonData.totalDepositUSDT) !== 0;

  if (hasDepositTotals) {
    output += `总入款: ${escapeHtml(formatSmart(coerceReportNumber(jsonData.totalDepositVND), numberFormat))}|  ${escapeHtml(formatSmart(coerceReportNumber(jsonData.totalDepositUSDT), numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;
  }
  output += `总出款: ${escapeHtml(formatSmart(coerceReportNumber(jsonData.totalWithdrawVND), numberFormat))}|  ${escapeHtml(formatSmart(coerceReportNumber(jsonData.totalWithdrawUSDT), numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;

  if (hasDepositTotals) {
    output += `入款费率：${escapeHtml(String(jsonData.rate))} | 入款汇率：${escapeHtml(String(jsonData.exchangeRate))}\n`;
  }
  output += `出款费率：${escapeHtml(String(jsonData.withdrawRate))} | 出款汇率：${escapeHtml(String(jsonData.withdrawExchangeRate))}\n`;

  if (jsonData.withdrawExample) {
    output += `例如出款: 100000 = ${escapeHtml(formatSmart(coerceReportNumber(jsonData.withdrawExample), numberFormat))} ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;
  }

  const totalDepositUSDT = coerceReportNumber(jsonData.totalDepositUSDT);
  const totalWithdrawUSDT = coerceReportNumber(jsonData.totalWithdrawUSDT);
  const paidUSDT = coerceReportNumber(jsonData.paidUSDT);
  const shouldPayUSDT = totalDepositUSDT - totalWithdrawUSDT - feeDeductionUsdt(jsonData);
  const unpaidUSDT = shouldPayUSDT - paidUSDT;

  output += `\n应下发 : ${escapeHtml(formatSmart(shouldPayUSDT, numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;
  output += `已下发 : ${escapeHtml(formatSmart(paidUSDT, numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}\n`;
  output += `未下发 : ${escapeHtml(formatSmart(unpaidUSDT, numberFormat))}  ${escapeHtml(jsonData.currencyUnit || 'USDT')}`;

  if (jsonData.cards && jsonData.cards.length > 0) {
    output += `\n卡额度 💳:\n${jsonData.cards.map((c) => escapeHtml(String(c))).join('\n')}`;
  }

  return output;
};

/**
 * Parse token sau `+` cho mode amount*费率/汇率.
 * - Không có `*`/`/` → rateMode=false, chỉ amount (đường cũ).
 * - Có `*` và/hoặc `/` → rateMode=true.
 * - Sau `*`: chữ `x` / thiếu → lấy 费率 `/d`; số literal (vd 12 hoặc 12%) = 费率 %, hệ số = 1-rate/100.
 * - Sau `/`: chữ `y` / thiếu → lấy 汇率 `/d`; số = 汇率.
 * Không dùng evaluateSpecialExpression (tránh y=亿).
 *
 * @returns {{ ok: boolean, rateMode?: boolean, amount?: number, xLiteral?: number|null, yLiteral?: number|null, xIsPlaceholder?: boolean, yIsPlaceholder?: boolean }}
 */
const parsePlusAmountRateExpr = (token) => {
  // Cho phép +14000 *12 /14600 (có khoảng trắng quanh * /)
  const raw = String(token || '').trim().replace(/\s*([*/])\s*/g, '$1');
  if (!raw) return { ok: false };

  const starIdx = raw.indexOf('*');
  const slashIdx = raw.indexOf('/');
  const rateMode = starIdx >= 0 || slashIdx >= 0;

  if (!rateMode) {
    const amount = parseSpecialNumber(raw);
    if (Number.isNaN(amount)) return { ok: false };
    return { ok: true, rateMode: false, amount };
  }

  let amountStr;
  let xStr = null;
  let yStr = null;

  if (starIdx >= 0 && slashIdx > starIdx) {
    amountStr = raw.slice(0, starIdx);
    xStr = raw.slice(starIdx + 1, slashIdx);
    yStr = raw.slice(slashIdx + 1);
  } else if (starIdx >= 0 && slashIdx < 0) {
    amountStr = raw.slice(0, starIdx);
    xStr = raw.slice(starIdx + 1);
  } else if (slashIdx >= 0 && (starIdx < 0 || starIdx > slashIdx)) {
    // +10000/y hoặc +10000/14600 (không *)
    amountStr = raw.slice(0, slashIdx);
    yStr = raw.slice(slashIdx + 1);
  } else {
    return { ok: false };
  }

  const amount = parseSpecialNumber(amountStr);
  if (Number.isNaN(amount)) return { ok: false };

  let xLiteral = null;
  let yLiteral = null;
  let xIsPlaceholder = true;
  let yIsPlaceholder = true;

  if (xStr != null) {
    const xs = xStr.trim();
    if (!xs) return { ok: false };
    if (/^x$/i.test(xs)) {
      xIsPlaceholder = true;
    } else {
      // *12 hoặc *12% → 费率 12
      const rateTok = xs.replace(/%$/u, '');
      xLiteral = parseSpecialNumber(rateTok);
      if (Number.isNaN(xLiteral)) return { ok: false };
      xIsPlaceholder = false;
    }
  }

  if (yStr != null) {
    const ys = yStr.trim();
    if (!ys) return { ok: false };
    if (/^y$/i.test(ys)) {
      yIsPlaceholder = true;
    } else {
      yLiteral = parseSpecialNumber(ys);
      if (Number.isNaN(yLiteral)) return { ok: false };
      yIsPlaceholder = false;
    }
  }

  return {
    ok: true,
    rateMode: true,
    amount,
    xLiteral,
    yLiteral,
    xIsPlaceholder,
    yIsPlaceholder
  };
};

/**
 * Resolve hệ số / 汇率 từ parsePlusAmountRateExpr + group `/d`.
 * Literal sau * = 费率 % → hệ số x = 1 - rate/100 (vd *12 → 0.88).
 * y mặc định = exchangeRate (chưa / 0 → 1).
 */
const resolvePlusXyDefaults = (parsed, group) => {
  const groupRate =
    group && group.rate != null && group.rate !== '' && Number.isFinite(Number(group.rate))
      ? Number(group.rate)
      : null;
  const ex =
    group && group.exchangeRate != null && Number(group.exchangeRate) !== 0
      ? Number(group.exchangeRate)
      : null;

  const ratePercent = parsed.xIsPlaceholder
    ? (groupRate != null ? groupRate : 0)
    : Number(parsed.xLiteral);

  const x = 1 - ratePercent / 100;
  const y = parsed.yIsPlaceholder
    ? (ex != null ? ex : 1)
    : Number(parsed.yLiteral);

  return {
    x,
    y,
    ratePercent,
    defaultX: groupRate != null ? 1 - groupRate / 100 : 1,
    defaultY: ex != null ? ex : 1
  };
};

/**
 * Reply pic/bank: "1", "3*12", "1*x/y"
 * digit 1(+) 2(%) 3(-); rateSuffix gắn sau số tiền khi +/−.
 */
const parsePicReplyAction = (text) => {
  const raw = String(text || '').trim().replace(/\s*([*/])\s*/g, '$1');
  const m = raw.match(/^([123])(.*)$/);
  if (!m) return { ok: false };
  const digit = m[1];
  const suffix = (m[2] || '').trim();
  if (!suffix) return { ok: true, digit, rateSuffix: '' };
  if (!suffix.startsWith('*') && !suffix.startsWith('/')) return { ok: false };
  const probe = parsePlusAmountRateExpr(`1${suffix}`);
  if (!probe.ok || !probe.rateMode) return { ok: false };
  return { ok: true, digit, rateSuffix: suffix };
};

const buildPicCommandText = (digit, amount, rateSuffix = '') => {
  const cmd = digit === '1' ? '+' : digit === '2' ? '%' : '-';
  if (digit === '2' || !rateSuffix) return `${cmd}${amount}`;
  return `${cmd}${amount}${rateSuffix}`;
};

/**
 * Resolve hệ số / 汇率 cho lệnh `-` (出款) từ `/d2`.
 * Literal sau * = 出款费率 % → hệ số x = 1 + rate/100 (vd *12 → 1.12).
 * y mặc định = withdrawExchangeRate (chưa → 1).
 */
const resolveMinusXyDefaults = (parsed, group) => {
  const hasD2 =
    group &&
    group.withdrawRate != null &&
    group.withdrawExchangeRate != null &&
    Number(group.withdrawExchangeRate) !== 0;

  const groupRate = hasD2
    ? Number(group.withdrawRate)
    : null;
  const ex = hasD2 ? Number(group.withdrawExchangeRate) : null;

  const ratePercent = parsed.xIsPlaceholder
    ? (groupRate != null ? groupRate : 0)
    : Number(parsed.xLiteral);

  const x = 1 + ratePercent / 100;
  const y = parsed.yIsPlaceholder
    ? (ex != null ? ex : 1)
    : Number(parsed.yLiteral);

  return {
    x,
    y,
    ratePercent,
    hasD2: !!hasD2,
    defaultX: groupRate != null ? 1 + groupRate / 100 : 1,
    defaultY: ex != null ? ex : 1
  };
};

module.exports = {
  formatSmart,
  formatNumberWithCommas,
  formatRateValue,
  formatRateFactor,
  isNeutralRateFactor,
  isNeutralExchangeRate,
  formatDepositRateSuffix,
  isMathExpression,
  isSingleNumber,
  isValidNumber,
  normalizeNumberFormat,
  normalizeExtractedMoneyToken,
  parseExtractedMoneyText,
  parseSpecialNumber,
  evaluateSpecialExpression,
  parsePlusAmountRateExpr,
  resolvePlusXyDefaults,
  resolveMinusXyDefaults,
  parsePicReplyAction,
  buildPicCommandText,
  isTrc20Address,
  formatTelegramMessage,
  formatWithdrawRateMessage,
  formatSenderForReportMarkdown,
  formatDateUS,
  formatTimeString,
  formatTimeShort,
  formatTelegramDateTimeHtml,
  escapeHtml,
  getUserNumberFormat,
  getGroupNumberFormat
}; 