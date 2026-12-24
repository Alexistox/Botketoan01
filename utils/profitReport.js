const { formatSmart, escapeHtml, parseSpecialNumber } = require('./formatter');

const num = (value) => Number(value) || 0;

/** Giá USDT nhập tay. 26.500 / 1.234.567 hiểu là phân cách hàng nghìn, không phải 26,5. */
function parseUsdtPrice(raw) {
  const text = String(raw || '').trim();
  if (/^\d{1,3}(\.\d{3})+$/.test(text)) return Number(text.replace(/\./g, ''));
  return parseSpecialNumber(text);
}

/**
 * Lời của phiên theo giá USDT thực tế.
 * gross giữ nguyên dấu: rút nhiều hơn nạp thì khách nợ lại, gross âm.
 * @param {object} group - tổng gốc của nhóm (chưa làm tròn)
 * @param {number} price - giá USDT
 * @param {object} [fee] - kết quả attachPerDepositFee
 */
function calculateProfit(group, price, fee = {}) {
  const received = num(group.totalDepositVND);
  const withdrawn = num(group.totalWithdrawVND);
  const receivedUsdt = num(group.totalDepositUSDT);
  // totalUSDT luôn trừ đủ mọi lệnh -, còn totalWithdrawUSDT bỏ sót lệnh - ghi khi chưa có /d2.
  const gross = num(group.totalUSDT);
  const withdrawnUsdt = receivedUsdt - gross;
  const feeUsdt = fee.perDepositFeeBlocked ? 0 : num(fee.perDepositFeeTotalUsdt);

  const net = received - withdrawn;
  // Báo cáo đã trừ phí khỏi số cần thanh toán, nên phí chỉ cộng vào lời một lần.
  const payable = gross - feeUsdt;
  const profitBeforeFee = net / price - gross;
  const profit = profitBeforeFee + feeUsdt;
  const profitVnd = profit * price;

  return {
    price,
    received,
    withdrawn,
    receivedUsdt,
    withdrawnUsdt,
    payable,
    feeUsdt,
    profitBeforeFee,
    profit,
    profitVnd,
    marginPercent: received > 0 ? (profitVnd / received) * 100 : null,
    breakEvenPrice: net > 0 && payable > 0 ? net / payable : null
  };
}

function formatProfitMessage(result, { fee = {}, numberFormat = 'formatted', unit = 'USDT', title = '' } = {}) {
  // Làm tròn trước để sai số dấu phẩy động không hiện thành 80.00 hoặc -0.00
  const show = (value) => escapeHtml(formatSmart(Math.round(num(value) * 100) / 100 || 0, numberFormat));
  const u = escapeHtml(unit);
  const lines = [`<b>利润报表</b> (USDT价格 ${show(result.price)})`];
  if (title) lines.push(escapeHtml(title));
  lines.push(
    `<b>总入款</b>: ${show(result.received)} | ${show(result.receivedUsdt)} ${u}`,
    `<b>总出款</b>: ${show(result.withdrawn)} | ${show(result.withdrawnUsdt)} ${u}`,
    `<b>应下发</b>: ${show(result.payable)} ${u}`,
    '',
    `利润（不含每笔费用）: ${show(result.profitBeforeFee)} ${u}`
  );

  if (fee.perDepositFeeAmount > 0) {
    const count = num(fee.perDepositFeeCount);
    const base = `每笔费用合计: ${show(fee.perDepositFeeAmount)}*${count}`;
    if (fee.perDepositFeeBlocked) {
      lines.push(`${base} VND（请先设置 /d2，未计入利润）`);
    } else if (fee.perDepositFeeCurrency === 'VND') {
      lines.push(`${base} = ${show(fee.perDepositFeeAmount * count)} VND = ${show(result.feeUsdt)} ${u}`);
    } else {
      lines.push(`${base} = ${show(result.feeUsdt)} ${u}`);
    }
  }

  lines.push(
    `<b>${result.profit < 0 ? '总亏损' : '总利润'}</b>: <b>${show(result.profit)} ${u}</b>`,
    `折合 VND: ${show(result.profitVnd)}`
  );
  if (result.marginPercent != null) lines.push(`利润率: ${show(result.marginPercent)}%`);
  if (result.breakEvenPrice != null) lines.push(`保本价格: ${show(result.breakEvenPrice)}`);
  return lines.join('\n');
}

module.exports = { parseUsdtPrice, calculateProfit, formatProfitMessage };
