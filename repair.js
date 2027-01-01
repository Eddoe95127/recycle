/* ============================== 門市維修作業 ==============================
 * 維修單：送修登記（客人簽名）→ 進度（待維修／維修中／報價待確認／待取件）→ 取件（收款、客人簽名、保固起算）
 * 保固查詢：輸入 IMEI／電話／姓名，找出所有維修紀錄與保固狀態
 * 依賴 store.js 的共用元件：pagesNav、pickField、sigPad、scanDevice、canSharePdf、downloadFile…
 */
const REPAIR_ITEMS = ['更換螢幕', '更換電池', '更換尾插（充電孔）', '更換背蓋', '更換後鏡頭', '更換前鏡頭', '更換喇叭', '更換聽筒', '更換按鍵／排線',
  'Face ID 維修', '主機板維修', '進水處理', '軟體／刷機', '清潔保養', '檢測費'];
const REPAIR_WARRANTY = [[0, '無保固'], [30, '30 天'], [90, '90 天'], [180, '180 天'], [365, '1 年']];
const REPAIR_WARRANTY_DEFAULT = 180; // 新增維修項目時預設的保固天數
const REPAIR_ISSUES = ['螢幕破裂', '螢幕顯示異常', '觸控失靈', '電池耗電快／膨脹', '無法充電', '無法開機', '相機異常', '喇叭／麥克風異常', 'Face ID 失效', '進水', '按鍵失靈', '訊號異常'];
const REPAIR_COND = ['螢幕刮傷', '邊框磕碰', '背蓋破裂', '機身彎曲', '有貼保護貼', '附充電線', '附保護殼', '未附任何配件'];
const REPAIR_PROMISE = ['今天', '明天', '3 天內', '待料（另行通知）'];
const REPAIR_PAY = ['現金', '轉帳', '刷卡', 'LINE Pay'];
const REPAIR_ENTITY = '佛斯特先生獨立維修中心-永和店（信宇通訊有限公司）';
const REPAIR_TERMS = [
  ['資料備份', '送修前請自行備份資料並記下解鎖密碼。維修過程可能需要重置、刷機或更換零件，資料遺失本店恕不負責。'],
  ['關閉「尋找」', '更換原廠零件或需軟體校正的項目，請於送修前關閉「尋找我的 iPhone／iPad」；無法關閉時，部分項目可能無法進行。'],
  ['檢測與報價', '報價以門市實際檢測為準。拆機後如發現其他故障需追加費用，本店會先聯繫並取得您的同意才進行。'],
  ['檢測費', '選擇「檢測後另行報價」者，如之後確認後維修報價，則不收取檢測費；決定不維修則收取本單所列的檢測費。'],
  ['零件說明', '依您選擇的零件（原廠／副廠／BSMI 認證電池）施工。更換非原廠零件後，系統可能顯示「未知零件」等訊息，屬正常現象。'],
  ['原廠保固與防水', '本店為獨立維修中心，非 Apple 授權服務供應商。裝置經拆機後將失去原廠保固與原有防水性能，且無法恢復至送修前狀態，如有疑慮請勿送修。'],
  ['維修風險', '曾進水、摔落、主機板受損或曾經他處拆修的裝置，拆修過程可能出現其他功能異常或無法開機；本店會事先告知風險，並經您同意後施工。'],
  ['保固範圍', '保固自取件日起算，以本單所列天數為準，僅限本次更換的零件與施工項目。人為損壞、摔落、擠壓、進水、自行或他處拆修，不在保固範圍內。'],
  ['取件與付款', '完修後以電話或 Email 通知，請於 30 日內攜帶本單或報上電話取件，並於取件時付清費用（現金、轉帳、刷卡）。逾期未取件，本店得酌收保管費。'],
  ['個人資料', '佛斯特先生獨立維修中心-永和店（信宇通訊有限公司）僅於本次維修、保固查詢與聯繫範圍內蒐集、處理及利用您的資料，並妥善保管。']
];
const RP_STATE_COLOR = { '待維修': 'warn', '維修中': '', '報價待確認': 'warn', '待取件': 'ok', '已取件': 'off', '無法維修': 'off', '已取消': 'off' };

const REPAIR_EXTRA = ['檢測費', '清潔保養', '軟體／刷機', '資料備份轉移', '進水處理', '主機板維修'];
const REPAIR_PARTS = ['原廠螢幕', '副廠螢幕', '原廠拆機螢幕', '電池（BSMI）', '尾插排線', '後相機模組', '前相機模組', '背蓋玻璃', '聽筒', '揚聲器', '按鍵排線', 'SSD', '鍵盤', '觸控板'];
const REPAIR_NOTES = ['螢幕密碼已告知', '已關閉尋找', '客人已備份資料', '零件待訂', '需追加報價', '客人自備零件', '急件'];
/** 型號的維修價目：[[項目, 價格], …] */
const priceListOf = (cat, model) => ((typeof REPAIR_PRICES !== 'undefined' && REPAIR_PRICES[cat]) || {})[model] || [];
const repairModelsOf = cat => Object.keys((typeof REPAIR_PRICES !== 'undefined' && REPAIR_PRICES[cat]) || {});
let repairs = [], rpQuery = '', rpStatus = 'open', rp = null, rpBusy = false, rpDone = null;
let repairsP = null;
function loadRepairs() {
  ensureRepairPrices();
  return repairsP || (repairsP = api('repairList', typeof listFreshArg === 'function' ? listFreshArg('repairList') : {}).then(r => { repairs = r.repairs; if (typeof listStale !== 'undefined') { delete listStale.repairs; listSaveSoon(); } }).finally(() => { repairsP = null; }));
}

/** 保固狀態 */
function warrantyOf(o) {
  if (o.status !== '已取件') return null;
  if (!o.warrantyEnd) return { on: false, text: '無保固' };
  return localDay() <= o.warrantyEnd ? { on: true, text: `保固中（至 ${o.warrantyEnd}）` } : { on: false, text: `已過保（${o.warrantyEnd} 到期）` };
}
const wBadge = o => { const w = warrantyOf(o); return w ? `<span class="pill ${w.on ? 'ok' : 'off'}">${esc(w.text)}</span>` : ''; };
const rpBadge = o => `<span class="pill ${RP_STATE_COLOR[o.status] || ''}">${esc(o.status)}</span>`;
const REPAIR_PAID = ['未付款', '已付款'];
const rpPaid = o => REPAIR_PAID.includes(o.paid) ? o.paid : (o.status === '已取件' ? '已付款' : '未付款');
const paidBadge = o => o.status === '已取消' ? '' : `<span class="pill ${rpPaid(o) === '已付款' ? 'ok' : 'warn'}">${rpPaid(o)}</span>`;
/** 在維修作業收了款、還沒入 POS（已取件的只算最近 7 天） */
const rpToEnter = o => { if (o.posRef || rpPaid(o) !== '已付款' || o.status === '已取消') return false; if (o.status !== '已取件') return true; const d = new Date(Date.now() - 7 * 864e5), p = n => String(n).padStart(2, '0'); return numv(o.fee) > 0 && String(o.pickupAt || '').slice(0, 10) >= `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const paidChips = (name, val) => `<div class="chips">${REPAIR_PAID.map(p => `<label class="chip"><input type="radio" name="${name}" value="${p}" ${val === p ? 'checked' : ''}><span>${p}</span></label>`).join('')}</div>`;
const rpDev = o => [o.model, o.capacity, o.color].filter(Boolean).join(' ');
const normSn = v => String(v || '').replace(/[\s-]/g, '').toUpperCase();
const normPhone = v => String(v || '').replace(/\D/g, '');

/* ---------- 列表＋保固查詢 ---------- */
async function repairPage(refresh) {
  if (refresh || !repairs.length) {
    app.innerHTML = pagesNav('repair') + '<div class="spinner"></div>';
    try { await loadRepairs(); } catch (e) { if (e.auth) return start(); app.innerHTML = pagesNav('repair') + `<div class="card empty">${esc(e.message)}</div>`; return; }
    if (refresh) toast('已更新');
  }
  const today = localDay();
  const cnt = s => repairs.filter(o => o.status === s).length;
  app.innerHTML = `${pagesNav('repair')}
    <div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(140px,1fr))">
      <div class="stat" style="--c:#FF9F0A"><div class="n num">${cnt('待維修')}</div><div class="l">待維修</div></div>
      <div class="stat" style="--c:#0A84FF"><div class="n num">${cnt('維修中') + cnt('報價待確認')}</div><div class="l">維修中${cnt('報價待確認') ? `（含報價待確認 ${cnt('報價待確認')}）` : ''}</div></div>
      <div class="stat" style="--c:#30D158"><div class="n num">${cnt('待取件') + cnt('無法維修')}</div><div class="l">待取件${cnt('無法維修') ? `（含無法維修 ${cnt('無法維修')}）` : ''}</div></div>
      <div class="stat" style="--c:#1d1d1f"><div class="n num">${repairs.filter(o => o.status === '已取件' && (o.pickupAt || '').slice(0, 10) === today).length}</div><div class="l">今日取件</div></div>
    </div>
    ${P('repair') ? '<a class="btn btn-dark btn-block" href="#repair/new" style="margin-bottom:14px">＋ 新增維修單</a>' : ''}
    <div class="toolbar">
      <input class="input" id="rpQ" placeholder="搜尋 手機號碼／IMEI／序號／姓名／單號（保固查詢）" value="${esc(rpQuery)}">
      <div class="tabs">${[['open', '處理中'], ['待取件', '待取件'], ['已取件', '已取件'], ['all', '全部']].map(([k, l]) => `<button data-rs="${k}" class="${rpStatus === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    </div><div id="rpTbl"></div><div id="rpOld"></div>`;
  rpLimit = LIST_STEP;
  $('#rpQ').oninput = typeDelay(e => { rpQuery = e.target.value; rpLimit = LIST_STEP; drawRepairList(); });
  $$('[data-rs]').forEach(b => b.onclick = () => { rpStatus = b.dataset.rs; repairPage(); });
  drawRepairList();
}
let rpLimit = 100;
function repairMatches(o, q) {
  if (!q) return true;
  const n = normSn(q), p = normPhone(q);
  return (n.length >= 4 && normSn(o.serial).includes(n)) || (p.length >= 4 && normPhone(o.phone).includes(p))
    || qHit([o.id, o.customer, o.model].join(' '), q);
}
function drawRepairList() {
  const q = rpQuery.trim();
  const list = repairs.filter(o => repairMatches(o, q) && (q || rpStatus === 'all' || (rpStatus === 'open' ? ['待維修', '維修中', '報價待確認', '待取件', '無法維修'].includes(o.status) : rpStatus === '待取件' ? ['待取件', '無法維修'].includes(o.status) : o.status === rpStatus)));
  $('#rpTbl').innerHTML = (q ? `<p class="small muted" style="margin:0 4px 8px">搜尋「${esc(q)}」：找到 ${list.length} 筆維修紀錄（含所有狀態）</p>` : '')
    + (list.length ? `<table class="table"><thead><tr><th>維修單</th><th>客戶</th><th>機型／項目</th><th>狀態</th></tr></thead><tbody>
    ${list.slice(0, rpLimit).map(o => `<tr data-rid="${esc(o.id)}"><td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.createdAt.slice(0, 16))}</div></td>
      <td>${esc(o.customer)}<div class="sub num">${esc(o.phone)}</div></td>
      <td><b>${esc(rpDev(o))}</b>${o.serial ? `<div class="sub num">${esc(o.serial)}</div>` : ''}<div class="sub">${esc(rpItemText(o))}</div></td>
      <td>${rpBadge(o)} ${paidBadge(o)}${wBadge(o) ? '<div style="margin-top:4px">' + wBadge(o) + '</div>' : ''}${o.promise && !['已取件', '已取消'].includes(o.status) ? `<div class="sub">預計：${esc(o.promise)}</div>` : ''}${rpGpLine(o)}</td></tr>`).join('')}
    </tbody></table>${moreBtnHTML(rpLimit, list.length, 'rpMore')}` : `<div class="card empty">${q ? '查無維修紀錄' : '目前沒有維修單'}</div>`);
  if ($('#rpMore')) $('#rpMore').onclick = () => { rpLimit += LIST_STEP * 3; drawRepairList(); };
  const isPhone = /^0\d{3,9}$/.test(q.replace(/[\s-]/g, ''));
  if (isPhone && P('repair')) {
    $('#rpTbl').insertAdjacentHTML('beforeend', `<p style="margin:8px 4px;text-align:center"><button class="${list.length ? 'link' : 'btn btn-dark'}" id="rpNewPhone">＋ 用 ${esc(q)} ${list.length ? '再' : ''}新增維修單</button></p>`);
    $('#rpNewPhone').onclick = () => {
      const last = list[0] || {}; // 老客人：帶入上次的姓名與信箱
      if (!rp || rpDone) rp = newRepair();
      if (!rp.phone) rp.phone = q.replace(/[\s-]/g, '');
      if (!rp.customer && last.customer) rp.customer = last.customer;
      if (!rp.email && last.email) rp.email = last.email;
      location.hash = '#repair/new';
    };
  }
  $$('[data-rid]').forEach(tr => tr.onclick = () => repairDrawer(repairs.find(o => o.id === tr.dataset.rid)));
  drawOldRep();
}

/* ---------- 舊系統（WEB ERP）維修保固：只能查看 ---------- */
let oldRep = { key: '', rows: [], total: 0, busy: false, err: '' }, oldHist = { key: '', rows: [] };
const oldQOk = q => { const k = String(q || '').replace(/[\s-]/g, ''); return k.length >= 4 || (k.length >= 2 && /[\u4e00-\u9fff]/.test(k)); };
const oldW = o => o.warrantyEnd ? (localDay() <= o.warrantyEnd ? { on: true, text: `保固中（推算至 ${o.warrantyEnd}）` } : { on: false, text: `已過保（推算 ${o.warrantyEnd} 到期）` })
  : o.kind === '保護貼' ? { on: false, text: '保護貼保固紀錄' } : { on: false, text: o.kind === '早期維修' ? '已過保' : '無保固資料' };
const oldBadge = o => { const w = oldW(o); return `<span class="pill ${w.on ? 'ok' : 'off'}">${esc(w.text)}</span>`; };
const oldText = o => o.work || o.issue || '沒有填寫內容';
/** 維修單搜尋時，一起查舊系統 */
const oldSearch = typeDelay(async q => {
  if (oldRep.key !== q) return;
  try { const r = await api('oldRepairs', { q }); if (oldRep.key !== q) return; Object.assign(oldRep, { rows: r.rows, total: r.total, busy: false, err: '' }); }
  catch (e) { if (oldRep.key !== q) return; if (e.auth) return start(); Object.assign(oldRep, { rows: [], total: 0, busy: false, err: e.message }); }
  drawOldRep();
}, 500);
function drawOldRep() {
  const box = $('#rpOld'); if (!box) return;
  const q = rpQuery.trim();
  if (!oldQOk(q)) { oldRep.key = ''; box.innerHTML = ''; return; }
  if (oldRep.key !== q) { oldRep = { key: q, rows: [], total: 0, busy: true, err: '' }; oldSearch(q); }
  box.innerHTML = oldRep.busy ? '<p class="small muted" style="margin:14px 4px">正在查舊系統的維修紀錄…</p>'
    : oldRep.err ? `<p class="small muted" style="margin:14px 4px">舊系統紀錄查詢失敗：${esc(oldRep.err)}</p>`
      : !oldRep.total ? '<p class="small muted" style="margin:14px 4px">舊系統也沒有符合的紀錄</p>'
        : `<h3 style="margin:20px 4px 4px">舊系統維修紀錄</h3><p class="small muted" style="margin:0 4px 8px">找到 ${oldRep.total} 筆${oldRep.total > oldRep.rows.length ? `，顯示最近 ${oldRep.rows.length} 筆，請輸入更完整的序號或電話` : ''}。只能查看，保固是用送修日期推算的。</p>
        <table class="table"><thead><tr><th>舊單號</th><th>客戶</th><th>機型／處理方式</th><th>保固</th></tr></thead><tbody>
        ${oldRep.rows.map((o, i) => `<tr data-old="${i}"><td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.date)}</div></td><td>${esc(o.customer || '—')}<div class="sub num">${esc(o.phone)}</div></td>
          <td><b>${esc(o.model || '—')}</b>${o.serial ? `<div class="sub num">${esc(o.serial)}</div>` : ''}<div class="sub">${esc(oldText(o))}</div></td><td><span class="pill off">舊系統</span> ${oldBadge(o)}</td></tr>`).join('')}</tbody></table>`;
  $$('[data-old]', box).forEach(tr => tr.onclick = () => oldDrawer(oldRep.rows[+tr.dataset.old]));
}
function oldDrawer(o) {
  const d = $('#drawer');
  d.innerHTML = `<div class="d-head"><b class="num">${esc(o.id)}</b><span class="pill off">舊系統</span><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card" style="text-align:center">${oldBadge(o)}</div>
      <div class="card"><h3>舊系統維修紀錄</h3><dl class="kv"><dt>送修日期</dt><dd>${esc(o.date)}</dd><dt>門市</dt><dd>${esc(o.store || '—')}</dd>
        <dt>客戶</dt><dd>${esc(o.customer || '—')}</dd><dt>電話</dt><dd class="num">${o.phone ? `<a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : '—'}</dd>
        <dt>機型</dt><dd>${esc(o.model || '—')}</dd><dt>IMEI／序號</dt><dd class="num">${esc(o.serial || '—')}</dd>
        <dt>故障</dt><dd>${esc(o.issue || '—')}</dd><dt>處理方式</dt><dd>${esc(o.work || '—')}</dd>
        ${numv(o.amount) ? `<dt>金額</dt><dd class="num">NT$ ${money(o.amount)}</dd>` : ''}
        ${o.warrantyEnd ? `<dt>保固</dt><dd>${esc(o.kind)}，${esc(o.days)} 天，推算到 ${esc(o.warrantyEnd)}</dd>` : ''}</dl>
        <p class="small muted" style="margin:12px 0 0">從 WEB ERP 搬過來，只能查看。舊系統沒有記到期日，保固是從送修日期推算的，請以當時的單據為準。</p></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
}
/** 新增維修單輸入序號／電話時，查舊系統有沒有紀錄 */
const oldHistLoad = typeDelay(async key => {
  if (oldHist.key !== key || !rp) return;
  try { const r = await api('oldRepairs', { serial: rp.serial, phone: rp.phone }); if (oldHist.key !== key) return; oldHist.rows = r.rows; } catch (e) { return; } // 查不到不影響開單
  if ($('#rpHist') && rp) { $('#rpHist').innerHTML = rpHistoryHTML(); bindRpHist(); }
}, 700);
function oldHistRows() {
  const sn = normSn(rp.serial), ph = normPhone(rp.phone), key = (sn.length >= 6 ? sn : '') + '|' + (ph.length >= 8 ? ph : '');
  if (key === '|') { oldHist = { key: '', rows: [] }; return []; }
  if (oldHist.key !== key) { oldHist = { key, rows: [] }; oldHistLoad(key); }
  return oldHist.rows;
}
function bindRpHist() {
  $$('#rpHist [data-rid]').forEach(r => r.onclick = () => repairDrawer(repairs.find(o => o.id === r.dataset.rid)));
  $$('#rpHist [data-oldh]').forEach(r => r.onclick = () => oldDrawer(oldHist.rows[+r.dataset.oldh]));
}

/* ---------- 新增維修單 ---------- */
const newRepair = () => ({ requestId: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random(), customer: '', phone: '', email: '',
  category: '手機', model: '', capacity: '', color: '', serial: '', issue: '', condition: '', photos: [],
  items: [{ name: '', amount: '', warranty: REPAIR_WARRANTY_DEFAULT }], paid: '未付款', inspect: false, inspectFee: '', promise: '', note: '', agreed: false, dropSign: '', _m: {} });
const INSPECT_NOTE = '如之後確認後維修報價，則不收取檢測費';
/** 列表、紀錄上的項目文字 */
const rpItemText = o => o.items.map(x => x.name).join('、') || (o.inspect ? '檢測後另行報價' : o.issue);
async function repairForm() {
  await ensureRepairPrices();
  if (!rp) rp = newRepair();
  rpDone = null;
  if (!repairs.length) { try { await loadRepairs(); } catch (e) { /* 查不到歷史紀錄不影響登記 */ } }
  drawRepairForm();
}
function rpHistory() {
  const sn = normSn(rp.serial), ph = normPhone(rp.phone);
  if (sn.length < 6 && ph.length < 8) return [];
  return repairs.filter(o => (sn.length >= 6 && normSn(o.serial) === sn) || (ph.length >= 8 && normPhone(o.phone) === ph));
}
function rpHistoryHTML() {
  const h = rpHistory(), old = oldHistRows();
  if (!h.length && !old.length) return '';
  const inW = [...h.filter(o => (warrantyOf(o) || {}).on), ...old.filter(o => oldW(o).on)];
  return `<div class="card rp-hist ${inW.length ? 'warn' : ''}"><b>${inW.length ? '⚠️ 這台／這位客人有保固中的維修紀錄' : '📋 找到過去的維修紀錄'}</b>
    ${h.slice(0, 5).map(o => `<div class="rp-hrow" data-rid="${esc(o.id)}"><span class="num">${esc(o.id)}</span> ${esc(rpDev(o))}・${esc(rpItemText(o))} ${rpBadge(o)} ${wBadge(o)}</div>`).join('')}
    ${old.slice(0, 5).map((o, i) => `<div class="rp-hrow" data-oldh="${i}"><span class="num">${esc(o.date)}</span> ${esc(o.model)}・${esc(oldText(o))} <span class="pill off">舊系統</span> ${oldBadge(o)}</div>`).join('')}
    ${inW.length ? '<p class="small" style="margin:6px 0 0">如果是同一個項目再故障，請確認是否屬於保固範圍。</p>' : ''}</div>`;
}
function rpTotal() { return rp.items.reduce((t, x) => t + numv(x.amount), 0); }
function drawRepairForm() {
  const keepY = window.scrollY, same = drawRepairForm._rp === rp;
  const chipToggle = (key, list) => `<div class="chips small-chips">${list.map(n => `<button type="button" class="chip-btn" data-add-${key}="${esc(n)}">${esc(n)}</button>`).join('')}</div>`;
  app.innerHTML = `${pagesNav('repair/new')}<div class="in-wrap">
    <div class="card"><h3>客戶</h3>
      <div class="grid2">
        <label class="field"><span>姓名 *</span><input class="input" data-r="customer" value="${esc(rp.customer)}" autocomplete="off"></label>
        <label class="field"><span>電話 *</span><input class="input num" data-r="phone" value="${esc(rp.phone)}" type="tel" inputmode="tel" placeholder="09xxxxxxxx"></label>
      </div>
      <label class="field"><span>電子信箱</span><input class="input" data-r="email" value="${esc(rp.email)}" type="email" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="選填，填寫後收件、完修、取件都會自動寄信通知"></label>
    </div>
    <div id="rpHist">${rpHistoryHTML()}</div>
    <div class="card"><h3>裝置</h3>
      <div class="chips" style="margin-bottom:10px">${Object.keys(IN_CATS).map(c => `<label class="chip"><input type="radio" name="rpcat" data-rcat value="${c}" ${rp.category === c ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div>
      <div class="grid2">
        ${repairModelsOf(rp.category).length ? pickField('型號 *', 'data-rf="model"', rp.model, repairModelsOf(rp.category), rp._m.model, '輸入完整型號') : `<label class="field"><span>型號 *</span><input class="input" data-rf="model" value="${esc(rp.model)}" placeholder="例：AirPods Pro 2、Switch"></label>`}
        ${['筆電', '平板'].includes(rp.category) ? '' : pickField('容量／規格', 'data-rf="capacity"', rp.capacity, IN_CAPS, rp._m.capacity)}
        ${pickField('顏色', 'data-rf="color"', rp.color, ['手機', '平板', '筆電'].includes(rp.category) ? colorsFor(rp.model) : IN_COLORS, rp._m.color)}
      </div>
      <div id="rpMac"></div>
      <div class="field"><span style="display:flex;justify-content:space-between;align-items:center">IMEI／序號
        <button type="button" class="link" style="font-size:15px;padding:6px 0" id="rpScan">📷 掃描自動辨識</button></span>
        <input class="input num" data-r="serial" value="${esc(rp.serial)}" autocomplete="off" spellcheck="false" aria-label="IMEI／序號"></div>
    </div>
    <div class="card"><h3>故障與外觀</h3>
      <div class="field"><span>故障描述 *</span>${chipToggle('issue', REPAIR_ISSUES)}
        <textarea class="input" data-r="issue" style="margin-top:8px" placeholder="客人描述的狀況">${esc(rp.issue)}</textarea></div>
      <div class="field"><span>外觀與附帶配件</span>${chipToggle('cond', REPAIR_COND)}
        <textarea class="input" data-r="condition" style="margin-top:8px" placeholder="收件時的外觀狀況、附帶的配件">${esc(rp.condition)}</textarea></div>
      <div class="field"><span>收件照片（最多 8 張）</span>
        <div class="ph-grid">${rp.photos.map((p, j) => `<div class="ph"><img src="${p}" alt="收件照片"><button class="ph-del" data-rdelph="${j}" aria-label="刪除">✕</button></div>`).join('')}
          ${rp.photos.length < 8 ? `<label class="ph-add">📷 拍照<input type="file" accept="image/*" capture="environment" hidden data-rph></label><label class="ph-add">＋ 相簿<input type="file" accept="image/*" multiple hidden data-rph></label>` : ''}</div></div>
    </div>
    <div class="card"><h3>維修項目與報價</h3>
      <p class="small muted" style="margin:-4px 0 10px">${priceListOf(rp.category, rp.model).length ? `已載入 ${esc(rp.model)} 的官網維修價目，選項目會自動帶入價格` : '先選型號會自動帶入官網價目；不確定的話可以先留空，檢測後再補'}</p>
      <label class="check rp-inspect"><input type="checkbox" id="rpInspect" ${rp.inspect ? 'checked' : ''}> <b>檢測後再另行報價</b></label>
      ${rp.inspect ? `<div class="rp-inspect-box">
        <label class="field" style="margin:0"><span>檢測費（NT$）</span><input class="input num" data-r="inspectFee" inputmode="numeric" value="${esc(rp.inspectFee)}" placeholder="0"></label>
        <p class="small" style="margin:6px 0 0;color:#8a5300">※ ${INSPECT_NOTE}</p></div>
        <p class="small muted" style="margin:10px 0 6px">已知的維修項目可以先填（選填）：</p>` : ''}
      ${rpItemsEditor(rp.items, 'f', priceListOf(rp.category, rp.model))}
      <div class="field" style="margin-top:12px"><span>預計完成</span><div class="chips">${REPAIR_PROMISE.map(p => `<label class="chip"><input type="radio" name="rppro" data-rpro value="${p}" ${rp.promise === p ? 'checked' : ''}><span>${p}</span></label>`).join('')}</div></div>
      <div class="field"><span>客戶付款</span>${paidChips('rppaid', rp.paid || '未付款')}</div>
      <div class="field"><span>內部備註</span>${chipToggle('note', REPAIR_NOTES)}<input class="input" data-r="note" value="${esc(rp.note)}" style="margin-top:8px" placeholder="例：螢幕密碼已告知、零件待訂"></div>
    </div>
    <div class="card"><h3>維修條款</h3><ol class="terms-ol">${REPAIR_TERMS.map(([h, b]) => `<li><b>${esc(h)}</b>${esc(b)}</li>`).join('')}</ol>
      <label class="check must ${rp.agreed ? 'done' : ''}"><input type="checkbox" id="rpAgree" ${rp.agreed ? 'checked' : ''}> 客人已確認故障描述、報價與上述條款，並以電子方式簽署 *</label></div>
    <div class="card"><h3>送修簽名</h3>
      <div style="display:flex;justify-content:space-between;align-items:center"><b>客人簽名（請客人在框內簽名）</b><button type="button" class="link" id="rpClear" style="font-size:14px">清除重簽</button></div>
      <div class="sig-wrap"><canvas class="sig-pad sig-big" id="rpSign" width="1200" height="480"></canvas><div class="sig-scroll" aria-hidden="true"></div></div>
      <p class="small muted" style="margin:10px 0 0">收件人員：<b style="color:var(--ink)">${esc(me.name)}</b></p></div>
    <div class="in-foot"><span class="err" id="rpErr" style="flex:1;margin:0"></span>
      <a class="btn btn-ghost" href="#repair">取消</a><button class="btn btn-dark" id="rpSubmit">建立維修單</button></div>
  </div>`;
  bindRepairForm();
  window.scrollTo(0, same ? keepY : 0);
  drawRepairForm._rp = rp;
}
/** 維修項目編輯（新增表單 f／抽屜 d 共用） */
function rpItemsEditor(items, ns, prices = []) {
  const names = prices.length ? [...prices.map(p => p[0]), ...REPAIR_EXTRA.filter(n => !prices.some(p => p[0] === n))] : REPAIR_ITEMS;
  const priceOf = n => (prices.find(p => p[0] === n) || [])[1];
  return `<div data-items="${ns}">${items.map((x, j) => { const manual = x._other || (x.name && !names.includes(x.name)); return `<div class="rp-item">
      <div class="ded-reason"><select class="input" data-iname="${j}"><option value="" ${!x.name && !manual ? 'selected' : ''}>選擇維修項目</option>
        ${names.map(n => `<option value="${esc(n)}" data-price="${priceOf(n) ?? ''}" ${!manual && x.name === n ? 'selected' : ''}>${esc(n)}${priceOf(n) != null ? '・NT$ ' + money(priceOf(n)) : ''}</option>`).join('')}<option value="${IN_OTHER}" ${manual ? 'selected' : ''}>其他（手動輸入）</option></select>
        <input class="input" data-iother="${j}" value="${esc(manual ? x.name : '')}" placeholder="輸入維修項目" ${manual ? '' : 'hidden'}></div>
      <input class="input num" data-iamt="${j}" inputmode="numeric" value="${esc(x.amount)}" placeholder="金額">
      <select class="input" data-iw="${j}">${REPAIR_WARRANTY.map(([d, l]) => `<option value="${d}" ${Number(x.warranty) === d ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button type="button" class="ph-del static" data-idel="${j}" aria-label="刪除">✕</button></div>`; }).join('')}
    <button type="button" class="link" data-iadd>＋ 新增維修項目</button>
    <div class="price-row sub"><span>報價合計</span><b class="num" data-itotal>NT$ ${money(items.reduce((t, x) => t + numv(x.amount), 0))}</b></div></div>`;
}
function bindItemsEditor(root, items, redraw) {
  const total = () => { const t = $('[data-itotal]', root); if (t) t.textContent = 'NT$ ' + money(items.reduce((s, x) => s + numv(x.amount), 0)); };
  $$('[data-iname]', root).forEach(el => el.onchange = () => {
    const x = items[+el.dataset.iname], inp = $(`[data-iother="${el.dataset.iname}"]`, root);
    x._other = el.value === IN_OTHER; x.name = x._other ? inp.value.trim() : el.value; inp.hidden = !x._other;
    const p = el.selectedOptions[0]?.dataset.price, amt = $(`[data-iamt="${el.dataset.iname}"]`, root);
    if (!x._other && p) { x.amount = p; amt.value = p; total(); } // 官網價目自動帶入
    if (x._other) inp.focus({ preventScroll: true }); else amt.focus({ preventScroll: true });
  });
  $$('[data-iother]', root).forEach(el => el.oninput = () => { items[+el.dataset.iother].name = el.value.trim(); });
  $$('[data-iamt]', root).forEach(el => el.oninput = () => { items[+el.dataset.iamt].amount = el.value; total(); });
  $$('[data-iw]', root).forEach(el => el.onchange = () => { items[+el.dataset.iw].warranty = Number(el.value); });
  $$('[data-idel]', root).forEach(b => b.onclick = () => { items.splice(+b.dataset.idel, 1); redraw(); });
  $('[data-iadd]', root).onclick = () => { items.push({ name: '', amount: '', warranty: REPAIR_WARRANTY_DEFAULT }); redraw(); $$('[data-iname]', root.isConnected ? root : document).pop()?.focus({ preventScroll: true }); };
}
const cleanItems = items => items.filter(x => (x.name || '').trim()).map(x => ({ name: x.name.trim(), amount: numv(x.amount), warranty: Number(x.warranty) || 0 }));
function bindRepairForm() {
  const err = (m, el) => {
    $('#rpErr').textContent = m || '';
    if (!m || el === false) return;
    toast('⚠️ ' + m); // 底部小字在平板上不明顯：跳提示，並捲到要補的欄位
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('need-fix'); void el.offsetWidth; el.classList.add('need-fix'); }
  };
  $$('[data-r]').forEach(el => el.oninput = () => {
    rp[el.dataset.r] = el.value;
    if (el.dataset.r === 'serial' || el.dataset.r === 'phone') { $('#rpHist').innerHTML = rpHistoryHTML(); bindRpHist(); }
  });
  bindRpHist();
  $$('[data-rcat]').forEach(r => r.onchange = () => { rp.category = r.value; rp.model = ''; rp.capacity = ''; rp.color = ''; rp._m = {}; drawRepairForm(); });
  $$('select[data-pick][data-rf]').forEach(el => el.onchange = () => {
    const f = el.dataset.rf, other = el.value === IN_OTHER;
    rp._m[f] = other; rp[f] = other ? '' : el.value;
    if (f === 'model' && rp.category === '筆電') macModel(rp);
    if (other || f === 'model') { drawRepairForm(); if (other) $(`input[data-rf="${f}"][data-manual]`)?.focus(); }
  });
  $$('input[data-rf]').forEach(el => el.oninput = () => { rp[el.dataset.rf] = el.value; });
  macBox($('#rpMac'), rp, 'rp'); tabBox($('#rpMac'), rp, 'rp'); // 筆電：處理器等規格；平板：容量與 Wi-Fi／LTE（選填）
  $('#rpScan').onclick = () => scanDevice(rp, () => drawRepairForm());
  const addText = (key, field) => $$(`[data-add-${key}]`).forEach(b => b.onclick = () => {
    const v = b.getAttribute(`data-add-${key}`);
    if (!rp[field].includes(v)) rp[field] = (rp[field] ? rp[field] + '、' : '') + v;
    $(`[data-r="${field}"]`).value = rp[field];
  });
  addText('issue', 'issue'); addText('cond', 'condition'); addText('note', 'note');
  $$('[data-rdelph]').forEach(b => b.onclick = () => { rp.photos.splice(+b.dataset.rdelph, 1); drawRepairForm(); });
  $$('[data-rph]').forEach(inp => inp.onchange = async () => {
    const files = [...inp.files].slice(0, 8 - rp.photos.length);
    err('處理照片中…', false);
    for (const f of files) { try { const u = await resizeImage(f, 1280, 0.8); rp.photos.push(u); stagePhoto(u); } catch (e) { toast(e.message); } }
    err(); drawRepairForm();
  });
  bindItemsEditor($('[data-items="f"]'), rp.items, drawRepairForm);
  $$('[data-rpro]').forEach(r => r.onchange = () => { rp.promise = r.value; });
  $$('input[name=rppaid]').forEach(r => r.onchange = () => { rp.paid = r.value; });
  $('#rpAgree').onchange = e => { rp.agreed = e.target.checked; };
  $('#rpInspect').onchange = e => { rp.inspect = e.target.checked; rp.inspectFee = rp.inspect ? (rp.inspectFee || '0') : ''; drawRepairForm(); };
  sigPad($('#rpSign'), rp.dropSign, v => { rp.dropSign = v; });
  $('#rpClear').onclick = () => { rp.dropSign = ''; drawRepairForm(); };
  $('#rpSubmit').onclick = () => submitRepair(err);
}
async function submitRepair(err) {
  if (rpBusy) return;
  const at = sel => $(sel)?.closest('.field, label, .card') || $(sel);
  if (!rp.customer.trim()) return err('請填寫客戶姓名', at('[data-r=customer]'));
  if (!/^0\d{8,9}$/.test(normPhone(rp.phone))) return err('請填寫正確的聯絡電話', at('[data-r=phone]'));
  if (rp.email.trim() && !IN_EMAIL_RE.test(rp.email.trim())) return err('電子信箱格式不正確，不寄送請留空', at('[data-r=email]'));
  if (!rp.model.trim()) return err('請填寫型號', at('[data-rf=model]'));
  if (!rp.issue.trim()) return err('請填寫故障描述', at('[data-r=issue]'));
  if (rp.items.some(x => x.name && String(x.amount).trim() === '')) return err('請填寫維修項目的金額（免費請填 0）', at('[data-items="f"]'));
  if (!rp.agreed) return err('請客人確認維修條款', at('#rpAgree'));
  if (!rp.dropSign) return err('請客人完成送修簽名', $('#rpSign'));
  rpBusy = true;
  const btn = $('#rpSubmit'); btn.disabled = true; btn.textContent = '上傳中，請勿關閉…';
  try {
    const { _m, items, ...data } = rp;
    data.inspectFee = rp.inspect ? numv(rp.inspectFee) : 0;
    rp.dropSign = data.dropSign = await trimSign(rp.dropSign);
    const r = await api('repairCreate', { ...data, photos: await stagedList(rp.photos), phone: normPhone(rp.phone), email: rp.email.trim(), items: cleanItems(items) });
    photoCache[r.repair.dropSign] = rp.dropSign;
    r.repair.photos.forEach((id, j) => { if (rp.photos[j]) photoCache[id] = rp.photos[j]; });
    repairs.unshift(r.repair); rpDone = r.repair; rp = null;
    drawRepairDone();
  } catch (e) {
    if (e.auth) return start();
    err(e.message); btn.disabled = false; btn.textContent = '建立維修單';
  } finally { rpBusy = false; }
}
function drawRepairDone() {
  const o = rpDone;
  app.innerHTML = `${pagesNav('repair/new')}<div class="card staff-login rise" style="text-align:center">
    <div style="font-size:44px">🔧</div><h2 class="card-title">維修單已建立</h2>
    <p class="num" style="font-size:22px;margin:6px 0">${esc(o.id)}</p>
    <p class="muted">${esc(o.customer)}・${esc(rpDev(o))}${o.quote ? `・報價 NT$ ${money(o.quote)}` : ''}</p>
    ${o.email ? (l => `<p class="small" style="color:${/寄送失敗/.test(l) ? 'var(--danger, #c9372c)' : 'var(--ok, #1a7f37)'}">${/寄送失敗/.test(l) ? '⚠️ 維修單寄送失敗，可在維修單按「✉️ 重寄收件信」' : /已寄送/.test(l) ? '✉️ 維修單已寄到 ' + esc(o.email) : '✉️ 維修單約 1 分鐘內會自動寄到 ' + esc(o.email)}</p>`)(String(o.mailLog || '').split('\n')[0]) : ''}
    <div style="display:grid;gap:10px;margin-top:18px">
      <button class="btn btn-dark btn-block" data-rpdf="drop">📄 檢視送修單（分享／列印）</button>
      <button class="btn btn-ghost btn-block" id="rpNext">＋ 下一位客人</button>
      <a class="btn btn-ghost btn-block" href="#repair">回維修列表</a></div></div>`;
  $('[data-rpdf]').onclick = () => rpPreview(o, 'drop');
  $('#rpNext').onclick = () => { rp = null; repairForm(); };
}

/** 維修單畫面（送修單／取件單）：先顯示單據，下方再分享／存 PDF、列印 */
function repairDocHTML(o, kind) {
  const pick = kind === 'pickup';
  const tail = (v, n) => v ? '*'.repeat(Math.max(0, v.length - n)) + v.slice(-n) : '', nt0 = v => money(String(v || 0)); // 0 元也要印 0，不要印成「-」
  return `<div id="report" class="receipt">
    <div class="rc-head"><div><div class="small muted">${esc(REPAIR_ENTITY)}</div><h2>${pick ? '維修取件單（保固憑證）' : '維修送修單'}</h2></div>
      <div style="text-align:right"><b class="num">${esc(o.id)}</b><div class="small">客戶聯</div></div></div>
    <table class="rc-meta">
      <tr><th>送修日期</th><td>${esc(o.createdAt)}</td><th>收件人員</th><td>${esc(o.staff)}</td></tr>
      <tr><th>客戶</th><td>${esc(o.customer)}</td><th>電話</th><td class="num">${esc(tail(o.phone, 3))}</td></tr>
      <tr><th>機型</th><td>${esc(rpDev(o))}</td><th>IMEI／序號</th><td class="num">${esc(o.serial || '—')}</td></tr>
      <tr><th>故障描述</th><td colspan="3">${esc(o.issue)}</td></tr>
      <tr><th>外觀與配件</th><td colspan="3">${esc(o.condition || '—')}</td></tr>
      ${pick ? `<tr><th>取件日期</th><td>${esc(o.pickupAt)}</td><th>保固到期</th><td><b>${esc(o.warrantyEnd || '無保固')}</b></td></tr>`
        : `<tr><th>預計完成</th><td colspan="3">${esc(o.promise || '檢測後通知')}</td></tr>`}</table>
    <table class="rc-items"><thead><tr><th>#</th><th>維修項目</th><th>保固</th><th style="text-align:right">金額</th></tr></thead><tbody>
      ${o.inspect ? `<tr><td colspan="4" style="background:#fff8ec"><b>檢測後另行報價</b>　檢測費 NT$ ${money(String(o.inspectFee || 0))}<div class="small" style="color:#8a5300">※ ${INSPECT_NOTE}</div></td></tr>` : ''}
      ${o.items.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.name)}</td><td>${x.warranty ? x.warranty + ' 天' : '無'}</td><td class="num" style="text-align:right">NT$ ${money(x.amount)}</td></tr>`).join('')}
      ${!o.items.length && !o.inspect ? '<tr><td colspan="4">檢測後報價</td></tr>' : ''}
      <tr class="rc-total"><td colspan="3">${pick ? '實收金額' : (o.items.length || !o.inspect ? '報價合計' : '檢測費（確認維修報價則不收取）')}</td>
        <td class="num" style="text-align:right">NT$ ${nt0(pick ? o.fee : (o.items.length || !o.inspect ? o.quote : o.inspectFee))}${pick && o.payment ? '（' + esc(o.payment) + '）' : ''}</td></tr></tbody></table>
    <ol class="terms-ol small">${REPAIR_TERMS.map(([h, b]) => `<li><b>${esc(h)}</b>　${esc(b)}</li>`).join('')}</ol>
    <p class="small">✓ 客人已確認故障描述、報價與上述維修條款（${esc(o.terms || '')}）</p>
    <div class="rc-sign ${pick ? '' : 'rc-sign-drop'}"><div><img data-photo="${esc(o.dropSign)}" alt="送修簽名"><span>送修簽名 ${esc(o.customer)}</span></div>
      <div>${pick ? `<img data-photo="${esc(o.pickSign)}" alt="取件簽名"><span>取件簽名 ${esc(o.customer)}</span>` : `<div class="rc-staff-sm">${esc(o.staff)}</div><span class="rc-staff-lbl">收件人員</span>`}</div></div>
  </div>`;
}
function rpPreview(o, kind) {
  const w = document.createElement('div'); w.className = 'lightbox prev';
  w.innerHTML = `<div class="prev-box">${repairDocHTML(o, kind)}
    <div class="no-print prev-bar">
      <button class="btn" style="flex:1;background:#fff;color:#111;min-width:180px" data-pdf disabled>📄 PDF 準備中…</button>
      ${canPrint() ? '<button class="btn" style="background:#fff;color:#111" data-print>🖨 列印</button>' : ''}
      <button class="btn" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)" data-close>關閉</button></div>
    <p class="no-print small" style="color:rgba(255,255,255,.75);margin:8px 0 0;text-align:center">在平板上按「分享」會打開分享選單，可選「列印」「儲存到檔案」「AirDrop」或「郵件」</p></div>`;
  document.body.appendChild(w);
  w.onclick = e => { if (e.target === w || e.target.dataset.close !== undefined) w.remove(); };
  const pr = $('[data-print]', w);
  if (pr) pr.onclick = () => printOnePage($('#report', w));
  pdfCacheClear(o.id); // 維修單內容常變動（進度、項目、取件），每次開都重新產生
  bindPdfButton($('[data-pdf]', w), 'repairPdf', { id: o.id, kind }, '📤 分享／列印／存 PDF');
  loadPhotos(w).then(() => trimSignImgs(w));
}

/* ---------- 檢測後報價：填檢測結果與報價項目 → 報價待確認（可寄信給客人） ---------- */
function quoteDialog(o, ed, save) {
  const items = ed.items.length ? ed.items : [{ name: '', amount: '', warranty: REPAIR_WARRANTY_DEFAULT }];
  let result = o.inspectResult || '', mail = !!o.email;
  const w = document.createElement('div');
  w.className = 'ask-wrap';
  const draw = () => {
    const keep = $('.ask-box', w)?.scrollTop || 0;
    w.innerHTML = `<div class="ask-box quote-box" role="dialog" aria-modal="true">
      <h3 style="margin:0 0 4px">🔍 檢測後報價</h3><p class="small muted" style="margin:0 0 12px;text-align:left">${esc(o.id)}・${esc(rpDev(o))}・故障：${esc(o.issue)}</p>
      <div class="field" data-presets style="text-align:left"><span>檢測結果 * <small class="muted" style="font-weight:400">按一下帶入，再按一下移除；也可以自己改</small></span>${presetHTML(QUOTE_PRESETS, result)}
        <textarea class="input" id="qResult" rows="4" maxlength="600" aria-label="檢測結果" placeholder="例：主機板充電 IC 損壞，螢幕正常；電池健康度 72% 建議更換">${esc(result)}</textarea></div>
      <div class="field" style="text-align:left"><span>維修報價 *</span>${rpItemsEditor(items, 'q', priceListOf(o.category, o.model))}</div>
      ${o.inspect ? `<p class="small" style="margin:0 0 8px;text-align:left;color:#8a5300">送修時選「檢測後另行報價」：客人同意維修就不收檢測費；不維修取回時收檢測費 NT$ ${money(String(o.inspectFee || 0))}</p>` : ''}
      ${o.email ? `<label class="check" style="text-align:left"><input type="checkbox" id="qMail" ${mail ? 'checked' : ''}> 寄檢測結果與報價給客人（${esc(o.email)}）</label>` : '<p class="small muted" style="margin:0 0 8px;text-align:left">客人沒有留信箱，請電話告知報價。</p>'}
      <p class="err" id="qErr" style="text-align:left"></p>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-v="0">返回</button><button type="button" class="btn btn-dark" data-v="1">送出報價</button></div></div>`;
    $('.ask-box', w).scrollTop = keep;
    $('#qResult', w).oninput = e => { result = e.target.value; };
    if ($('#qMail', w)) $('#qMail', w).onchange = e => { mail = e.target.checked; };
    bindItemsEditor($('[data-items="q"]', w), items, draw);
  };
  const qerr = m => { $('#qErr', w).textContent = m || ''; };
  w.onclick = async e => {
    const v = e.target.dataset && e.target.dataset.v;
    if (e.target === w || v === '0') { w.remove(); return; }
    if (v !== '1') return;
    if (!result.trim()) { qerr('請填寫檢測結果'); $('#qResult', w).focus(); return; }
    const list = cleanItems(items);
    if (!list.length) return qerr('請至少填一個維修報價項目');
    if (items.some(x => x.name && String(x.amount).trim() === '')) return qerr('請填寫每個項目的金額（免費請填 0）');
    e.target.disabled = true; e.target.textContent = '送出中…';
    ed.items.splice(0, ed.items.length, ...items.filter(x => (x.name || '').trim()));
    try {
      const n = await save({ status: '報價待確認', inspectResult: result.trim(), mailQuote: mail });
      if (n) { w.remove(); toast(mail && o.email ? '已送出報價，並寄信給客人' : '已送出報價，請通知客人確認'); repairDrawer(n); refreshRepairList(); }
      else { e.target.disabled = false; e.target.textContent = '送出報價'; }
    } catch (x) { if (x.auth) return start(); qerr(x.message); e.target.disabled = false; e.target.textContent = '送出報價'; }
  };
  draw();
  document.body.appendChild(w);
  $('#qResult', w).focus();
}

/* ---------- 維修單明細（進度、項目、零件、取件） ---------- */
/** 進度：步驟條＋一個主要按鈕（下一步），其他操作收在「其他操作」裡，避免誤按 */
function rpProgressHTML(o, can) {
  const steps = ['待維修', '維修中', '待取件', '已取件'];
  const side = ['無法維修', '已取消'].includes(o.status);
  const quoting = o.status === '報價待確認';
  const cur = side ? (o.status === '無法維修' ? 2 : -1) : quoting ? 1 : steps.indexOf(o.status);
  const bar = `<div class="rp-steps">${steps.map((s, i) => `<div class="${i < cur ? 'done' : i === cur ? 'on' : ''}"><i>${i < cur ? '✓' : i + 1}</i><span>${i === 2 && o.status === '無法維修' ? '無法維修' : i === 1 && quoting ? '報價待確認' : s}</span></div>`).join('')}</div>
    ${o.inspectResult ? `<div class="rp-quote"><b>🔍 檢測結果</b>${o.quoteAt ? `<span class="small muted">・報價 ${esc(o.quoteAt)}</span>` : ''}<div style="white-space:pre-wrap">${esc(o.inspectResult)}</div>
      ${o.quote ? `<div class="small">維修報價 <b class="num">NT$ ${money(o.quote)}</b>${o.quoteReply ? `・客人回覆：${esc(o.quoteReply)}` : quoting ? '・<span style="color:#8a5300">等待客人回覆</span>' : ''}</div>` : ''}</div>` : ''}
    ${o.status === '已取消' ? '<p class="small" style="color:var(--red, #e5484d);margin:8px 0 0;text-align:center">此維修單已取消</p>' : ''}`;
  if (!can || ['已取件', '已取消'].includes(o.status)) return `<div class="card"><h3>維修進度</h3>${bar}</div>`;
  const next = { '待維修': ['維修中', '🔧 開始維修'], '維修中': ['待取件', `✅ 維修完成，通知取件${o.email ? '（寄信）' : ''}`], '報價待確認': ['維修中', '👍 客人同意報價，開始維修'] }[o.status];
  const back = { '維修中': '待維修', '待取件': '維修中', '無法維修': '維修中' }[o.status];
  const others = [
    o.status === '維修中' && ['報價待確認', '🔍 檢測後報價'],
    quoting && ['報價待確認', '✏️ 修改檢測結果／報價'],
    o.status !== '無法維修' && o.status !== '待取件' && ['無法維修', quoting ? `客人不維修，改為「無法維修」${o.email ? '（寄信）' : ''}` : `改為「無法維修」${o.email ? '（寄信）' : ''}`],
    back && [back, `退回「${back}」`],
    ['已取消', '取消維修單'],
  ].filter(Boolean);
  return `<div class="card"><h3>維修進度</h3>${bar}
    ${next ? `<button class="btn btn-dark btn-block rp-next" data-st="${next[0]}">${next[1]}</button>`
      : `<p class="small muted" style="margin:12px 0 0;text-align:center">${o.status === '待取件' ? '等待客人取件 ↓ 在下方「取件與收款」辦理' : '可在下方「取件與收款」辦理退回裝置'}</p>`}
    <details class="rp-more"><summary>其他操作</summary><div class="rp-more-btns">
      ${others.map(([st, l]) => `<button class="btn btn-ghost btn-sm" data-st="${st}" ${st === '已取消' ? 'style="color:var(--red, #e5484d);border-color:#f3c2c2"' : ''}>${l}</button>`).join('')}</div></details></div>`;
}
/* ---------- 依維修項目建議零件（機型＋項目＋顏色 對零件主檔品名），由維修人員勾選確認才扣庫存 ---------- */
/** iPhone 型號代碼：'13 Pro Max'、'13PM'、'13PRO MAX' → '13PM'；6～8 的 Plus 是 P，14 以後是 PLUS */
const rpPhoneCode = s => {
  let t = String(s).toUpperCase().replace(/IPHONE/g, '').replace(/第\s*(\d)\s*代/g, '$1').replace(/[（）()\s\-]/g, '').replace('PROMAX', 'PM').replace(/^XSMAX$/, 'XSM').replace(/PRO$/, 'P');
  if (/^[678]S?PLUS$/.test(t)) t = t.replace('PLUS', 'P');
  if (t === 'AIR') t = '17AIR'; if (t === 'SE1') t = 'SE';
  return t;
};
const rpPadCode = s => String(s).toUpperCase().replace(/IPAD/g, '').replace(/\(M\d\)|（M\d）|\(A\d+[^)]*\)/g, '').replace(/第\s*一/g, '第1').replace(/第\s*二/g, '第2').replace(/第\s*三/g, '第3').replace(/(\d)\s*TH/g, '$1').replace(/\s20\d\d/, '')
  .replace(/^(.*?PRO.*?)[（(\s]*第\s*(\d)\s*代[)）]?/, '$1#$2').replace(/第\s*1\s*代/, '').replace(/[吋（）()\s\-]/g, '').replace(/^AIR1$/, 'AIR');
/** 維修單機型 → 比對用代碼 */
function rpDevCodes(o) {
  const m = String(o.model || ''), a = m.toUpperCase().match(/A\d{4}/g);
  if (/iPhone/i.test(m)) return { t: 'phone', codes: m.split(/[／/]/).map(rpPhoneCode).filter(Boolean) };
  if (/iPad/i.test(m)) {
    const p = m.replace(/\(.*?\)/g, '').split(/[／/]/), mini = /mini/i.test(p[0]) ? 'MINI' : '';
    return { t: 'pad', codes: p.map((x, i) => i ? mini + rpPadCode(x) : rpPadCode(x)).filter(Boolean) };
  }
  if (/mac/i.test(m) && a) return { t: 'mac', codes: a };
  return null;
}
/** 零件品名 → { t, codes, rest } */
const rpPartCache = new Map();
function rpPartKey(name) {
  if (rpPartCache.has(name)) return rpPartCache.get(name);
  let r = null; const n = String(name).trim(), U = n.toUpperCase();
  const cut = n.search(/-?(?:原廠螢幕|原裝規格|後壓|副廠|國產|單觸控|觸控|液晶|螢幕|BSMI認證電池|電池|單電池|後鏡頭|前鏡頭|尾插|聽筒|喇叭|震動器|開機|音量|HOME|防水膠條|後玻璃|後殼|機殼|背蓋|鐵片背蓋)/i);
  if (/^IMAC|MACBOOK|_A?\d{4}|^MB-|(?:^|[ -])A\d{4}/.test(U)) { const a = (U.match(/(?:^|[^0-9])A?(\d{4})(?!\d)/g) || []).map(x => 'A' + x.replace(/\D/g, '')).filter(x => !/^A20[012]\d$/.test(x)); if (a.length && !/^MB-/.test(U)) r = { t: 'mac', codes: a, rest: n }; }
  else if (cut > 0 && /^(IPAD|MINI\d)/.test(U)) {
    const h = n.slice(0, cut), mini = /mini/i.test(h) ? 'MINI' : '';
    let last = ''; const codes = h.split('/').map((x, i) => { let c = rpPadCode(x); if (i && mini && /^\d$/.test(c)) c = mini + c; return c; });
    if (/PRO11吋1\.2代\/12\.9吋3\.4代/.test(h)) r = { t: 'pad', codes: ['PRO11#1', 'PRO11#2', 'PRO12.9#3', 'PRO12.9#4'], rest: n.slice(cut) };
    else r = { t: 'pad', codes, rest: n.slice(cut) };
  } else if (cut > 0 && /^(IPHONE|IP|I(?=[\dXS])|[67])/.test(U)) {
    let codes = n.slice(0, cut).toUpperCase().replace(/^IPHONE|^IP|^I/, '').split('/').map(rpPhoneCode);
    if (codes.includes('8') && codes.includes('SE')) codes = codes.filter(c => c !== 'SE').concat('SE2'); // 「8/SE」指的是 SE2
    r = { t: 'phone', codes, rest: n.slice(cut) };
  }
  if (r) r.rest = r.rest.replace(/^-/, '');
  rpPartCache.set(name, r); return r;
}
/** 顏色 → 零件品名用的短色名 */
const RP_COLOR = [[/粉|玫瑰/, '粉'], [/原色/, '原色'], [/黑|石墨|午夜|灰/, '黑'], [/白|銀|星光/, '白'], [/沙漠|金(?!屬)/, '金'], [/紫/, '紫'], [/綠|青(?!$)|青色/, '綠'], [/藍|群青/, '藍'], [/黃/, '黃'], [/紅|RED/i, '紅'], [/橘|橙/, '橘']];
const rpShortColor = c => c ? (/群青/.test(c) ? '藍' : (RP_COLOR.find(x => x[0].test(c)) || [])[1] || '') : '';
/** 維修項目 → 要找的零件種類：[品名規則, 顏色要不要對, 是不是耗材] */
function rpKinds(name) {
  const n = String(name || ''), k = [];
  if (!n || /^主機板/.test(n)) return k;
  const seal = [/^防水膠條/, 0, 1];
  if (/螢幕|液晶|觸控(?!板)|單玻璃/.test(n) && !/保護/.test(n)) {
    if (/副廠|國產/.test(n)) k.push([/^(副廠|國產)螢幕/, 0], seal);
    else if (/後壓/.test(n)) k.push([/^後壓螢幕/, 0], seal);
    else if (/原廠零件|(^|[^非])原廠螢幕/.test(n)) k.push([/^原廠螢幕/, 0], seal);
    else k.push([/^(螢幕|原裝規格螢幕|後壓螢幕|螢幕總成|觸控|單觸控|液晶螢幕)|上蓋總成|MAC.*螢幕總成/i, 0], seal);
  }
  if (/電池/.test(n)) k.push([/^(BSMI認證)?電池(?!專用)/, 0], [/^電池專用膠帶/, 0, 1], seal);
  if (/尾插|充電/.test(n)) k.push([/^尾插|充電(板|孔|排線)/, 1], seal);
  if (/後鏡頭玻璃/.test(n)) k.push([/^後鏡頭玻璃/, 0]);
  else if (/後鏡頭|後相機/.test(n)) k.push([/^後鏡頭(?!玻璃)/, 0], seal);
  if (/前鏡頭|前相機|感光/.test(n)) k.push([/^前鏡頭/, 0], seal);
  if (/聽筒/.test(n)) k.push([/^聽筒(?!膜)/, 0], [/^聽筒膜/, 0, 1], seal);
  if (/揚聲器|喇叭|響鈴/.test(n)) k.push([/^喇叭/, 0], seal);
  if (/[振震]動(?!排線)/.test(n)) k.push([/^震動器/, 0], seal);
  if (/開機鍵|開關鍵|按鍵/.test(n)) k.push([/^開機/, 0], seal);
  if (/音量|按鍵/.test(n)) k.push([/^(開機)?音量/, 0], seal);
  if (/背蓋|後玻璃|後殼|機殼/.test(n)) k.push([/^(後玻璃|後殼|機殼|背蓋|鐵片背蓋)/, 1], seal);
  if (/home/i.test(n)) k.push([/^HOME/i, 0]);
  if (/鍵盤/.test(n)) k.push([/鍵盤/, 0]);
  if (/觸控板/.test(n)) k.push([/觸控板/, 0]);
  if (/風扇/.test(n)) k.push([/風扇/, 0]);
  return k;
}
/** 回傳建議零件（去重複）：[{ p, item, aux }]，aux＝膠帶膠條等耗材 */
function rpSuggest(o, items, parts) {
  const dev = rpDevCodes(o); if (!dev || !parts) return [];
  const hit = (a, b) => a === b || (dev.t === 'pad' && /^PRO/.test(a) && !b.includes('#') && a.split('#')[0] === b); // iPad Pro 的零件沒寫第幾代：同尺寸都列出來
  const mine = parts.filter(p => !p.disabled && !/^(保護|行動電源|充電器|傳輸線|支架|耳機)/.test(p.category || '')).map(p => ({ p, k: rpPartKey(p.name) })).filter(x => x.k && x.k.t === dev.t && x.k.codes.some(c => dev.codes.some(d => hit(d, c))));
  const color = rpShortColor(o.color), out = [], seen = {};
  items.forEach(it => { let main = false; rpKinds(it.name).forEach(([re, byColor, aux]) => {
    if (aux && !main) return; // 主要零件都沒對到，就不單獨建議膠條
    let L = mine.filter(x => re.test(x.k.rest) || (dev.t === 'mac' && re.test(x.p.name)));
    if (dev.t === 'mac' && !/觸控板/.test(it.name)) L = L.filter(x => !/觸控板/.test(x.p.name));
    if (byColor && color) { const c = L.filter(x => x.k.rest.endsWith('-' + color)); if (c.length) L = c; }
    if (!aux && L.length) main = true;
    L.forEach(x => { if (!seen[x.p.id]) { seen[x.p.id] = 1; out.push({ p: x.p, item: it.name, aux: !!aux }); } });
  }); });
  return out.sort((a, b) => a.aux - b.aux);
}

/* ---------- 防呆：維修項目還沒登記零件 ---------- */
const RP_NO_PART = /^主機板|軟體|刷機|重啟|清潔|保養|檢測|進水|泡水|系統|資料|設定|改裝費|拆板|^臉部辨識|^指紋|Face ID 維修/; // 不用零件的項目，要和後端 NO_PART_ITEM_ 一樣
/** 還沒登記零件、也沒確認過「沒有用到」的維修項目 */
function rpMissing(o, items, parts, none, all) {
  if (o.status === '無法維修' || o.status === '已取消') return [];
  const got = parts.filter(p => p.pid).map(p => p.pid), okd = String(none || '').split('｜');
  const names = items.map(x => x.name).filter(Boolean), sug = rpSuggest(o, items, all).map(x => x.p.id), extra = got.some(id => !sug.includes(id)); // 自己另外挑的零件：不知道是哪一項用的，算有登記
  return [...new Set(names)].filter(n => {
    if (RP_NO_PART.test(n) || okd.includes(n)) return false;
    const c = rpSuggest(o, [{ name: n }], all).filter(x => !x.aux);
    return !(c.some(x => got.includes(x.p.id)) || extra);
  });
}
/** 有漏就跳出視窗補勾。回傳 null＝返回；{ add:[零件], none:'…' }＝可以繼續 */
function rpPartsGate(o, items, parts, none, all, act, stock) {
  const miss = rpMissing(o, items, parts, none, all);
  if (!miss.length) return Promise.resolve({ add: [], none: none || '' });
  return new Promise(res => {
    const w = document.createElement('div'); w.className = 'ask-wrap';
    const have = parts.filter(p => p.pid).map(p => p.pid), list = rpSuggest(o, miss.map(name => ({ name })), all).filter(x => !have.includes(x.p.id)).map(x => x.p), on = {};
    const lab = p => `${p.id}　${p.name}`;
    const draw = () => {
      const n = list.filter(p => on[p.id]).length, keep = $('.pos-box', w)?.scrollTop || 0;
      w.innerHTML = `<div class="ask-box pos-box" role="dialog" aria-modal="true" aria-label="登記使用零件" style="text-align:left"><b style="font-size:18px">⚠️ 還沒登記使用零件</b>
        <p style="margin:6px 0 12px;text-align:left">${miss.map(m => `「${esc(m)}」`).join('')}沒有登記零件，庫存不會扣。請勾選用到的零件：</p>
        ${list.map(p => `<div class="rp-sug ${on[p.id] ? 'on' : ''}"><label><input type="checkbox" data-g="${esc(p.id)}" ${on[p.id] ? 'checked' : ''}><span><b>${esc(p.name)}</b><small class="muted"><span class="num">${esc(p.id)}</span>${stock ? `・現有 ${stock(p.id)}` : ''}</small></span></label></div>`).join('')}
        <input class="input" id="gtAdd" list="gtList" placeholder="${list.length ? '用了別的零件？' : ''}輸入品名或編號挑選" autocomplete="off"><datalist id="gtList">${all.filter(p => !p.disabled).map(p => `<option value="${esc(lab(p))}">`).join('')}</datalist>
        <button type="button" class="btn btn-dark btn-block" data-v="1" style="margin-top:12px" ${n ? '' : 'disabled'}>${n ? `登記 ${n} 個零件，${act}` : '請先勾選零件'}</button>
        <button type="button" class="btn btn-ghost btn-block" data-v="2" style="margin-top:8px">${n ? `登記 ${n} 個，其他項目沒有用到庫存零件` : `這次沒有用到庫存零件，${act}`}</button>
        <button type="button" class="link" data-v="0" style="display:block;margin:12px auto 0">返回</button></div>`;
      $('.pos-box', w).scrollTop = keep;
      $$('[data-g]', w).forEach(el => el.onchange = () => { on[el.dataset.g] = el.checked; draw(); });
      $('#gtAdd', w).oninput = e => { const p = all.find(x => !x.disabled && lab(x) === e.target.value); if (!p) return; if (!list.includes(p)) list.push(p); on[p.id] = true; draw(); };
    };
    w.onclick = e => {
      const v = e.target.dataset && e.target.dataset.v; if (e.target !== w && !v) return;
      if (e.target === w || v === '0') { w.remove(); return res(null); }
      const add = list.filter(p => on[p.id]), now = parts.concat(add.map(p => ({ pid: p.id })));
      const left = rpMissing(o, items, now, none, all);
      if (v === '1' && left.length) { miss.splice(0, miss.length, ...left); draw(); return toast(`「${left.join('、')}」還沒登記零件`); } // 兩個項目只勾了一個：剩下的再確認
      w.remove(); res({ add, none: [...String(none || '').split('｜').filter(Boolean), ...left].join('｜') });
    };
    draw(); document.body.appendChild(w);
  });
}
/** 維修單零件送後端：主檔零件帶 pid、數量（後端扣永和門市庫存） */
// 維修單不顯示零件成本；庫存零件的成本仍在背景帶入，給報表算毛利
const rpPartsOut = parts => parts.filter(p => p.pid || p.name.trim()).map(p => p.pid ? { pid: p.pid, name: p.name, qty: Math.max(1, numv(p.qty) || 1), cost: numv(p.cost) } : { name: p.name.trim(), cost: numv(p.cost) });
/** 維修毛利：只有管理員在完整後台看得到（門市工作台、店長、店員都不顯示） */
const rpSeeGp = () => showCost() && (isBoss() || P('manage_users'));
/** 毛利＝實收 − 零件成本；還沒收款用報價估算。沒有金額可算（待報價、已取消）回傳 null */
function rpGp(o, items = o.items, parts = o.parts, none = o.partsNone) {
  if (o.status === '已取消') return null;
  const real = o.fee != null && (o.status === '已取件' || !!o.posRef); if (!real && o.status === '無法維修' && !o.inspect) return null;
  const quote = items.reduce((t, x) => t + numv(x.amount), 0);
  const fee = real ? Number(o.fee) || 0 : o.inspect && (o.status === '無法維修' || !quote) ? Number(o.inspectFee) || 0 : quote;
  if (!real && !fee && !items.some(x => x.name && String(x.amount).trim() !== '')) return null;
  const costOne = p => p.uc != null ? Math.round(p.uc * (numv(p.qty) || 1)) : Number(p.cost) || 0;
  const used = parts.filter(p => p.pid || String(p.name || '').trim()), cost = used.reduce((t, p) => t + costOne(p), 0);
  return { real, fee, cost, gp: fee - cost, zero: used.filter(p => !costOne(p)).length, noPart: !used.length && !none && o.status !== '無法維修' && quote > 0 };
}
/** 維修單列表上的毛利 */
const rpGpLine = o => { const g = rpSeeGp() ? rpGp(o) : null; return g ? `<div class="sub num" style="white-space:nowrap">${g.real ? '毛利' : '預估毛利'} <b${g.gp < 0 ? ' style="color:#e5484d"' : ''}>${nt(g.gp)}</b>${g.noPart ? '<br>未登記零件' : g.zero ? '<br>零件缺成本' : ''}</div>` : ''; };
function repairDrawer(o) {
  if (!o) return;
  const can = P('repair'), d = $('#drawer');
  d.classList.add('wide'); // 維修單比較長、要簽名：抽屜加寬
  const ed = { items: o.items.map(x => ({ ...x })), parts: o.parts.map(x => ({ ...x, uc: x.pid && x.cost != null ? (Number(x.cost) || 0) / (Number(x.qty) || 1) : undefined })), note: o.note || '', none: o.partsNone || '' };
  const usePd = typeof partsForRepair === 'function' && can && o.status !== '已取件';
  if (usePd && !pData) partsForRepair().then(r => { if (r && $('#drawer').classList.contains('show') && $('#drawer .d-head b')?.textContent === o.id) drawParts(); });
  const pickable = ['待取件', '無法維修', '維修中', '報價待確認', '待維修'].includes(o.status);
  const sugNow = () => usePd && pData ? rpSuggest(o, ed.items, pData.parts) : [];
  const qtyBox = j => `<label class="small rp-q">數量<input class="input num" data-pqty="${j}" inputmode="numeric" value="${esc(ed.parts[j].qty || 1)}"></label>`;
  /** 使用零件：上面是依維修項目建議的（勾選才登記），下面是另外加的 */
  const drawParts = () => {
    const box = $('[data-parts]', d); if (!box) return;
    const sug = sugNow(), inSug = {}; sug.forEach(x => { inSug[x.p.id] = 1; });
    const have = pid => ed.parts.findIndex(p => p.pid === pid);
    const stockOf = pid => { const n = pQty(pid, pData.repairWh); return `<span ${n > 0 ? '' : 'style="color:#e5484d"'}>現有 ${n}</span>`; };
    const need = usePd && pData ? rpMissing(o, ed.items, ed.parts, '', pData.parts) : []; // 沒登記零件的維修項目
    if (need.length || (pData && !['無法維修', '已取消'].includes(o.status))) ed.none = ed.none.split('｜').filter(n => need.includes(n)).join('｜'); // 後來登記了零件、或換了項目：之前的確認就不算
    const left = need.filter(n => !ed.none.split('｜').includes(n));
    const rest = ed.parts.map((p, j) => j).filter(j => !(ed.parts[j].pid && inSug[ed.parts[j].pid]));
    box.innerHTML = `${sug.length ? `<p class="small muted" style="margin:0 0 6px">依維修項目帶出的零件，<b>有用到的請打勾</b>，儲存後扣 ${esc(pData.repairWh)}庫存。</p>
      ${sug.map(x => { const j = have(x.p.id); return `<div class="rp-sug ${j >= 0 ? 'on' : ''}"><label><input type="checkbox" data-psug="${esc(x.p.id)}" ${j >= 0 ? 'checked' : ''}><span><b>${esc(x.p.name)}</b><small class="muted"><span class="num">${esc(x.p.id)}</span>・${stockOf(x.p.id)}</small></span></label>${j >= 0 ? qtyBox(j) : ''}</div>`; }).join('')}`
      : usePd && pData && ed.items.some(x => x.name) && !rest.length ? '<p class="small muted" style="margin:0 0 6px">這個機型和維修項目沒有對到庫存零件，有用到零件請自己新增。</p>' : ''}
      ${rest.length && sug.length ? '<p class="small muted" style="margin:12px 0 6px">另外新增的零件</p>' : ''}
      ${rest.map(j => { const p = ed.parts[j]; return p.pid ? `<div class="rp-item rp-part rp-stock no-cost"><div class="rp-pk"><b>📦 ${esc(p.name)}</b><div class="small muted"><span class="num">${esc(p.pid)}</span>${pData ? `・${esc(pData.repairWh)} 現有 ${pQty(p.pid, pData.repairWh)}` : ''}・扣庫存</div></div>
            ${qtyBox(j)}
            <button type="button" class="ph-del static" data-pdel="${j}" aria-label="刪除">✕</button></div>`
          : `<div class="rp-item rp-part no-cost"><input class="input" data-pname="${j}" value="${esc(p.name)}" placeholder="${pData ? '從零件庫存挑選（扣庫存），或直接輸入名稱' : '選擇或輸入零件名稱'}">
            <button type="button" class="ph-del static" data-pdel="${j}" aria-label="刪除">✕</button></div>`; }).join('')}
      ${need.length ? `<div class="rp-sug ${left.length ? '' : 'on'}"><label><input type="checkbox" data-pnone ${left.length ? '' : 'checked'}><span><b>${ed.parts.some(p => p.pid) ? '其他項目沒有使用零件' : '沒有使用零件'}</b><small class="muted">${esc(need.join('、'))}・不扣庫存（例：手工清潔）</small></span></label></div>` : ''}
      ${left.length ? `<p class="small" style="margin:0 0 6px;color:#8a5300">還沒登記零件：${esc(left.join('、'))}。請勾選零件，或勾「沒有使用零件」。</p>` : ''}
      <button type="button" class="link" data-padd>＋ 新增其他零件</button>
      ${pData && rest.length ? `<p class="small muted" style="margin:4px 0 0">從清單選「編號　品名」的零件會扣 ${esc(pData.repairWh)} 庫存；直接打字的不扣庫存。</p>` : ''}`;
    $$('[data-psug]', box).forEach(el => el.onchange = () => {
      const j = have(el.dataset.psug), m = pPart(el.dataset.psug);
      if (el.checked && j < 0) ed.parts.push({ pid: m.id, name: m.name, qty: 1, uc: m.cost, cost: m.cost ?? '' }); else if (!el.checked && j >= 0) ed.parts.splice(j, 1);
      drawParts();
    });
    if ($('[data-pnone]', box)) $('[data-pnone]', box).onchange = e => { ed.none = e.target.checked ? need.join('｜') : ''; drawParts(); };
    $$('[data-pname]', box).forEach(el => el.oninput = () => {
      ed.parts[+el.dataset.pname].name = el.value;
      const m = pData && el.value.includes('　') ? pResolve(el.value) : null; // 從清單選了主檔零件 → 變成扣庫存的零件
      if (!m) return;
      const j = have(m.id);
      if (j >= 0) { ed.parts[j].qty = (numv(ed.parts[j].qty) || 1) + 1; ed.parts.splice(+el.dataset.pname, 1); toast('這個零件已經有了，數量加 1'); } // 同一個零件不要變成兩列
      else ed.parts[+el.dataset.pname] = { pid: m.id, name: m.name, qty: 1, uc: m.cost, cost: m.cost ?? '' };
      drawParts();
    });
    $$('[data-pname]', box).forEach(el => pCombo(el, () => [...(pData ? pComboParts() : []), ...[...new Set([...REPAIR_PARTS, ...ed.items.map(x => x.name).filter(Boolean)])].map(n => ({ v: n, b: n, s: pData ? '不扣庫存' : '' }))], () => el.oninput()));
    $$('[data-pqty]', box).forEach(el => el.oninput = () => { const p = ed.parts[+el.dataset.pqty]; p.qty = Math.max(1, numv(el.value) || 1); if (p.uc != null) { p.cost = Math.round(p.uc * p.qty); } });
    $$('[data-pdel]', box).forEach(b => b.onclick = () => { ed.parts.splice(+b.dataset.pdel, 1); drawParts(); });
    $('[data-padd]', box).onclick = () => { ed.parts.push({ name: '', cost: '' }); drawParts(); $$('[data-pname]', box).pop()?.focus({ preventScroll: true }); };
    drawGp();
  };
  /** 毛利卡片：改金額、勾零件時跟著算 */
  const drawGp = () => {
    const box = $('[data-gp]', d); if (!box) return;
    const g = rpGp(o, ed.items, ed.parts, ed.none);
    box.innerHTML = `<h3>${g && g.real ? '毛利' : '預估毛利'} <small class="muted" style="font-weight:400">只有管理員看得到</small></h3>` + (g ? `<table class="rep-price"><tr><td>${g.real ? '實收金額' : '收費（還沒收款）'}</td><td>${nt(g.fee)}</td></tr><tr><td>零件成本</td><td>${nt(g.cost)}</td></tr><tr><td><b>${g.real ? '毛利' : '預估毛利'}</b></td><td><b${g.gp < 0 ? ' style="color:#e5484d"' : ''}>${nt(g.gp)}</b></td></tr></table>
      ${g.zero ? `<p class="small" style="margin:8px 0 0;color:#8a5300">有 ${g.zero} 項零件沒有成本資料，實際毛利會比較低。</p>` : g.noPart ? '<p class="small" style="margin:8px 0 0;color:#8a5300">還沒有登記零件，如果有用到零件，實際毛利會比較低。</p>' : ''}` : `<p class="small muted" style="margin:0">${o.status === '已取消' ? '維修單已取消' : o.status === '無法維修' ? '無法維修，沒有收費' : '還沒有報價，填好維修金額後就會計算'}</p>`);
  };
  const draw = () => {
    const keep = $('.d-body', d)?.scrollTop || 0;
    const quote = ed.items.reduce((t, x) => t + numv(x.amount), 0);
    d.innerHTML = `<div class="d-head"><b class="num">${esc(o.id)}</b>${rpBadge(o)}${paidBadge(o)}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      ${wBadge(o) ? `<div class="card" style="text-align:center">${wBadge(o)}</div>` : ''}
      ${o.status === '已取件' && P('use_pos') && rpToEnter(o) ? `<div class="card"><button type="button" class="btn btn-dark btn-block" id="rpEnter">🧾 到 POS 結帳　NT$ ${money(o.fee)}${o.payment ? '（' + esc(o.payment) + '）' : ''}</button><p class="small muted" style="margin:8px 0 0">已收款、還沒入 POS。按下去會把金額和付款方式帶進購物車。</p></div>` : ''}
      <div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-dark btn-sm" data-rpdf="drop">📄 送修單</button>
        ${o.status === '已取件' ? '<button class="btn btn-dark btn-sm" data-rpdf="pickup">📄 取件單／保固憑證</button>' : ''}
        ${can && o.email ? '<button class="btn btn-ghost btn-sm" data-rmail>✉️ 重寄收件信</button>' : ''}
        ${editBarHTML(P('edit_repair'), P('delete_repair'))}</div></div>
      <div class="card"><h3>客戶與裝置</h3><dl class="kv">
        <dt>客戶</dt><dd>${esc(o.customer)}</dd><dt>電話</dt><dd class="num"><a href="tel:${esc(o.phone)}">${esc(o.phone)}</a></dd>
        ${o.email ? `<dt>信箱</dt><dd>${esc(o.email)}</dd>` : ''}
        <dt>機型</dt><dd>${esc(rpDev(o))}</dd><dt>IMEI／序號</dt><dd class="num">${esc(o.serial || '—')}</dd>
        <dt>故障</dt><dd>${esc(o.issue)}</dd><dt>外觀配件</dt><dd>${esc(o.condition || '—')}</dd>
        ${o.status === '已取消' ? '' : `<dt>客戶付款</dt><dd>${can && !o.posRef ? paidChips('dpaid', rpPaid(o)) : paidBadge(o)}${o.posRef ? `<div class="small muted">POS 收款 <span class="num">${esc(o.posRef)}</span>・NT$ ${money(String(o.fee || 0))}${o.payment ? '（' + esc(o.payment) + '）' : ''}</div>` : ''}</dd>`}
        <dt>收件</dt><dd>${esc(o.createdAt)}・${esc(o.staff)}</dd>${o.promise ? `<dt>預計完成</dt><dd>${esc(o.promise)}</dd>` : ''}
        ${o.doneAt ? `<dt>完修</dt><dd>${esc(o.doneAt)}</dd>` : ''}${o.pickupAt ? `<dt>取件</dt><dd>${esc(o.pickupAt)}・${esc(o.pickupBy)}</dd><dt>實收</dt><dd class="num">NT$ ${money(o.fee)}${o.payment ? '（' + esc(o.payment) + '）' : ''}</dd>` : ''}</dl>
        ${o.photos.length ? `<div class="ph-grid" style="margin-top:10px">${o.photos.map(p => `<div class="ph"><img data-photo="${esc(p)}" alt="收件照片"></div>`).join('')}</div>` : ''}</div>
      ${rpProgressHTML(o, can)}
      <div class="card"><h3>維修項目與保固</h3>
        ${o.inspect ? `<div class="rp-inspect-box" style="margin-bottom:10px"><b>檢測後另行報價</b>・檢測費 NT$ ${money(String(o.inspectFee || 0))}<div class="small" style="color:#8a5300">※ ${INSPECT_NOTE}</div></div>` : ''}
        ${can && o.status !== '已取件' ? rpItemsEditor(ed.items, 'd', priceListOf(o.category, o.model)) : `${o.items.length ? `<table class="rep-price">${o.items.map(x => `<tr><td>${esc(x.name)}<div class="sub">${x.warranty ? '保固 ' + x.warranty + ' 天' : '無保固'}</div></td><td>NT$ ${money(x.amount)}</td></tr>`).join('')}<tr class="sub"><td>報價合計</td><td>NT$ ${money(o.quote)}</td></tr></table>` : '<p class="small muted">尚未填寫</p>'}`}</div>
      <div class="card"><h3>使用零件</h3>
        ${can && o.status !== '已取件' ? '<div data-parts></div><div data-plist></div>'
          : (o.parts.length ? o.parts.map(p => `<div>${p.pid ? '📦 ' : ''}${esc(p.name)}${p.qty > 1 ? ' ×' + p.qty : ''}</div>`).join('') : '<p class="small muted">未登記</p>')}
</div>
      ${rpSeeGp() ? '<div class="card" data-gp></div>' : ''}
      <div class="card"><h3>內部備註</h3>${can ? `<textarea class="input" data-note placeholder="只有店內看得到">${esc(ed.note)}</textarea>` : `<p>${esc(o.note || '—')}</p>`}
        ${can && o.status !== '已取件' ? '<button class="btn btn-ghost btn-block" id="rpSave" style="margin-top:10px">💾 儲存項目／零件／備註</button>' : ''}</div>
      ${can && pickable ? `<div class="card rp-pick"><h3>取件與收款</h3>
        <p class="small muted" style="margin:-4px 0 10px">客人取件時填寫；保固從今天起算${ed.items.some(x => numv(x.warranty)) ? `，到 ${addDays(localDay(), Math.max(...ed.items.map(x => numv(x.warranty))))}` : ''}</p>
        ${o.posRef ? `<div class="rp-inspect-box" style="margin-bottom:12px;background:#eefaf1;border-color:#bfe8ca"><b>✅ 已在 POS 收款 NT$ ${money(String(o.fee || 0))}${o.payment ? '（' + esc(o.payment) + '）' : ''}</b><div class="small muted">銷售單 <span class="num">${esc(o.posRef)}</span>，請客人簽名就可以完成取件。</div></div>` : `
        ${P('use_pos') ? '<button type="button" class="btn btn-ghost btn-block" id="rpToPos">🧾 帶到 POS 結帳收款</button><p class="small muted" style="margin:6px 0 14px">可以先到 POS 收款，再回來簽名；也可以直接在下面填付款，完成取件後再到 POS 結帳。</p>' : ''}
        ${o.inspect ? `<p class="small" style="margin:0 0 8px;color:#8a5300">${quote && o.status !== '無法維修' ? '已確認維修報價：不收取檢測費，實收金額預設為維修報價' : `${o.status === '無法維修' ? '沒有維修' : '尚未報價維修'}：實收金額預設為檢測費 NT$ ${money(String(o.inspectFee || 0))}`}</p>` : ''}
        <div class="grid2"><label class="field"><span>實收金額（NT$）</span><input class="input num" id="pkFee" inputmode="numeric" value="${o.inspect && (!quote || o.status === '無法維修') ? (o.inspectFee || 0) : quote}"></label>
          <div class="field"><span>付款方式</span><div class="chips">${REPAIR_PAY.map(p => `<label class="chip"><input type="radio" name="pkpay" value="${p}" ${p === '現金' ? 'checked' : ''}><span>${p}</span></label>`).join('')}</div></div></div>
        <div class="field"><span>客戶付款</span>${paidChips('pkpaid', '已付款')}</div>`}
        <div style="display:flex;justify-content:space-between;align-items:center"><b>客人取件簽名</b><button type="button" class="link" id="pkClear" style="font-size:14px">清除重簽</button></div>
        <div class="sig-wrap"><canvas class="sig-pad sig-big" id="pkSign" width="1200" height="520"></canvas><div class="sig-scroll" aria-hidden="true"></div></div>
        <button class="btn btn-dark btn-block" id="pkDo" style="margin-top:12px">完成取件${o.email ? '（寄取件單與保固）' : ''}</button><p class="err" id="pkErr"></p></div>` : ''}
      <div class="card"><h3>紀錄</h3><ul class="small muted" style="margin:0;padding-left:18px">${o.history.map(h => `<li>${esc(h.replace(/｜/g, '・'))}</li>`).join('')}${o.mailLog ? o.mailLog.split('\n').map(l => `<li>✉️ ${esc(l)}</li>`).join('') : ''}</ul></div>
      <div class="card"><h3>簽名</h3><div class="grid2"><div><div class="small muted">送修簽名</div><img class="sig-img" data-photo="${esc(o.dropSign)}" alt="送修簽名"></div>
        <div><div class="small muted">取件簽名</div>${o.pickSign ? `<img class="sig-img" data-photo="${esc(o.pickSign)}" alt="取件簽名">` : '<p class="small muted">尚未取件</p>'}</div></div></div>
      ${editLogHTML(o)}
    </div>`;
    $('.d-body', d).scrollTop = keep;
    d.classList.add('show'); $('#scrim').classList.add('show');
    $('.d-close', d).onclick = closeDrawer;
    drawGp(); $('.d-body', d).addEventListener('input', drawGp);
    loadPhotos(d);
    $$('[data-rpdf]', d).forEach(b => b.onclick = () => rpPreview(o, b.dataset.rpdf));
    if ($('[data-edit]', d)) $('[data-edit]', d).onclick = () => repairEdit(o);
    if ($('[data-rmail]', d)) $('[data-rmail]', d).onclick = async e => {
      if (!confirm(`重寄收件信（維修單 ${o.id}）給 ${o.email}？`)) return;
      const b = e.currentTarget; b.disabled = true; b.textContent = '寄送中…';
      try {
        const r = await api('repairMail', { id: o.id });
        Object.assign(o, r.repair); const i = repairs.findIndex(x => x.id === o.id); if (i >= 0) repairs[i] = o;
        toast('已重寄收件信到 ' + o.email); draw();
      } catch (x) { if (x.auth) return start(); toast(x.message); b.disabled = false; b.textContent = '✉️ 重寄收件信'; }
    };
    if ($('[data-del]', d)) $('[data-del]', d).onclick = async () => {
      const reason = await askReason(`刪除維修單 ${o.id}（${o.customer}・${rpDev(o)}）？\n\n會留下刪除紀錄。`, '確定刪除');
      if (!reason) return;
      try {
        await api('repairDelete', { id: o.id, reason });
        repairs = repairs.filter(x => x.id !== o.id); rpData = null;
        closeDrawer(); toast('已刪除維修單 ' + o.id); refreshRepairList();
      } catch (x) { if (x.auth) return start(); toast(x.message); }
    };
    if (!can) return;
    const itemsRoot = $('[data-items="d"]', d);
    if (itemsRoot) { bindItemsEditor(itemsRoot, ed.items, draw); itemsRoot.addEventListener('change', e => { if (e.target.matches('[data-iname],[data-iother]')) drawParts(); }); } // 換了維修項目，建議零件跟著換
    drawParts();
    if ($('[data-note]', d)) $('[data-note]', d).oninput = e => { ed.note = e.target.value; };
    $$('input[name=dpaid]', d).forEach(r => r.onchange = async () => { // 客戶付款：點了就存
      $$('input[name=dpaid]', d).forEach(x => { x.disabled = true; });
      try {
        const n = (await api('repairUpdate', { id: o.id, paid: r.value })).repair;
        const i = repairs.findIndex(x => x.id === o.id); if (i >= 0) repairs[i] = n;
        Object.assign(o, { paid: n.paid, history: n.history, edits: n.edits }); toast('已改為「客戶' + n.paid + '」'); draw(); refreshRepairList();
      } catch (x) { if (x.auth) return start(); toast(x.message); draw(); }
    });
    const save = async (extra = {}) => {
      if (ed.items.some(x => x.name && String(x.amount).trim() === '')) { toast('請填寫維修項目的金額（免費請填 0）'); return null; }
      const r = await api('repairUpdate', { id: o.id, expected: o.status, items: cleanItems(ed.items), parts: rpPartsOut(ed.parts), note: ed.note, partsNone: ed.none, ...extra });
      const i = repairs.findIndex(x => x.id === o.id); if (i >= 0) repairs[i] = r.repair;
      return r.repair;
    };
    /** 完修、取件、帶到 POS 之前：檢查有沒有漏登記零件。false＝返回 */
    const gate = async act => {
      const pd = pData || await partsForRepair(); if (!pd) { toast('零件資料載入失敗，請重新整理再試'); return false; }
      const g = await rpPartsGate(o, ed.items, ed.parts, ed.none, pd.parts, act, pid => pQty(pid, pd.repairWh));
      if (!g) return false;
      g.add.forEach(m => ed.parts.push({ pid: m.id, name: m.name, qty: 1, uc: m.cost, cost: m.cost ?? '' })); ed.none = g.none; drawParts();
      return true;
    };
    if ($('#rpSave', d)) $('#rpSave', d).onclick = async e => {
      e.currentTarget.disabled = true;
      try { const n = await save(); if (n) { toast('已儲存'); repairDrawer(n); refreshRepairList(); } } catch (x) { if (x.auth) return start(); toast(x.message); e.currentTarget.disabled = false; }
    };
    $$('[data-st]', d).forEach(b => b.onclick = async () => {
      const st = b.dataset.st;
      if (st === '報價待確認') return quoteDialog(o, ed, save);
      const msg = {
        '維修中': o.status === '待維修' ? `開始維修 ${o.id}？\n\n狀態會改為「維修中」。` : o.status === '報價待確認' ? `客人同意維修報價 NT$ ${money(o.quote)}？\n\n狀態會改回「維修中」，並記錄客人同意。` : `退回「維修中」？`,
        '待取件': `確定已維修完成？\n\n狀態會改為「待取件」${o.email ? '，並寄信通知客人來取件' : ''}。`,
        '無法維修': `改為「無法維修」？\n\n${o.email ? '會寄信通知客人來取回裝置；' : ''}之後在下方辦理取件（退回裝置、收檢測費）。`,
        '待維修': `退回「待維修」？`,
        '已取消': `取消這張維修單？\n\n取消後就不能再更新進度。`,
      }[st] || `改為「${st}」？`;
      const okText = { '待取件': '確定完修', '已取消': '取消維修單', '無法維修': '改為無法維修' }[st] || '確定';
      if (st === '待取件' && !(await gate('繼續完修'))) return;
      if (!(await ask(msg, okText, '返回'))) return;
      b.disabled = true;
      try { const n = await save({ status: st }); if (n) { toast((st === '待取件' || st === '無法維修') && n.email ? '已更新，並寄信通知客人來取件' : '已更新為「' + st + '」'); repairDrawer(n); refreshRepairList(); } }
      catch (x) { if (x.auth) return start(); toast(x.message); b.disabled = false; }
    });
    if ($('#rpEnter', d)) $('#rpEnter', d).onclick = () => { posPendingRep = o.id; location.hash = '#pos'; };
    if ($('#rpToPos', d)) $('#rpToPos', d).onclick = async e => { // 先存目前填的項目，再帶到 POS
      const btn = e.currentTarget; if (!(await gate('帶到 POS'))) return;
      btn.disabled = true;
      try { const n = await save(); if (!n) { btn.disabled = false; return; } posPendingRep = o.id; location.hash = '#pos'; }
      catch (x) { if (x.auth) return start(); toast(x.message); btn.disabled = false; }
    };
    let pkSign = '';
    if ($('#pkSign', d)) {
      sigPad($('#pkSign', d), '', v => { pkSign = v; });
      $('#pkClear', d).onclick = () => { pkSign = ''; const c = $('#pkSign', d); c.getContext('2d').clearRect(0, 0, c.width, c.height); };
      $('#pkDo', d).onclick = async e => {
        const btn = e.currentTarget, perr = m => { $('#pkErr', d).textContent = m || ''; };
        if (ed.items.some(x => x.name && String(x.amount).trim() === '')) return perr('請填寫維修項目的金額（免費請填 0）');
        if (!pkSign) return perr('請客人完成取件簽名');
        perr(''); if (!(await gate('完成取件'))) return;
        btn.disabled = true; btn.textContent = '處理中…';
        try {
          pkSign = await trimSign(pkSign);
          if (ed.parts.length || o.parts.length || ed.note !== (o.note || '') || ed.none !== (o.partsNone || '')) await api('repairUpdate', { id: o.id, items: cleanItems(ed.items), parts: rpPartsOut(ed.parts), note: ed.note, partsNone: ed.none }); // 先存零件，再辦取件
          const r = await api('repairPickup', { id: o.id, items: cleanItems(ed.items), fee: o.posRef ? numv(o.fee) : numv($('#pkFee', d).value), payment: $('input[name=pkpay]:checked', d)?.value || '', paid: $('input[name=pkpaid]:checked', d)?.value || '已付款', pickSign: pkSign });
          photoCache[r.repair.pickSign] = pkSign;
          const i = repairs.findIndex(x => x.id === o.id); if (i >= 0) repairs[i] = r.repair;
          toast('已完成取件' + (r.repair.email ? '，取件單已寄給客人' : ''));
          repairDrawer({ ...r.repair, parts: ed.parts.filter(p => p.name.trim()), note: ed.note });
          $('.d-body', d).scrollTop = 0; refreshRepairList();
        } catch (x) { if (x.auth) return start(); perr(x.message); btn.disabled = false; btn.textContent = '完成取件'; }
      };
    }
  };
  draw();
}
/** 維修單基本資料修改（在抽屜裡編輯） */
function repairEdit(o) {
  const d = $('#drawer');
  const inp = (label, k, extra = '') => `<label class="field"><span>${label}</span><input class="input" data-ef="${k}" value="${esc(o[k] == null ? '' : o[k])}" ${extra}></label>`;
  $('.d-body', d).innerHTML = `
    <div class="card"><h3>✏️ 修改維修單</h3><p class="small muted" style="margin:-4px 0 12px">進度、維修項目、零件請在維修單明細操作；照片與簽名不能修改。儲存後會留下操作紀錄。</p>
      <div class="grid2">${inp('客戶姓名 *', 'customer')}${inp('聯絡電話 *', 'phone', 'inputmode="tel"')}</div>
      ${inp('電子信箱', 'email', 'type="email" autocapitalize="off"')}</div>
    <div class="card"><h3>裝置</h3>
      <label class="field"><span>類別</span><select class="input" data-ef="category">${opts(Object.keys(IN_CATS), o.category)}</select></label>
      ${inp('型號 *', 'model')}
      <div class="grid2"><div id="efCap">${inp('容量／規格', 'capacity')}</div>${inp('顏色', 'color')}</div>
      <div id="efMac"></div>
      ${inp('IMEI／序號', 'serial')}
      <label class="field"><span>故障描述 *</span><textarea class="input" data-ef="issue" rows="3">${esc(o.issue)}</textarea></label>
      <label class="field"><span>外觀與配件</span><textarea class="input" data-ef="condition" rows="2">${esc(o.condition)}</textarea></label>
      ${inp('預計完成', 'promise')}
      <label class="check" style="margin-top:4px"><input type="checkbox" id="efInspect" ${o.inspect ? 'checked' : ''}><span>檢測後另行報價</span></label>
      <div id="efFeeBox" ${o.inspect ? '' : 'hidden'}><label class="field"><span>檢測費（NT$）</span><input class="input num" id="efFee" inputmode="numeric" value="${esc(o.inspectFee || 0)}"></label></div></div>
    <div class="card"><label class="field"><span>修改原因（選填）</span><textarea class="input" id="efReason" rows="2" placeholder="例：電話打錯、客人更正型號"></textarea></label>
      <div style="display:flex;gap:8px"><button class="btn btn-ghost" id="efCancel" style="flex:1">取消</button><button class="btn btn-dark" id="efSave" style="flex:2">儲存修改</button></div>
      <p class="err" id="efErr"></p></div>`;
  $('.d-body', d).scrollTop = 0;
  macEdit({ box: $('#efMac', d), capWrap: $('#efCap', d), capIn: $('[data-ef=capacity]', d), catIn: $('[data-ef=category]', d), modelIn: $('[data-ef=model]', d), uid: 'ef', net: true });
  $('#efInspect', d).onchange = e => { $('#efFeeBox', d).hidden = !e.target.checked; };
  $('#efCancel', d).onclick = () => repairDrawer(o);
  $('#efSave', d).onclick = async e => {
    const btn = e.currentTarget, fields = {};
    $$('[data-ef]', d).forEach(el => { fields[el.dataset.ef] = el.value.trim(); });
    fields.inspect = $('#efInspect', d).checked; fields.inspectFee = numv($('#efFee', d).value);
    btn.disabled = true; btn.textContent = '儲存中…';
    try {
      const r = await api('repairEdit', { id: o.id, fields, reason: $('#efReason', d).value.trim() });
      const i = repairs.findIndex(x => x.id === o.id); if (i >= 0) repairs[i] = r.repair;
      toast('已儲存修改'); repairDrawer(r.repair); refreshRepairList();
    } catch (x) { if (x.auth) return start(); $('#efErr', d).textContent = x.message; btn.disabled = false; btn.textContent = '儲存修改'; }
  };
}
function refreshRepairList() { rpData = null; if (location.hash === '#repair' && $('#rpTbl')) repairPage(); } // 連同上方統計一起更新
