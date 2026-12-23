/**
 * HTML dashboard báo cáo nhóm/chat — phân phiên theo 上课, hỗ trợ VI/中文.
 */

const {
  groupTransactionsBySession,
  summarizeSession,
  ledgerDateLabel,
  formatCellTime,
  applyReportDateRange
} = require('../utils/reportHistory');
const { formatSmart, formatTimeString } = require('../utils/formatter');

const TYPE_COLORS = {
  deposit: '#0f7b4a',
  withdraw: '#c0392b',
  payment: '#b7791f',
  setRate: '#5b4b8a',
  setExchangeRate: '#5b4b8a',
  setWithdrawRate: '#5b4b8a',
  setWRate: '#5b4b8a',
  clear: '#4a5568',
  delete: '#c0392b',
  skip: '#2b6cb0'
};

const I18N = {
  vi: {
    title: 'Bảng báo cáo giao dịch',
    scopeGroup: 'Sổ nhóm',
    scopeDm: 'Sổ chat riêng',
    unit: 'Đơn vị',
    generated: 'Tạo lúc',
    sessions: 'Phiên 上课',
    moneyCount: 'Số giao dịch',
    deposits: 'Nhận',
    withdraws: 'Xuất',
    payments: 'Đã xuất',
    totalDepositVnd: 'Tổng nhận VND',
    totalDepositUsdt: 'Tổng nhận USDT',
    totalWithdrawVnd: 'Tổng xuất VND',
    totalWithdrawUsdt: 'Tổng xuất USDT',
    totalPaid: 'Tổng USDT đã %',
    totalUnpaid: 'Chưa xuất',
    overview: 'Tổng quan phiên (theo 上课)',
    colDate: 'Ngày',
    colStart: 'Bắt đầu 上课',
    colDeposit: 'Nhận',
    colWithdraw: 'Xuất',
    colPayment: 'Đã xuất',
    colDepositVnd: 'Nhận VND',
    colDepositUsdt: 'Nhận USDT',
    colWithdrawVnd: 'Xuất VND',
    colWithdrawUsdt: 'Xuất USDT',
    colPaid: 'USDT đã %',
    colUnpaid: 'Chưa xuất',
    colType: 'Loại',
    colTime: 'Thời gian',
    colOperator: 'Người',
    colDetail: 'Chi tiết',
    emptySession: 'Phiên này chưa có nhập/xuất',
    emptyAll: 'Chưa có giao dịch',
    emptyOverview: 'Chưa có phiên',
    rangeFrom: 'Từ ngày',
    rangeTo: 'Đến ngày',
    rangeApply: 'Xem',
    rangeAll: 'Tất cả',
    rangeActive: 'Đang xem',
    rangeInvalid: 'Ngày không hợp lệ, đang hiện toàn bộ sổ',
    emptyRange: 'Không có giao dịch trong khoảng ngày này',
    showDetail: 'Hiện chi tiết',
    hideDetail: 'Ẩn chi tiết',
    showAllDetail: 'Hiện tất cả chi tiết',
    hideAllDetail: 'Ẩn tất cả chi tiết',
    foot: 'Link còn hiệu lực 24 giờ · Do bot kế toán tạo',
    langVi: 'Tiếng Việt',
    langZh: '中文',
    startFallback: 'Đầu sổ',
    sessionMeta:
      'Nhận {d} · Xuất {w} · Đã % {p} · Nhận VND {dv} · Nhận USDT {du} · Xuất VND {wv} · Xuất USDT {wu} · USDT đã % {pd} · Chưa xuất {up}',
    types: {
      deposit: 'Nhập +',
      withdraw: 'Xuất -',
      payment: 'Xuất %',
      setRate: 'Set phí',
      setExchangeRate: 'Set tỷ giá',
      setWithdrawRate: 'Phí xuất',
      setWRate: 'Phí rút',
      clear: '上课',
      delete: 'Thu hồi',
      skip: 'Bỏ qua'
    }
  },
  zh: {
    title: '交易仪表盘',
    scopeGroup: '群组账本',
    scopeDm: '私聊账本',
    unit: '单位',
    generated: '生成',
    sessions: '上课场次',
    moneyCount: '资金笔数',
    deposits: '入账',
    withdraws: '出款',
    payments: '下发',
    totalDepositVnd: '总入账 VND',
    totalDepositUsdt: '总入账 USDT',
    totalWithdrawVnd: '总出款 VND',
    totalWithdrawUsdt: '总出款 USDT',
    totalPaid: '总下发 USDT',
    totalUnpaid: '未下发',
    overview: '场次总览（按上课分段）',
    colDate: '日期',
    colStart: '上课开始',
    colDeposit: '入账',
    colWithdraw: '出款',
    colPayment: '下发',
    colDepositVnd: '入账VND',
    colDepositUsdt: '入账USDT',
    colWithdrawVnd: '出款VND',
    colWithdrawUsdt: '出款USDT',
    colPaid: '已下发USDT',
    colUnpaid: '未下发',
    colType: '类型',
    colTime: '时间',
    colOperator: '操作人',
    colDetail: '详情',
    emptySession: '本场次无入账/下发记录',
    emptyAll: '暂无交易记录',
    emptyOverview: '暂无场次数据',
    rangeFrom: '从',
    rangeTo: '到',
    rangeApply: '查看',
    rangeAll: '全部',
    rangeActive: '正在查看',
    rangeInvalid: '日期无效，正在显示全部账本',
    emptyRange: '该日期范围内没有交易',
    showDetail: '显示明细',
    hideDetail: '隐藏明细',
    showAllDetail: '显示全部明细',
    hideAllDetail: '隐藏全部明细',
    foot: '链接 24 小时内有效 · 由记账机器人生成',
    langVi: 'Tiếng Việt',
    langZh: '中文',
    startFallback: '起始',
    sessionMeta:
      '入账 {d} · 出款 {w} · 下发 {p} · 入账VND {dv} · 入账USDT {du} · 出款VND {wv} · 出款USDT {wu} · 已下发 {pd} · 未下发 {up}',
    types: {
      deposit: '入账 +',
      withdraw: '出款 -',
      payment: '下发 %',
      setRate: '设置费率',
      setExchangeRate: '设置汇率',
      setWithdrawRate: '出款费率',
      setWRate: '出款费率',
      clear: '上课',
      delete: '撤回',
      skip: '跳过'
    }
  }
};

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripDetails(details) {
  return String(details || '')
    .replace(/\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/[*`_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

let renderLang = 'zh';

function dual(key, extraAttr = '') {
  const vi = escapeHtml(I18N.vi[key] || key);
  const zh = escapeHtml(I18N.zh[key] || key);
  const shown = renderLang === 'vi' ? vi : zh;
  return `<span data-i18n="${escapeHtml(key)}"${extraAttr} data-vi="${vi}" data-zh="${zh}">${shown}</span>`;
}

/**
 * @param {Array<object>} transactions
 * @param {string} chatId
 * @param {{ currencyUnit?: string, numberFormat?: string, displayName?: string, defaultLang?: string }} [opts]
 */
function generateReportDashboardHTML(transactions, chatId, opts = {}) {
  renderLang = opts.defaultLang === 'vi' ? 'vi' : 'zh';
  const numberFormat = opts.numberFormat || 'formatted';
  const currencyUnit = opts.currencyUnit || 'USDT';
  const isPrivate = !String(chatId).startsWith('-');
  const displayName = String(opts.displayName || '').trim() || String(chatId);
  const displayNameHtml = escapeHtml(displayName);
  const displayNameJson = JSON.stringify(displayName).replace(/</g, '\\u003c');

  const sortedAsc = [...transactions].sort(
    (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
  );
  const rangeFrom = opts.from || '';
  const rangeTo = opts.to || '';
  const rangeActive = Boolean(rangeFrom || rangeTo);
  const sessions = applyReportDateRange(
    groupTransactionsBySession(sortedAsc),
    rangeFrom,
    rangeTo
  );
  const newestFirst = [...sessions].reverse();
  const scopedTxs = rangeActive ? sessions.flatMap((session) => session.txs) : transactions;

  const allMoney = scopedTxs.filter((t) =>
    ['deposit', 'withdraw', 'payment'].includes(t.type)
  );
  const stats = {
    total: allMoney.length,
    deposits: allMoney.filter((t) => t.type === 'deposit').length,
    withdraws: allMoney.filter((t) => t.type === 'withdraw').length,
    payments: allMoney.filter((t) => t.type === 'payment').length,
    totalVND: allMoney
      .filter((t) => t.type === 'deposit')
      .reduce((s, t) => s + (Number(t.amount) || 0), 0),
    totalWithdrawVND: allMoney
      .filter((t) => t.type === 'withdraw')
      .reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0),
    totalDepositUSDT: allMoney
      .filter((t) => t.type === 'deposit')
      .reduce((s, t) => s + (Number(t.usdtAmount) || 0), 0),
    totalWithdrawUSDT: allMoney
      .filter((t) => t.type === 'withdraw')
      .reduce((s, t) => s + Math.abs(Number(t.usdtAmount) || 0), 0),
    totalUSDT: allMoney
      .filter((t) => t.type === 'payment')
      .reduce((s, t) => s + Math.abs(Number(t.usdtAmount) || 0), 0),
    sessions: sessions.length
  };

  const overviewRows = newestFirst
    .map((session, i) => {
      const s = summarizeSession(session);
      const n = session.reportNumber || newestFirst.length - i;
      const startDay = session.start ? ledgerDateLabel(session.start) : '—';
      const startTime = session.start ? formatTimeString(session.start) : '—';
      return `
        <tr>
          <td>${n}</td>
          <td class="overview-date">${escapeHtml(startDay)}</td>
          <td class="overview-start">${escapeHtml(startTime)}</td>
          <td class="overview-count">${s.depositCount}</td>
          <td class="overview-count">${s.withdrawCount}</td>
          <td class="overview-count">${s.paymentCount}</td>
          <td class="num overview-deposit">${escapeHtml(formatSmart(s.depositVnd, numberFormat))}</td>
          <td class="num overview-usdt">${escapeHtml(formatSmart(s.depositUsdt, numberFormat))}</td>
          <td class="num">${escapeHtml(formatSmart(s.withdrawVnd, numberFormat))}</td>
          <td class="num">${escapeHtml(formatSmart(s.withdrawUsdt, numberFormat))}</td>
          <td class="num">${escapeHtml(formatSmart(s.paidUsdt, numberFormat))}</td>
          <td class="num overview-usdt">${escapeHtml(formatSmart(s.unpaidUsdt, numberFormat))}</td>
        </tr>`;
    })
    .join('');

  const sessionSections = newestFirst
    .map((session, i) => {
      const s = summarizeSession(session);
      const n = session.reportNumber || newestFirst.length - i;
      const titleDay = session.start ? ledgerDateLabel(session.start) : '';
      const titleTime = session.start ? formatTimeString(session.start) : '';
      const moneyTxs = session.txs
        .filter((t) => ['deposit', 'withdraw', 'payment'].includes(t.type))
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

      const rows = moneyTxs
        .map((t, idx) => {
          const id = moneyTxs.length - idx;
          const color = TYPE_COLORS[t.type] || '#4a5568';
          const detail = stripDetails(t.details || t.message || '').slice(0, 120);
          const typeVi = escapeHtml(I18N.vi.types[t.type] || t.type);
          const typeZh = escapeHtml(I18N.zh.types[t.type] || t.type);
          return `
            <tr>
              <td>${id}</td>
              <td><span class="badge" style="background:${color}" data-type="${escapeHtml(
                t.type
              )}" data-vi="${typeVi}" data-zh="${typeZh}">${renderLang === 'vi' ? typeVi : typeZh}</span></td>
              <td>${escapeHtml(formatCellTime(t.timestamp))}</td>
              <td class="num">${
                t.amount
                  ? escapeHtml(formatSmart(t.amount, numberFormat))
                  : '—'
              }</td>
              <td class="num">${
                t.usdtAmount
                  ? escapeHtml(formatSmart(t.usdtAmount, numberFormat))
                  : '—'
              }</td>
              <td>${escapeHtml(t.senderName || '')}</td>
              <td class="msg">${escapeHtml(detail || '—')}</td>
            </tr>`;
        })
        .join('');

      const dv = escapeHtml(formatSmart(s.depositVnd, numberFormat));
      const wv = escapeHtml(formatSmart(s.withdrawVnd, numberFormat));
      const wu = escapeHtml(formatSmart(s.withdrawUsdt, numberFormat));
      const du = escapeHtml(formatSmart(s.depositUsdt, numberFormat));
      const pd = escapeHtml(formatSmart(s.paidUsdt, numberFormat));
      const up = escapeHtml(formatSmart(s.unpaidUsdt, numberFormat));
      const metaVi = I18N.vi.sessionMeta
        .replace('{d}', String(s.depositCount))
        .replace('{w}', String(s.withdrawCount))
        .replace('{p}', String(s.paymentCount))
        .replace('{dv}', `<b>${dv}</b>`)
        .replace('{du}', `<b>${du}</b>`)
        .replace('{wv}', `<b>${wv}</b>`)
        .replace('{wu}', `<b>${wu}</b>`)
        .replace('{pd}', `<b>${pd}</b>`)
        .replace('{up}', `<b>${up}</b>`);
      const metaZh = I18N.zh.sessionMeta
        .replace('{d}', String(s.depositCount))
        .replace('{w}', String(s.withdrawCount))
        .replace('{p}', String(s.paymentCount))
        .replace('{dv}', `<b>${dv}</b>`)
        .replace('{du}', `<b>${du}</b>`)
        .replace('{wv}', `<b>${wv}</b>`)
        .replace('{wu}', `<b>${wu}</b>`)
        .replace('{pd}', `<b>${pd}</b>`)
        .replace('{up}', `<b>${up}</b>`);
      const attrEscape = (html) =>
        String(html).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

      return `
        <section class="session collapsed" id="session-${n}">
          <header class="session-head">
            <div class="session-title">
              <h2>#${n} · ${
                titleDay
                  ? `${escapeHtml(titleDay)} ${escapeHtml(titleTime)}`
                  : dual('startFallback')
              }</h2>
              <button type="button" class="session-toggle" aria-expanded="false" aria-controls="session-body-${n}">
                <span class="when-collapsed">${dual('showDetail')}</span>
                <span class="when-expanded">${dual('hideDetail')}</span>
              </button>
            </div>
            <p class="session-meta" data-vi="${attrEscape(metaVi)}" data-zh="${attrEscape(
              metaZh
            )}">${renderLang === 'vi' ? metaVi : metaZh}</p>
            <div class="stats money-stats session-money">
              <div class="stat"><div class="n">${dv}</div><div class="l">${dual('totalDepositVnd')}</div></div>
              <div class="stat"><div class="n">${du}</div><div class="l">${dual('totalDepositUsdt')}</div></div>
              <div class="stat"><div class="n">${wv}</div><div class="l">${dual('totalWithdrawVnd')}</div></div>
              <div class="stat"><div class="n">${wu}</div><div class="l">${dual('totalWithdrawUsdt')}</div></div>
              <div class="stat"><div class="n">${pd}</div><div class="l">${dual('totalPaid')}</div></div>
              <div class="stat"><div class="n">${up}</div><div class="l">${dual('totalUnpaid')}</div></div>
            </div>
          </header>
          <div class="table-wrap session-body" id="session-body-${n}">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>${dual('colType')}</th>
                  <th>${dual('colTime')}</th>
                  <th>VND</th>
                  <th>USDT</th>
                  <th>${dual('colOperator')}</th>
                  <th>${dual('colDetail')}</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows ||
                  `<tr><td colspan="7" class="empty">${dual('emptySession')}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </section>`;
    })
    .join('');

  const generatedAt = escapeHtml(formatCellTime(new Date()));
  const i18nJson = JSON.stringify(I18N).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="${renderLang === 'vi' ? 'vi' : 'zh-CN'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title data-i18n-title>${displayNameHtml}</title>
  <style>
    :root {
      --bg: #f3efe6;
      --ink: #1c1917;
      --muted: #6b635a;
      --card: #fffdf8;
      --line: #e2d8c8;
      --accent: #0f5c4c;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Be Vietnam Pro", "Noto Sans SC", "Segoe UI", sans-serif;
      color: var(--ink);
      background:
        radial-gradient(900px 420px at 10% -10%, #d9efe6 0%, transparent 55%),
        radial-gradient(700px 380px at 100% 0%, #f3d9c6 0%, transparent 50%),
        var(--bg);
      line-height: 1.5;
    }
    .wrap { max-width: 1100px; margin: 0 auto; padding: 28px 18px 48px; }
    .hero {
      padding: 28px 24px;
      border: 1px solid var(--line);
      background: linear-gradient(135deg, #0f5c4c 0%, #1a7a5c 55%, #2d6a4f 100%);
      color: #f7fffb;
      border-radius: 4px;
      margin-bottom: 22px;
      display: flex;
      justify-content: space-between;
      gap: 16px;
      align-items: flex-start;
      flex-wrap: wrap;
    }
    .hero h1 { margin: 0 0 8px; font-size: 1.75rem; letter-spacing: 0.02em; }
    .hero p { margin: 0; opacity: 0.92; }
    .lang-switch { display: flex; border: 1px solid rgba(255,255,255,0.35); border-radius: 6px; overflow: hidden; flex-shrink: 0; }
    .lang-btn {
      appearance: none; border: 0; background: transparent; color: #e8fff6;
      padding: 8px 12px; font: inherit; cursor: pointer;
    }
    .lang-btn.active { background: #fff; color: var(--accent); font-weight: 700; }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
      gap: 12px;
      margin-bottom: 22px;
    }
    .stat {
      background: var(--card);
      border: 1px solid var(--line);
      padding: 14px 10px;
      border-radius: 4px;
      min-width: 0;
    }
    .money-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .money-stats .stat { border-color: #c9d9cf; background: #f4fbf7; }
    .money-stats .n { font-size: 1.2rem; }
    .stat .n {
      font-size: 1.45rem;
      font-weight: 700;
      color: var(--accent);
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.03em;
      white-space: nowrap;
    }
    .stat .l { color: var(--muted); font-size: 0.85rem; margin-top: 2px; }
    .panel {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 4px;
      margin-bottom: 18px;
      overflow: hidden;
    }
    .panel h2, .session-head h2 { margin: 0; font-size: 1.1rem; }
    .panel-h, .session-head {
      padding: 14px 16px;
      border-bottom: 1px solid var(--line);
      background: #faf6ef;
    }
    .session.collapsed .session-head { border-bottom: 0; }
    .session.collapsed .session-body { display: none; }
    .session-title {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }
    .session-toolbar { display: flex; justify-content: flex-end; margin: 0 0 12px; }
    .session-toggle, .session-toolbar button {
      appearance: none; font: inherit; cursor: pointer;
      border: 1px solid var(--line); background: #fff; color: var(--accent);
      border-radius: 4px; padding: 6px 12px; font-weight: 700; white-space: nowrap;
    }
    .session-toggle .when-expanded, .session-toolbar .when-expanded { display: none; }
    .session:not(.collapsed) .session-toggle .when-collapsed { display: none; }
    .session:not(.collapsed) .session-toggle .when-expanded { display: inline; }
    .session-toolbar.all-open .when-collapsed { display: none; }
    .session-toolbar.all-open .when-expanded { display: inline; }
    .session-head p { margin: 6px 0 0; color: var(--muted); font-size: 0.92rem; }
    .session-money { margin: 12px 0 0; }
    .session-money .n { font-size: 1.15rem; }
    @media (min-width: 980px) {
      .money-stats { grid-template-columns: repeat(6, minmax(0, 1fr)); }
    }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
    th, td { padding: 10px 12px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
    th { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: #f7f2e9; }
    tr:hover td { background: #fcfaf5; }
    .num { font-variant-numeric: tabular-nums; font-family: "IBM Plex Mono", ui-monospace, monospace; text-align: right; white-space: nowrap; }
    .badge {
      display: inline-block; color: #fff; padding: 2px 8px; border-radius: 3px;
      font-size: 0.78rem; font-weight: 600; white-space: nowrap;
    }
    .msg { max-width: 280px; color: var(--muted); word-break: break-word; }
    .empty { text-align: center; color: var(--muted); padding: 24px !important; }
    .foot { text-align: center; color: var(--muted); font-size: 0.85rem; margin-top: 20px; }
    .session { margin-bottom: 18px; background: var(--card); border: 1px solid var(--line); border-radius: 4px; overflow: hidden; }
    .range-form {
      display: flex; flex-wrap: wrap; gap: 10px; align-items: end;
      background: var(--card); border: 1px solid var(--line); border-radius: 4px;
      padding: 14px 16px; margin-bottom: 18px;
    }
    .range-form label { display: flex; flex-direction: column; gap: 4px; color: var(--muted); font-size: 0.85rem; }
    .range-form input[type="date"] {
      font: inherit; color: var(--ink); border: 1px solid var(--line); border-radius: 4px;
      padding: 8px 10px; background: #fff;
    }
    .range-form button, .range-form a {
      font: inherit; border-radius: 4px; padding: 8px 14px; text-decoration: none; cursor: pointer;
    }
    .range-form button { border: 0; background: var(--accent); color: #fff; font-weight: 700; }
    .range-form a { border: 1px solid var(--line); color: var(--accent); background: #fff; }
    .range-note { margin: -8px 0 16px; color: var(--muted); font-size: 0.92rem; }
    @media (max-width: 640px) {
      .hero h1 { font-size: 1.35rem; }
      th, td { padding: 8px; }
      .msg { max-width: 140px; }
      .money-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .session-title { align-items: flex-start; flex-wrap: wrap; }
      .overview-count, .overview-date, .overview-start, .overview-usdt { display: none; }
      .panel table { font-size: 0.78rem; }
      .panel th, .panel td { padding: 6px 4px; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <div>
        <h1>${displayNameHtml}</h1>
        <p>
          ${dual('title')}
          · <span data-i18n="${isPrivate ? 'scopeDm' : 'scopeGroup'}"
            data-vi="${escapeHtml(isPrivate ? I18N.vi.scopeDm : I18N.vi.scopeGroup)}"
            data-zh="${escapeHtml(isPrivate ? I18N.zh.scopeDm : I18N.zh.scopeGroup)}">${escapeHtml(
              renderLang === 'vi'
                ? (isPrivate ? I18N.vi.scopeDm : I18N.vi.scopeGroup)
                : (isPrivate ? I18N.zh.scopeDm : I18N.zh.scopeGroup)
            )}</span>
          · ID <code>${escapeHtml(chatId)}</code>
          · ${dual('unit')} ${escapeHtml(currencyUnit)}
          · ${dual('generated')} ${generatedAt}
        </p>
      </div>
      <div class="lang-switch" role="group" aria-label="Language">
        <button type="button" class="lang-btn${renderLang === 'vi' ? ' active' : ''}" id="langVi" data-lang="vi">${escapeHtml(
          I18N.vi.langVi
        )}</button>
        <button type="button" class="lang-btn${renderLang === 'zh' ? ' active' : ''}" id="langZh" data-lang="zh">${escapeHtml(
          I18N.zh.langZh
        )}</button>
      </div>
    </header>

    <form class="range-form" method="get">
      ${opts.token ? `<input type="hidden" name="token" value="${escapeHtml(opts.token)}" />` : ''}
      <label>${dual('rangeFrom')}<input type="date" name="from" value="${escapeHtml(rangeFrom)}" /></label>
      <label>${dual('rangeTo')}<input type="date" name="to" value="${escapeHtml(rangeTo)}" /></label>
      <button type="submit">${dual('rangeApply')}</button>
      <a href="${opts.token ? `?token=${encodeURIComponent(opts.token)}` : '?'}">${dual('rangeAll')}</a>
    </form>
    ${
      opts.rangeInvalid
        ? `<p class="range-note">${dual('rangeInvalid')}</p>`
        : rangeActive
          ? `<p class="range-note">${dual('rangeActive')} ${escapeHtml(rangeFrom || '…')} → ${escapeHtml(rangeTo || '…')}</p>`
          : ''
    }

    <div class="stats money-stats">
      <div class="stat"><div class="n">${escapeHtml(formatSmart(stats.totalVND, numberFormat))}</div><div class="l">${dual('totalDepositVnd')}</div></div>
      <div class="stat"><div class="n">${escapeHtml(formatSmart(stats.totalDepositUSDT, numberFormat))}</div><div class="l">${dual('totalDepositUsdt')}</div></div>
      <div class="stat"><div class="n">${escapeHtml(formatSmart(stats.totalWithdrawVND, numberFormat))}</div><div class="l">${dual('totalWithdrawVnd')}</div></div>
      <div class="stat"><div class="n">${escapeHtml(formatSmart(stats.totalWithdrawUSDT, numberFormat))}</div><div class="l">${dual('totalWithdrawUsdt')}</div></div>
      <div class="stat"><div class="n">${escapeHtml(formatSmart(stats.totalUSDT, numberFormat))}</div><div class="l">${dual('totalPaid')}</div></div>
      <div class="stat"><div class="n">${escapeHtml(formatSmart(stats.totalDepositUSDT - stats.totalWithdrawUSDT - stats.totalUSDT, numberFormat))}</div><div class="l">${dual('totalUnpaid')}</div></div>
    </div>
    <div class="stats">
      <div class="stat"><div class="n">${stats.sessions}</div><div class="l">${dual('sessions')}</div></div>
      <div class="stat"><div class="n">${stats.total}</div><div class="l">${dual('moneyCount')}</div></div>
      <div class="stat"><div class="n">${stats.deposits}</div><div class="l">${dual('deposits')}</div></div>
      <div class="stat"><div class="n">${stats.withdraws}</div><div class="l">${dual('withdraws')}</div></div>
      <div class="stat"><div class="n">${stats.payments}</div><div class="l">${dual('payments')}</div></div>
    </div>

    <section class="panel">
      <div class="panel-h"><h2>${dual('overview')}</h2></div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th class="overview-date">${dual('colDate')}</th>
              <th class="overview-start">${dual('colStart')}</th>
              <th class="overview-count">${dual('colDeposit')}</th>
              <th class="overview-count">${dual('colWithdraw')}</th>
              <th class="overview-count">${dual('colPayment')}</th>
              <th class="overview-deposit">${dual('colDepositVnd')}</th>
              <th class="overview-usdt">${dual('colDepositUsdt')}</th>
              <th>${dual('colWithdrawVnd')}</th>
              <th>${dual('colWithdrawUsdt')}</th>
              <th>${dual('colPaid')}</th>
              <th class="overview-usdt">${dual('colUnpaid')}</th>
            </tr>
          </thead>
          <tbody>
            ${
              overviewRows ||
              `<tr><td colspan="12" class="empty">${dual('emptyOverview')}</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </section>

    ${
      sessionSections
        ? `<div class="session-toolbar">
      <button type="button" id="toggleAllSessions">
        <span class="when-collapsed">${dual('showAllDetail')}</span>
        <span class="when-expanded">${dual('hideAllDetail')}</span>
      </button>
    </div>
    ${sessionSections}`
        : `<p class="empty">${dual(rangeActive ? 'emptyRange' : 'emptyAll')}</p>`
    }

    <p class="foot">${dual('foot')}</p>
  </div>
  <script>
    (function () {
      var I18N = ${i18nJson};
      var lang = localStorage.getItem('report_dash_lang') || '${renderLang}';
      try {
        var q = new URLSearchParams(location.search).get('lang');
        if (q === 'vi' || q === 'zh') lang = q;
      } catch (e) {}

      function applyLang(next) {
        lang = next === 'vi' ? 'vi' : 'zh';
        localStorage.setItem('report_dash_lang', lang);
        document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'vi';
        document.getElementById('langVi').classList.toggle('active', lang === 'vi');
        document.getElementById('langZh').classList.toggle('active', lang === 'zh');

        document.querySelectorAll('[data-vi][data-zh]').forEach(function (el) {
          var html = lang === 'zh' ? el.getAttribute('data-zh') : el.getAttribute('data-vi');
          if (html != null) el.innerHTML = html;
        });

        document.title = ${displayNameJson};
      }

      document.getElementById('langVi').addEventListener('click', function () { applyLang('vi'); });
      document.getElementById('langZh').addEventListener('click', function () { applyLang('zh'); });
      applyLang(lang);

      function setSessionOpen(section, open) {
        section.classList.toggle('collapsed', !open);
        var btn = section.querySelector('.session-toggle');
        if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }

      function syncAllToggle() {
        var toolbar = document.querySelector('.session-toolbar');
        if (!toolbar) return;
        var sections = document.querySelectorAll('.session');
        var allOpen = sections.length > 0 && Array.prototype.every.call(sections, function (section) {
          return !section.classList.contains('collapsed');
        });
        toolbar.classList.toggle('all-open', allOpen);
      }

      document.querySelectorAll('.session-toggle').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var section = btn.closest('.session');
          if (!section) return;
          setSessionOpen(section, section.classList.contains('collapsed'));
          syncAllToggle();
        });
      });

      var toggleAll = document.getElementById('toggleAllSessions');
      if (toggleAll) {
        toggleAll.addEventListener('click', function () {
          var sections = document.querySelectorAll('.session');
          var openAll = Array.prototype.some.call(sections, function (section) {
            return section.classList.contains('collapsed');
          });
          sections.forEach(function (section) { setSessionOpen(section, openAll); });
          syncAllToggle();
        });
      }
    })();
  </script>
</body>
</html>`;
}

module.exports = { generateReportDashboardHTML, I18N };
