/* ============================== 零件進銷存 ==============================
 * 後台分頁：#orders 客戶訂購單（主選單獨立一格）、#parts 庫存、#parts/low 低於安全存量（叫貨單）、#parts/docs 進貨／調撥／調整／盤點、#parts/items 零件主檔、#parts/moves 異動明細
 *           #parts/pay 應收／應付沖帳、#parts/party 客戶／廠商建檔
 * 權限：看＝edit_parts、repair、view_cost 任一；新增修改＝edit_parts；成本＝view_cost（門市工作台不顯示成本）
 * 維修單選主檔零件時扣「永和門市」庫存（後端比對差額，不會重複扣） */
let pData = null, pQuery = '', pCat = '', pWh = '', pShowOff = false, pDocType = '', pDocQuery = '', pMoveQ = { pid: '', wh: '', kind: '', from: '', to: '' }, pMoves = null;
const PDOC_COLOR = { '訂購': '#AF52DE', '進貨': '#34C759', '出貨': '#FF2D55', '調撥': '#0A84FF', '調整': '#FF9500', '盤點': '#5E5CE6' };
const PDOC_STATUS_COLOR = { '訂購中': '#FF9500', '已到貨': '#0A84FF', '已取消': '#AEAEB2', '已入庫': '#34C759', '已出貨': '#34C759', '在途': '#FF9500', '已驗收': '#34C759', '已完成': '#34C759', '已作廢': '#AEAEB2' };
const PMOVE_KINDS = ['進貨', '出貨', '調撥出', '調撥入', '調整', '盤點', '維修', 'POS銷售', 'POS退貨', 'POS作廢', '作廢'];
const isPartsRoute = page => page === 'parts' || page === 'orders' || String(page).startsWith('parts/');
const canPartsView = () => ['edit_parts', 'repair', 'view_cost'].some(P);
const canOrder = () => P('edit_parts') || (canPartsView() && (P('create_intake') || P('use_pos'))); // 門市人員也能開訂購單、取貨結單；取消要 edit_parts
const pCost = () => !!pData && pData.canCost && !SHOP;
const pWhs = () => (pData && pData.whs) || ['總倉', '永和門市'];
const pPart = id => pData && pData.parts.find(p => p.id === id);
const pQty = (pid, wh) => ((pData.stock[pid] || {})[wh]) || 0;
const pTr = (pid, wh) => ((pData.transit[pid] || {})[wh]) || 0;
const pTotal = pid => pWhs().reduce((t, w) => t + pQty(pid, w), 0);
const pTrTotal = pid => pWhs().reduce((t, w) => t + pTr(pid, w), 0);
const pBadge = (t, c) => `<span class="badge" style="--c:${c || '#8E8E93'}">${esc(t)}</span>`;
const pSigned = n => n > 0 ? '+' + n : String(n);
const pLabel = p => `${p.id}　${p.name}`;
/** 輸入框的值（「編號　品名」、編號、條碼）→ 零件 */
function pResolve(v) {
  const s = String(v || '').trim(); if (!s) return null;
  const code = s.split(/[\s　]/)[0].toUpperCase();
  return pData.parts.find(p => p.id === code) || pData.parts.find(p => p.barcode && p.barcode === s) || pData.parts.find(p => pLabel(p) === s) || null;
}
const pComboParts = all => pData.parts.filter(p => all || !p.disabled).map(p => ({ v: pLabel(p), b: p.name, s: p.id, code: p.id + ' ' + (p.barcode || ''), more: p.category }));
/** 打關鍵字，下面列出全部符合的項目，可以一直往下滑（瀏覽器內建的選單在手機上只看得到一小段）。items()＝[{v 選到後填入的值, b 名稱, s 小字, code 編號條碼, more 類別}] */
function pCombo(el, items, pick) {
  const row = el.closest('label.field') || el.parentNode; let box = null;
  const close = () => { if (box) box.remove(); box = null; };
  el.autocomplete = 'off';
  el.addEventListener('input', () => {
    if (!el.isConnected || !el.value.trim()) return close();
    const L = partSearch(items(), el.value, x => ({ name: x.b, code: x.code || '', more: x.more }));
    if (!L.length) return close();
    if (!box) { box = document.createElement('div'); box.className = 'pk-list'; row.after(box); }
    box.innerHTML = `<div class="pk-n">符合 ${L.length} 項${L.length > 6 ? '・往下滑看更多' : ''}</div><div class="pos-hits">${L.map((x, i) => `<button type="button" data-i="${i}"><span><b>${esc(x.b)}</b>${x.s ? `<small class="num">${esc(x.s)}</small>` : ''}</span></button>`).join('')}</div>`;
    box.onmousedown = e => { if (e.target.closest('button')) e.preventDefault(); }; // 輸入框不要先失焦
    box.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const x = L[+b.dataset.i]; close(); el.value = x.v; pick(x); };
  });
  el.addEventListener('blur', e => { const t = e.relatedTarget; if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) close(); }); // 換到別的欄位才收起來，滑清單時不收
}
/** 低於安全存量：每個倉庫 現有＋在途 < 安全存量 */
function pLowRows() {
  const out = [];
  pData.parts.filter(p => !p.disabled).forEach(p => pWhs().forEach(w => {
    const safe = Number((p.safety || {})[w]) || 0; if (!safe) return;
    const have = pQty(p.id, w), tr = pTr(p.id, w), short = safe - have - tr;
    if (short > 0) out.push({ p, wh: w, have, tr, safe, short });
  }));
  return out;
}

const partsApply = r => { pData = r; dataAt.parts = Date.now(); };
const PARTS_LIVE = ['parts', 'parts/low', 'parts/items', 'parts/docs', 'orders', 'parts/pay', 'parts/party']; // 進來時背景更新的頁面
async function partsRoute(page, refresh) {
  if (!canPartsView()) { location.hash = '#'; return; }
  if (SHOP && page === 'parts/docs' && !P('edit_parts')) { location.hash = '#parts'; return; } // 選單沒有這一頁
  $('#refresh').onclick = () => partsRoute(page, true);
  if (!pData || refresh) {
    if (!pData) app.innerHTML = pagesNav(page) + '<div class="spinner"></div>';
    try { partsApply(await bgFetch('parts', 'partsData', refresh ? { fresh: 1 } : listFreshArg('partsData'))); if (curPage() !== page) return; if (refresh) toast('已更新'); }
    catch (e) { if (e.auth) return start(); if (curPage() !== page) return; app.innerHTML = pagesNav(page) + `<div class="card gate empty">${esc(e.message)}</div>`; return; }
  }
  else if (PARTS_LIVE.includes(page) && dataOld('parts')) bgRefresh('parts', 'partsData', {}, partsApply, () => partsRoute(page));
  if (page === 'parts/items') return partsItemsPage();
  if (page === 'orders') return partsDocsPage(true);
  if (page === 'parts/docs') return partsDocsPage();
  if (page === 'parts/low') return partsLowPage();
  if (page === 'parts/pay') return partsPayPage();
  if (page === 'parts/party') return partsPartyPage();
  if (page === 'parts/moves') return partsMovesPage(refresh);
  return partsStockPage();
}
const pReload = async () => { try { partsApply(await bgFetch('parts', 'partsData')); } catch (e) { if (e.auth) return start(); toast(e.message); } };
const pRerender = () => { const h = location.hash.slice(1); if (isPartsRoute(h)) partsRoute(h); };

/* ---------- 庫存 ---------- */
function pFilterParts() {
  const q = pQuery.trim();
  return partSearch(pData.parts.filter(p => (pShowOff || !p.disabled) && (!pCat || p.category === pCat)), q, p => ({ name: p.name, code: p.id + ' ' + (p.barcode || ''), more: [p.supplier, p.brand, p.category].join(' ') }));
}
function pToolbar(extra = '') {
  const cats = [...new Set([...pData.cats, ...pData.parts.map(p => p.category).filter(Boolean)])];
  return `<div class="toolbar" style="margin-top:18px">
    <input class="input" id="pq" placeholder="搜尋 編號／品名／條碼／供應商" value="${esc(pQuery)}">
    <select class="input" id="pcat" style="max-width:180px;border-radius:999px"><option value="">全部類別</option>${cats.map(c => `<option ${c === pCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="poff" ${pShowOff ? 'checked' : ''}> 顯示停用</label>${extra}</div>`;
}
function pBindToolbar(redraw) {
  $('#pq').oninput = e => { pQuery = e.target.value; redraw(); };
  $('#pcat').onchange = e => { pCat = e.target.value; redraw(); };
  $('#poff').onchange = e => { pShowOff = e.target.checked; redraw(); };
}
function partsStockPage() {
  const whs = pWhs(), low = pLowRows(), transitDocs = pData.docs.filter(d => d.type === '調撥' && d.status === '在途');
  const active = pData.parts.filter(p => !p.disabled);
  const qtyAll = active.reduce((t, p) => t + pTotal(p.id), 0), amt = active.reduce((t, p) => t + Math.max(0, pTotal(p.id)) * (p.cost || 0), 0);
  app.innerHTML = `${pagesNav('parts')}
    <div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="stat" style="--c:#0A84FF"><div class="n">${active.length}</div><div class="l">零件品項</div></div>
      <div class="stat" style="--c:#34C759"><div class="n">${qtyAll.toLocaleString()}</div><div class="l">庫存總數量</div></div>
      ${pCost() ? `<div class="stat" style="--c:#5E5CE6"><div class="n" style="font-size:24px">$${money(amt)}</div><div class="l">庫存成本金額</div></div>` : ''}
      <a class="stat ${low.length ? 'hot' : ''}" style="--c:#FF3B30;text-decoration:none" href="#parts/low"><div class="n">${low.length}</div><div class="l">低於安全存量 ›</div></a>
      <a class="stat ${transitDocs.length ? 'hot' : ''}" style="--c:#FF9500;text-decoration:none" ${SHOP && !P('edit_parts') ? '' : 'href="#parts/docs"'} data-transit><div class="n">${transitDocs.length}</div><div class="l">調撥在途待驗收${SHOP && !P('edit_parts') ? '' : ' ›'}</div></a>
    </div>
    ${pToolbar(`<div class="tabs"><button data-pw="" class="${!pWh ? 'on' : ''}">全部倉庫</button>${whs.map(w => `<button data-pw="${esc(w)}" class="${whCls(w)} ${pWh === w ? 'on' : ''}">${esc(w)}</button>`).join('')}</div>
      <button class="btn btn-ghost btn-sm" id="pcsv" style="margin-left:auto">⬇ 匯出 CSV</button>`)}
    <div id="ptbl"></div>`;
  const draw = () => {
    const list = pFilterParts(), cols = pWh ? [pWh] : whs;
    if (!pData.parts.length) { $('#ptbl').innerHTML = `<div class="card empty">還沒有零件。${P('edit_parts') && !SHOP ? '<a href="#parts/items">到「零件主檔」新增 ›</a>' : ''}</div>`; return; }
    if (!list.length) { $('#ptbl').innerHTML = '<div class="card empty">沒有符合的零件</div>'; return; }
    $('#ptbl').innerHTML = `<table class="table"><thead><tr><th>零件</th><th class="hide-m">類別</th>${cols.map(w => `<th class="num">${whTag(w)}</th>`).join('')}<th class="num">在途</th>${pWh ? '' : '<th class="num">合計</th>'}${pCost() ? '<th class="num">成本金額</th>' : ''}</tr></thead><tbody>
      ${list.map(p => { const tot = pWh ? pQty(p.id, pWh) : pTotal(p.id), tr = pWh ? pTr(p.id, pWh) : pTrTotal(p.id);
        const lowAt = w => { const s = Number((p.safety || {})[w]) || 0; return s && pQty(p.id, w) + pTr(p.id, w) < s; };
        return `<tr data-pid="${esc(p.id)}"><td><span class="num pt-id">${esc(p.id)}</span>${p.disabled ? ' ' + pBadge('停用') : ''}<div class="pt-name">${esc(p.name)}</div></td><td class="hide-m">${esc(p.category || '—')}</td>
        ${cols.map(w => `<td class="num" data-l="${esc(w)}" style="${lowAt(w) ? 'color:#e5484d;font-weight:700' : pQty(p.id, w) < 0 ? 'color:#e5484d' : ''}">${pQty(p.id, w)}${(p.safety || {})[w] ? `<span class="sub"> / ${p.safety[w]}</span>` : ''}</td>`).join('')}
        <td class="num" data-l="在途">${tr || '<span class="sub">—</span>'}</td>${pWh ? '' : `<td class="num" data-l="合計"><b>${pTotal(p.id)}</b> <span class="sub">${esc(p.unit)}</span></td>`}
        ${pCost() ? `<td class="num" data-l="成本金額">$${money(Math.max(0, tot) * (p.cost || 0))}</td>` : ''}</tr>`; }).join('')}</tbody></table>
      <p class="small muted" style="margin:8px 4px">數字後的「/ N」是安全存量；紅字＝現有＋在途低於安全存量。點一列看異動明細。</p>`;
    $$('#ptbl tbody tr').forEach(tr => tr.onclick = () => partDrawer(tr.dataset.pid));
  };
  pBindToolbar(draw);
  $$('[data-pw]').forEach(b => b.onclick = () => { pWh = b.dataset.pw; partsStockPage(); });
  $('[data-transit]').onclick = () => { pDocType = '在途'; };
  $('#pcsv').onclick = () => {
    const list = pFilterParts();
    csvDownload(`零件庫存_${localDay()}.csv`, ['產品編號', '品名', '單位', '類別', '主供應商', ...whs, ...whs.map(w => w + '在途'), '合計', ...whs.map(w => w + '安全存量'), ...(pCost() ? ['進價', '成本金額'] : [])],
      list.map(p => [p.id, p.name, p.unit, p.category, p.supplier, ...whs.map(w => pQty(p.id, w)), ...whs.map(w => pTr(p.id, w)), pTotal(p.id), ...whs.map(w => (p.safety || {})[w] || 0), ...(pCost() ? [p.cost, Math.max(0, pTotal(p.id)) * (p.cost || 0)] : [])]));
  };
  draw();
}

/* ---------- 低於安全存量（叫貨單） ---------- */
function partsLowPage() {
  const rows = pLowRows(), groups = {};
  rows.forEach(r => { const k = r.p.supplier || '（未設定供應商）'; (groups[k] = groups[k] || []).push(r); });
  const names = Object.keys(groups).sort();
  app.innerHTML = `${pagesNav('parts/low')}
    <div class="toolbar" style="margin-top:18px;justify-content:space-between"><p class="small muted" style="margin:0">現有＋在途 低於各倉安全存量的零件，依主供應商分組，可直接當叫貨單。</p>
      ${rows.length ? '<button class="btn btn-ghost btn-sm" id="plcsv">⬇ 匯出叫貨單 CSV</button>' : ''}</div>
    ${rows.length ? names.map(n => `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="margin:0">${esc(n)}<span class="small muted">・${groups[n].length} 項</span></h3>
        ${P('edit_parts') ? `<button class="btn btn-dark btn-sm" data-plbuy="${esc(n)}">＋ 依此建立進貨單</button>` : ''}</div>
      <table class="table" style="box-shadow:none;margin-top:8px"><thead><tr><th>零件</th><th>倉庫</th><th class="num">現有</th><th class="num">在途</th><th class="num">安全存量</th><th class="num">建議叫貨</th></tr></thead><tbody>
      ${groups[n].map(r => `<tr data-pid="${esc(r.p.id)}"><td><span class="num pt-id">${esc(r.p.id)}</span><div class="pt-name">${esc(r.p.name)}</div></td><td data-l="倉庫">${whTag(r.wh)}</td><td class="num" data-l="現有">${r.have}</td><td class="num" data-l="在途">${r.tr || '—'}</td><td class="num" data-l="安全存量">${r.safe}</td><td class="num" data-l="建議叫貨" style="color:#e5484d;font-weight:700">${r.short} ${esc(r.p.unit)}</td></tr>`).join('')}</tbody></table></div>`).join('')
      : '<div class="card empty">👍 目前沒有低於安全存量的零件<div class="small muted" style="margin-top:6px">在「零件主檔」設定各倉的安全存量後，這裡會自動列出要叫貨的品項。</div></div>'}`;
  $$('tbody tr[data-pid]').forEach(tr => tr.onclick = () => partDrawer(tr.dataset.pid));
  if ($('#plcsv')) $('#plcsv').onclick = () => csvDownload(`叫貨單_${localDay()}.csv`, ['主供應商', '產品編號', '品名', '單位', '倉庫', '現有', '在途', '安全存量', '建議叫貨'],
    rows.map(r => [r.p.supplier, r.p.id, r.p.name, r.p.unit, r.wh, r.have, r.tr, r.safe, r.short]));
  $$('[data-plbuy]').forEach(b => b.onclick = () => {
    const g = groups[b.dataset.plbuy], sum = {};
    g.forEach(r => { sum[r.p.id] = (sum[r.p.id] || 0) + r.short; });
    pDocForm('進貨', { supplier: b.dataset.plbuy.startsWith('（') ? '' : b.dataset.plbuy, wh: pWhs()[0], items: Object.keys(sum).map(pid => ({ pid, qty: sum[pid], price: (pPart(pid) || {}).cost ?? '' })) });
  });
}

/* ---------- 零件明細抽屜 ---------- */
async function partDrawer(pid) {
  const p = pPart(pid); if (!p) return;
  const d = $('#drawer'); d.classList.remove('wide');
  const body = mv => `<div class="d-head"><b class="num">${esc(p.id)}</b>${p.disabled ? pBadge('停用') : ''}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card"><h3>${esc(p.name)}</h3><dl class="kv">
        <dt>單位</dt><dd>${esc(p.unit)}</dd><dt>類別</dt><dd>${esc(p.category || '—')}</dd><dt>主供應商</dt><dd>${esc(p.supplier || '—')}</dd><dt>廠牌</dt><dd>${esc(p.brand || '—')}</dd>
        ${pCost() ? `<dt>進價</dt><dd class="num">$${money(p.cost)}</dd><dt>標準成本</dt><dd class="num">$${money(p.stdCost)}</dd>` : ''}<dt>售價</dt><dd class="num">$${money(p.price)}</dd>
        <dt>條碼</dt><dd class="num">${esc(p.barcode || '—')}</dd>${p.note ? `<dt>備註</dt><dd>${esc(p.note)}</dd>` : ''}</dl>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-ghost btn-sm" data-plabel>🏷 印條碼</button>${P('edit_parts') ? `<button class="btn btn-ghost btn-sm" data-pedit>✏️ 編輯</button><button class="btn btn-ghost btn-sm" data-pcopy>⧉ 複製成新零件</button>` : ''}</div></div>
      <div class="card"><h3>各倉庫存</h3><table class="table" style="box-shadow:none;margin:0"><thead><tr><th>倉庫</th><th class="num">現有</th><th class="num">在途</th><th class="num">安全存量</th></tr></thead><tbody>
        ${pWhs().map(w => `<tr><td>${whTag(w)}</td><td class="num"><b>${pQty(p.id, w)}</b></td><td class="num">${pTr(p.id, w) || '—'}</td><td class="num">${(p.safety || {})[w] || '—'}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h3>異動明細</h3>${mv == null ? '<div class="spinner"></div>' : mv.length ? `<ul class="edit-log">${mv.slice(0, 80).map(m => `<li><div class="small"><b class="num" style="color:${m.qty < 0 ? '#e5484d' : '#1a7f37'}">${pSigned(m.qty)}</b>・${whTag(m.wh)}・${esc(m.kind)}・<span class="num">${esc(m.ref)}</span></div><div class="small muted">${esc(m.at)}・${esc(m.by)}${m.note ? '・' + esc(m.note) : ''}</div></li>`).join('')}</ul>` : '<p class="small muted">還沒有異動</p>'}</div>
    </div>`;
  const bind = () => {
    d.classList.add('show'); $('#scrim').classList.add('show');
    $('.d-close', d).onclick = closeDrawer;
    $('[data-plabel]', d).onclick = () => labelDialog([{ pid: p.id, qty: 1 }]);
    if ($('[data-pedit]', d)) $('[data-pedit]', d).onclick = () => partForm(p);
    if ($('[data-pcopy]', d)) $('[data-pcopy]', d).onclick = () => partForm({ ...p, id: pNextId(p.id), barcode: '', createdAt: '' }, true);
  };
  d.innerHTML = body(null); bind();
  try { const r = await api('partsMoves', { pid }); if ($('#drawer .d-head b')?.textContent === p.id) { d.innerHTML = body(r.moves); bind(); } }
  catch (e) { if (e.auth) return start(); toast(e.message); }
}
/** 複製用：尾數 +1，直到沒人用（WA13IP13M000002 → WA13IP13M000003） */
function pNextId(id) {
  const m = String(id).match(/^(.*?)(\d+)$/);
  if (!m) return id + '-2';
  let n = Number(m[2]);
  for (let i = 0; i < 999; i++) { n++; const c = m[1] + String(n).padStart(m[2].length, '0'); if (!pPart(c)) return c; }
  return id + '-2';
}

/* ---------- 零件主檔 ---------- */
function partsItemsPage() {
  app.innerHTML = `${pagesNav('parts/items')}${pToolbar(`<button class="btn btn-ghost btn-sm" id="plabel" style="margin-left:auto">🏷 條碼列印</button>${P('edit_parts') ? '<button class="btn btn-dark btn-sm" id="pnew">＋ 新增零件</button>' : ''}`)}<div id="ptbl"></div>`;
  const bat = P('edit_parts');
  const draw = () => {
    const list = pFilterParts();
    pSel.forEach(id => { if (!pPart(id)) pSel.delete(id); });
    if (!list.length) { pBatchBar(list, draw); $('#ptbl').innerHTML = `<div class="card empty">${pData.parts.length ? '沒有符合的零件' : '還沒有零件，按右上「＋ 新增零件」開始建立'}</div>`; return; }
    $('#ptbl').innerHTML = `${bat ? `<label class="pt-all"><input type="checkbox" data-pall> 全選目前 ${list.length} 項</label>` : ''}<table class="table pt-items"><thead><tr>${bat ? '<th class="st-ck"><label><input type="checkbox" data-pall aria-label="全選"></label></th>' : ''}<th>產品編號／品名</th><th>單位</th><th class="hide-m">類別</th><th class="hide-m">主供應商</th><th class="hide-m">廠牌</th>${pCost() ? '<th class="num">進價</th>' : ''}<th class="num">售價</th><th class="hide-m">安全存量</th></tr></thead><tbody>
      ${list.map(p => `<tr data-pid="${esc(p.id)}" class="${bat && pSel.has(p.id) ? 'sel' : ''}">${bat ? `<td class="st-ck"><label><input type="checkbox" data-pck aria-label="勾選 ${esc(p.id)}" ${pSel.has(p.id) ? 'checked' : ''}></label></td>` : ''}<td><span class="num pt-id">${esc(p.id)}</span>${p.disabled ? ' ' + pBadge('停用') : ''}<div class="pt-name">${esc(p.name)}</div></td><td data-l="單位">${esc(p.unit)}</td><td class="hide-m">${esc(p.category || '—')}</td>
        <td class="hide-m">${esc(p.supplier || '—')}</td><td class="hide-m">${esc(p.brand || '—')}</td>${pCost() ? `<td class="num" data-l="進價">$${money(p.cost)}</td>` : ''}<td class="num" data-l="售價">${p.price ? '$' + money(p.price) : '<span class="sub">—</span>'}</td>
        <td class="hide-m small">${pWhs().map(w => (p.safety || {})[w] ? `${esc(w)} ${p.safety[w]}` : '').filter(Boolean).join('、') || '<span class="sub">—</span>'}</td></tr>`).join('')}</tbody></table>`;
    $$('#ptbl tbody tr').forEach(tr => tr.onclick = e => { if (e.target.closest('.st-ck')) return; P('edit_parts') ? partForm(pPart(tr.dataset.pid)) : partDrawer(tr.dataset.pid); });
    if (!bat) return;
    const all = $$('[data-pall]'), boxes = $$('[data-pck]');
    const sync = () => { const on = list.filter(p => pSel.has(p.id)).length; all.forEach(a => { a.checked = on === list.length; a.indeterminate = on > 0 && on < list.length; }); pBatchBar(list, draw); };
    const put = (c, on) => { const tr = c.closest('tr'); c.checked = on; tr.classList.toggle('sel', on); on ? pSel.add(tr.dataset.pid) : pSel.delete(tr.dataset.pid); };
    boxes.forEach(c => c.onchange = () => { put(c, c.checked); sync(); });
    all.forEach(a => a.onchange = () => { const on = a.checked; boxes.forEach(c => put(c, on)); sync(); });
    sync();
  };
  pBindToolbar(draw);
  $('#plabel').onclick = () => labelDialog([...pSel].map(pid => ({ pid, qty: 1 })));
  if ($('#pnew')) $('#pnew').onclick = () => partForm(null, true);
  draw();
}
/* ---------- 零件主檔批次：勾選後下方出現操作列 ---------- */
const pSel = new Set();
function pBarOff() { const b = $('#ptBar'); if (b) { b.remove(); document.body.style.paddingBottom = ''; } }
window.addEventListener('hashchange', () => { if (location.hash !== '#parts/items') { pSel.clear(); pBarOff(); } });
function pBatchBar(list, draw) {
  if (!pSel.size) return pBarOff();
  let bar = $('#ptBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'ptBar'; bar.className = 'st-bar'; document.body.appendChild(bar); }
  document.body.style.paddingBottom = '170px';
  const seen = new Set(list.map(p => p.id)), out = [...pSel].filter(id => !seen.has(id)).length, sel = [...pSel].map(pPart).filter(Boolean);
  const B = (a, t, c = '') => `<button type="button" class="btn btn-sm ${c}" data-pb="${a}">${t}</button>`;
  bar.innerHTML = `<b>已選 ${pSel.size} 項${out ? `（${out} 項不在目前畫面）` : ''}</b>${B('label', '🏷 印條碼')}${B('category', '改類別')}${B('supplier', '改供應商')}${B('brand', '改廠牌')}${B('price', '改售價')}${B('safety', '安全存量')}${sel.some(p => !p.disabled) ? B('off', '停用') : ''}${sel.some(p => p.disabled) ? B('on', '恢復使用') : ''}${canManualIn() ? B('del', '刪除', 'st-bar-del') : ''}
    <button type="button" class="link st-bar-x" data-pb="clear">取消選取</button>`;
  $$('[data-pb]', bar).forEach(b => b.onclick = () => pBatchDo(b.dataset.pb, draw));
}
/** 批次修改的輸入框：body 是內容 HTML，read(w) 回傳要改的欄位，或回傳字串＝錯誤訊息 */
function pBatchAsk(title, body, read) {
  return new Promise(res => {
    const w = document.createElement('div'); w.className = 'ask-wrap';
    w.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true"><p><b>${esc(title)}</b></p>${body}<p class="err" style="margin:6px 0 10px"></p>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-x>取消</button><button type="button" class="btn btn-dark" data-ok>套用</button></div></div>`;
    const sel = $('select', w), own = $('[data-own]', w);
    if (sel) sel.onchange = () => { own.hidden = sel.value !== '＋'; if (!own.hidden) own.focus(); };
    w.onclick = e => {
      if (e.target === w || e.target.closest('[data-x]')) { w.remove(); return res(null); }
      if (!e.target.closest('[data-ok]')) return;
      const v = read(w); if (typeof v === 'string') { $('.err', w).textContent = v; return; }
      w.remove(); res(v);
    };
    document.body.appendChild(w);
  });
}
async function pBatchDo(act, draw) {
  if (act === 'clear') { pSel.clear(); return draw(); }
  if (act === 'label') return labelDialog([...pSel].map(pid => ({ pid, qty: 1 })));
  const ids = [...pSel], n = ids.length, names = { category: '類別', supplier: '主供應商', brand: '廠牌' };
  let body = null;
  if (names[act]) {
    const L = names[act], opts = [...new Set([...(act === 'category' ? pData.cats : act === 'supplier' ? pPartyNames('廠商') : []), ...pData.parts.map(p => p[act])].filter(Boolean))];
    const change = await pBatchAsk(`把 ${n} 項的${L}改成：`, `<select class="input" style="margin:8px 0"><option value="">請選擇</option>${opts.map(o => `<option value="=${esc(o)}">${esc(o)}</option>`).join('')}<option value="＋">＋ 自己輸入…</option>${act === 'category' ? '' : '<option value="-">（清空）</option>'}</select><input class="input" data-own hidden maxlength="${act === 'category' ? 20 : act === 'brand' ? 30 : 40}" placeholder="輸入${L}">`,
      w => { const s = $('select', w).value, v = s === '＋' ? $('[data-own]', w).value.trim() : s === '-' ? '' : s.slice(1); return !s || (!v && s !== '-') ? `請選擇或輸入${L}` : { [act]: v }; });
    if (!change) return; body = { change };
  } else if (act === 'price') {
    const change = await pBatchAsk(`把 ${n} 項的售價都改成：`, '<input class="input num" inputmode="numeric" placeholder="例：590；填 0＝清空售價" style="margin:8px 0">', w => { const v = $('input', w).value.trim(); return /^[\d,]+$/.test(v) ? { price: numv(v) } : '請填寫售價'; });
    if (!change) return; body = { change };
  } else if (act === 'safety') {
    const change = await pBatchAsk(`設定 ${n} 項的安全存量`, `<p class="small muted" style="margin:0 0 8px">空白＝不更動，填 0＝取消</p>${pWhs().map(x => `<label class="small" style="display:flex;gap:10px;align-items:center;margin:6px 0"><span style="min-width:5em;text-align:left">${esc(x)}</span><input class="input num" data-w="${esc(x)}" inputmode="numeric" style="flex:1"></label>`).join('')}`,
      w => { const s = {}; $$('[data-w]', w).forEach(i => { if (i.value.trim() !== '') s[i.dataset.w] = numv(i.value); }); return Object.keys(s).length ? { safety: s } : '請至少填一個倉庫'; });
    if (!change) return; body = { change };
  } else if (act === 'off' || act === 'on') {
    if (!(await ask(act === 'off' ? `停用勾選的 ${n} 項零件？\n\n停用後選單和 POS 不會出現，庫存與紀錄都保留，之後可以恢復。` : `恢復使用勾選的 ${n} 項零件？`, act === 'off' ? '停用' : '恢復'))) return;
    body = { change: { disabled: act === 'off' } };
  } else if (act === 'del') {
    const reason = await askReason(`刪除勾選的 ${n} 項零件？\n\n${ids.slice(0, 6).map(id => `${id} ${(pPart(id) || {}).name || ''}`).join('\n')}${n > 6 ? `\n…等 ${n} 項` : ''}\n\n有進出紀錄的零件不會刪除，請改用「停用」。`, `刪除 ${n} 項`);
    if (!reason) return; body = { del: true, reason };
  }
  if (!body) return;
  const btns = $$('#ptBar button'); btns.forEach(b => { b.disabled = true; }); const t = $('#ptBar b'); if (t) t.textContent = `處理 ${n} 項中…`;
  try {
    const r = await api('partsBatch', { ids, ...body }), m = new Map(r.parts.map(p => [p.id, p])), gone = new Set(r.deleted);
    pData.parts = pData.parts.filter(p => !gone.has(p.id)).map(p => m.get(p.id) || p);
    pSel.clear(); (r.skipped || []).forEach(id => pSel.add(id)); // 沒刪掉的留著勾選，可以直接改按停用
    toast(!r.count ? (r.skipped.length ? `這 ${r.skipped.length} 項有進出紀錄，不能刪除，可以改用「停用」` : '沒有變動') : `已${body.del ? '刪除' : '更新'} ${r.count} 項` + (r.skipped.length ? `；${r.skipped.length} 項有進出紀錄沒刪` : ''));
    if (location.hash === '#parts/items') partsItemsPage(); else { pSel.clear(); pBarOff(); }
  } catch (x) { if (x.auth) { pBarOff(); return start(); } toast(x.message); draw(); }
}
function partForm(p, isNew) {
  if (!P('edit_parts')) return;
  const x = p ? { ...p, safety: { ...(p.safety || {}) } } : { id: '', name: '', unit: '組', category: '', supplier: '', brand: '', cost: '', stdCost: '', price: '', barcode: '', safety: {}, disabled: false, note: '' };
  const d = $('#drawer'); d.classList.remove('wide');
  const sups = pPartyNames('廠商'), brands = [...new Set(pData.parts.map(q => q.brand).filter(Boolean))];
  const cats = [...new Set([...pData.cats, ...pData.parts.map(q => q.category).filter(Boolean)])];
  d.innerHTML = `<div class="d-head"><b>${isNew ? (p ? '複製成新零件' : '新增零件') : '編輯零件'}</b><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card"><form id="pform" autocomplete="off" onsubmit="return false">
      <label class="field"><span>產品編號${isNew ? '' : '（建立後不能改）'}</span><input class="input num" name="id" value="${esc(x.id)}" ${isNew ? '' : 'readonly'} placeholder="例：WA13IP13M000002" style="text-transform:uppercase"></label>
      ${isNew ? '<p class="small muted" style="margin:-6px 0 10px">編號規則沿用：尾插 WA13IP＋機型＋顏色碼＋流水（…000002＝黑、…000001＝白）；電池 DEA12IP＋機型＋流水。</p>' : ''}
      <label class="field"><span>品名</span><input class="input" name="name" value="${esc(x.name)}" placeholder="例：iPhone 13MINI-尾插模組-黑"></label>
      <div class="grid2"><label class="field"><span>單位</span><select class="input" name="unit">${[...new Set([...pData.units, x.unit].filter(Boolean))].map(u => `<option ${u === x.unit ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
        <label class="field"><span>類別</span><input class="input" name="category" list="pcats" value="${esc(x.category)}"></label></div>
      <div class="grid2"><label class="field"><span>主供應商</span><input class="input" name="supplier" list="psups" value="${esc(x.supplier)}"></label>
        <label class="field"><span>廠牌</span><input class="input" name="brand" list="pbrands" value="${esc(x.brand)}"></label></div>
      <div class="grid2">${pCost() ? `<label class="field"><span>進價</span><input class="input num" name="cost" inputmode="numeric" value="${esc(x.cost ?? '')}"></label>
        <label class="field"><span>標準成本</span><input class="input num" name="stdCost" inputmode="numeric" value="${esc(x.stdCost ?? '')}"></label>` : ''}
        <label class="field"><span>售價</span><input class="input num" name="price" inputmode="numeric" value="${esc(x.price || '')}" placeholder="沒有零售可留空"></label></div>
      <label class="field"><span>條碼</span><div style="display:flex;gap:8px"><input class="input num" name="barcode" value="${esc(x.barcode)}" placeholder="掃描原廠條碼，或按右邊自動產生" style="flex:1"><button type="button" class="btn btn-ghost btn-sm" id="pbar">自動產生</button></div></label>
      <div class="field"><span>安全存量（低於就列入叫貨單）</span><div class="grid2">${pWhs().map(w => `<label class="small" style="display:flex;gap:8px;align-items:center">${esc(w)}<input class="input num" data-safe="${esc(w)}" inputmode="numeric" value="${esc((x.safety || {})[w] || '')}" placeholder="0" style="flex:1"></label>`).join('')}</div></div>
      <label class="field"><span>備註</span><input class="input" name="note" value="${esc(x.note)}"></label>
      <label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-bottom:12px"><input type="checkbox" name="disabled" ${x.disabled ? 'checked' : ''}> 停用（不再進貨、選單不顯示，庫存與紀錄保留）</label>
      <button class="btn btn-dark btn-block" id="psave">儲存</button><p class="err" id="perr"></p>
      ${!isNew ? '<button type="button" class="btn btn-ghost btn-block" id="plabel2" style="margin-top:8px">🏷 印條碼</button><button type="button" class="btn btn-ghost btn-block" id="pcopy2" style="margin-top:8px">⧉ 複製成新零件</button>' : ''}
      <datalist id="pcats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="psups">${sups.map(c => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="pbrands">${brands.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    </form></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  const f = $('#pform', d);
  $('#pbar', d).onclick = () => { f.elements.barcode.value = 'AUTO'; toast('存檔時會自動產生內部條碼（200 開頭 13 碼）'); };
  if ($('#plabel2', d)) $('#plabel2', d).onclick = () => { closeDrawer(); labelDialog([{ pid: x.id, qty: 1 }]); };
  if ($('#pcopy2', d)) $('#pcopy2', d).onclick = () => partForm({ ...x, id: pNextId(x.id), barcode: '' }, true);
  if (isNew) f.elements.id.focus();
  $('#psave', d).onclick = async e => {
    const btn = e.currentTarget, el = f.elements, safety = {};
    $$('[data-safe]', d).forEach(i => { safety[i.dataset.safe] = numv(i.value); });
    const part = { id: el.id.value.trim().toUpperCase(), name: el.name.value.trim(), unit: el.unit.value, category: el.category.value.trim(), supplier: el.supplier.value.trim(), brand: el.brand.value.trim(),
      price: numv(el.price.value), barcode: el.barcode.value.trim(), safety, disabled: el.disabled.checked, note: el.note.value.trim() };
    if (pCost()) { part.cost = numv(el.cost.value); part.stdCost = numv(el.stdCost.value); }
    if (!part.id || !part.name) { $('#perr', d).textContent = '請填寫產品編號和品名'; return; }
    btn.disabled = true; btn.textContent = '儲存中…'; $('#perr', d).textContent = '';
    try {
      const r = await api('partSave', { isNew: !!isNew, part });
      const i = pData.parts.findIndex(q => q.id === r.part.id); if (i >= 0) pData.parts[i] = r.part; else pData.parts.push(r.part);
      toast(r.unchanged ? '沒有變動' : isNew ? '已新增 ' + r.part.id : '已儲存'); closeDrawer(); pRerender();
    } catch (x2) { if (x2.auth) return start(); $('#perr', d).textContent = x2.message; btn.disabled = false; btn.textContent = '儲存'; }
  };
}

/* ---------- 單據：進貨／調撥／調整／盤點 ---------- */
const pIsSell = t => t === '出貨' || t === '訂購', pOrderOpen = o => o.type === '訂購' && ['訂購中', '已到貨'].includes(o.status);
const pSoName = o => o.kind === '預購' ? '預購單' : '訂購單', pTypeBadge = o => o.type === '訂購' ? pBadge(o.kind === '預購' ? '預購' : '訂購', o.kind === '預購' ? '#5E5CE6' : PDOC_COLOR['訂購']) : pBadge(o.type, PDOC_COLOR[o.type]);
let pSoTab = '', pSoQuery = '';
const pDocMoney = o => pIsSell(o.type) || (o.type === '進貨' && pCost());
const pShip = o => o.ship || (o.address ? '宅配寄送' : '門市取貨');
const pDocWhHTML = o => o.type === '調撥' ? `${whTag(o.from)} → ${whTag(o.wh)}` : whTag(o.wh);
function pDocWhText(o) { return o.type === '調撥' ? `${o.from} → ${o.wh}` : o.wh; }
/** ord：主選單「訂購單」，只看客戶訂購單；否則是零件的進貨／出貨／調撥／調整／盤點 */
function partsDocsPage(ord) {
  const types = ['進貨', '出貨', '調撥', '調整', '盤點'], all = pData.docs.filter(o => (o.type === '訂購') === !!ord), nTr = pData.docs.filter(o => o.type === '調撥' && o.status === '在途').length;
  app.innerHTML = `${pagesNav(ord ? 'orders' : 'parts/docs')}
    ${ord ? `${canOrder() ? '<div style="margin-top:18px"><button class="btn btn-dark" data-pnew="訂購">＋ 新增訂購單</button>' + (canStamp() ? ' <button class="btn btn-ghost" id="soStamp">公司印章</button>' : '') + '</div>' : ''}
    <div class="toolbar" style="margin-top:14px"><input class="input" id="pdq" placeholder="搜尋 單號／客戶／電話／商品" value="${esc(pSoQuery)}">
      <div class="tabs">${['', '訂購中', '已到貨', '已出貨', '已完成', '已取消'].map(t => { const n = ['訂購中', '已到貨'].includes(t) ? all.filter(o => o.status === t).length : 0; return `<button data-pdt="${t}" class="${pSoTab === t ? 'on' : ''}">${t || '全部'}${n ? `<i>${n}</i>` : ''}</button>`; }).join('')}</div></div>` : `${P('edit_parts') ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px">${types.map(t => `<button class="btn btn-dark btn-sm" data-pnew="${t}" style="background:${PDOC_COLOR[t]};border-color:${PDOC_COLOR[t]}">＋ ${t}單</button>`).join('')}</div>` : ''}
    <div class="toolbar" style="margin-top:14px"><input class="input" id="pdq" placeholder="搜尋 單號／廠商／客戶／零件" value="${esc(pDocQuery)}">
      <div class="tabs"><button data-pdt="" class="${!pDocType ? 'on' : ''}">全部</button>${nTr ? `<button data-pdt="在途" class="${pDocType === '在途' ? 'on' : ''}">在途待驗收<i>${nTr}</i></button>` : ''}${types.map(t => `<button data-pdt="${t}" class="${pDocType === t ? 'on' : ''}">${t}</button>`).join('')}</div></div>`}
    <div id="pdtbl"></div>`;
  const draw = () => {
    const q = (ord ? pSoQuery : pDocQuery).trim();
    const list = all.filter(o => (ord ? !pSoTab || o.status === pSoTab : !pDocType || (pDocType === '在途' ? o.type === '調撥' && o.status === '在途' : o.type === pDocType)) && (!q || qHit([o.id, o.supplier, o.customer, o.phone, o.note, o.items.map(it => it.pid + ' ' + it.name).join(' ')].join(' '), q)));
    if (!list.length) { $('#pdtbl').innerHTML = `<div class="card empty">${all.length ? '沒有符合的單據' : ord ? '還沒有訂購單' : '還沒有單據'}</div>`; return; }
    $('#pdtbl').innerHTML = `<table class="table"><thead><tr><th>單號</th><th>類別</th><th>${ord ? '客戶' : '倉庫'}</th><th>${ord ? '商品' : '品項'}</th><th class="num">合計</th><th>狀態</th></tr></thead><tbody>
      ${list.map(o => `<tr data-pdoc="${esc(o.id)}"><td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.date)}・${esc(o.by)}</div>${pOrderOpen(o) && o.due ? `<div class="sub"${o.status === '訂購中' && o.due < localDay() ? ' style="color:#e5484d"' : ''}>預計到貨 ${esc(o.due)}</div>` : ''}</td><td>${pTypeBadge(o)}</td>
        <td>${ord ? `${esc(o.customer)}<div class="sub num">${esc(o.phone)}</div>` : pDocWhHTML(o)}${ord ? '' : o.supplier || o.customer ? `<div class="sub">${esc(o.customer ? '客戶：' + o.customer : o.supplier)}</div>` : ''}</td>
        <td>${esc((o.items[0] || {}).name || '')}${o.items.length > 1 ? ` <span class="sub">等 ${o.items.length} 項</span>` : ''}${o.photoCount ? ` <span class="sub" title="單據照片">📷 ${o.photoCount}</span>` : ''}</td>
        <td class="num">${pDocMoney(o) ? '$' + money(o.total) : '<span class="sub">—</span>'}${ord && o.deposit ? `<div class="sub">訂金 $${money(o.deposit)}</div>` : ''}</td><td>${pBadge(o.status, PDOC_STATUS_COLOR[o.status])} ${pPayBadge(o)}</td></tr>`).join('')}</tbody></table>
      ${pData.docs.length >= 400 ? '<p class="small muted" style="margin:8px 4px">只顯示最近 400 張單據</p>' : ''}`;
    $$('#pdtbl tbody tr').forEach(tr => tr.onclick = () => pDocDrawer(tr.dataset.pdoc));
  };
  $('#pdq').oninput = e => { if (ord) pSoQuery = e.target.value; else pDocQuery = e.target.value; draw(); };
  $$('[data-pdt]').forEach(b => b.onclick = () => { if (ord) pSoTab = b.dataset.pdt; else pDocType = b.dataset.pdt; partsDocsPage(ord); });
  $$('[data-pnew]').forEach(b => b.onclick = () => pDocForm(b.dataset.pnew));
  if ($('#soStamp')) $('#soStamp').onclick = stampDrawer;
  draw();
}
function pDocDrawer(id) {
  const o = pData.docs.find(x => x.id === id); if (!o) return;
  const d = $('#drawer'); d.classList.add('wide');
  const head = o.type === '盤點' ? '<th class="num">帳面</th><th class="num">實盤</th><th class="num">差異</th>' : `<th class="num">數量</th>${pDocMoney(o) ? `<th class="num">${pIsSell(o.type) ? '售價' : '單價'}</th><th class="num">小計</th>` : ''}${o.type === '調整' ? '<th>原因</th>' : ''}`;
  d.innerHTML = `<div class="d-head"><b class="num">${esc(o.id)}</b>${pTypeBadge(o)}${pBadge(o.status, PDOC_STATUS_COLOR[o.status])}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card" style="display:flex;gap:8px;flex-wrap:wrap">${o.type === '訂購' ? `<button class="btn btn-dark btn-sm" data-soprint="customer">🖨 列印${pSoName(o)}（客戶聯）</button><button class="btn btn-ghost btn-sm" data-soprint="shop">門市存聯</button>` : `<button class="btn btn-dark btn-sm" id="pdprint">🖨 列印${esc(o.type)}單</button>${o.type === '進貨' && o.status !== '已作廢' ? '<button class="btn btn-ghost btn-sm" id="pdlabel">🏷 列印條碼標籤</button>' : ''}`}</div>
      ${pPickCard(o)}
      <div class="card"><dl class="kv"><dt>單據日期</dt><dd>${esc(o.date)}</dd><dt>${o.type === '調撥' ? '撥出 → 撥入' : '倉庫'}</dt><dd>${pDocWhHTML(o)}</dd>
        ${o.supplier ? `<dt>廠商</dt><dd>${esc(o.supplier)}</dd>` : ''}${o.customer ? `<dt>客戶</dt><dd>${esc(o.customer)}${o.phone ? `<div class="small num">${esc(o.phone)}</div>` : ''}${o.address ? `<div class="small">${esc(o.address)}</div>` : ''}</dd>` : ''}<dt>建立</dt><dd>${esc(o.createdAt)}・${esc(o.by)}</dd>
        ${o.type === '訂購' ? `<dt>取貨方式</dt><dd>${esc(pShip(o))}</dd>${o.email ? `<dt>Email</dt><dd>${esc(o.email)}<div class="small muted">到貨自動寄信：${o.notify ? '開' : '關'}</div></dd>` : ''}${o.mailLog ? `<dt>寄信紀錄</dt><dd>${o.mailLog.split('\n').slice(0, 3).map(l => `<div class="small"${/失敗/.test(l) ? ' style="color:#e5484d"' : ''}>${esc(l)}</div>`).join('')}</dd>` : ''}<dt>預計到貨</dt><dd>${esc(o.due || '未定')}</dd>` : ''}${o.ref ? `<dt>${o.type === '訂購' ? '出貨單' : '訂購單'}</dt><dd><a href="javascript:void 0" class="num" data-pdref="${esc(o.ref)}">${esc(o.ref)} ›</a></dd>` : ''}
        ${o.recvAt ? `<dt>驗收</dt><dd>${esc(o.recvAt)}・${esc(o.recvBy)}</dd>` : ''}${o.note ? `<dt>備註</dt><dd>${esc(o.note)}</dd>` : ''}
        ${o.voidAt ? `<dt>${o.type === '訂購' ? '取消' : '作廢'}</dt><dd>${esc(o.voidAt)}・${esc(o.voidBy)}<div class="small muted">原因：${esc(o.voidReason)}</div></dd>` : ''}${o.pickSign ? `<dt>取貨簽名</dt><dd><img class="sig-img" data-photo="${esc(o.pickSign)}" alt="取貨簽名"><div class="small muted">${esc(o.pickAt || '')}</div></dd>` : ''}</dl></div>
      <div class="card"><h3>品項（${o.items.length}）</h3><table class="table" style="box-shadow:none;margin:0"><thead><tr><th>零件</th>${head}</tr></thead><tbody>
        ${o.items.map(it => `<tr><td>${it.pid ? `<b class="num">${esc(it.pid)}</b><div class="sub">${esc(it.name)}</div>` : `<b>${esc(it.name)}</b><div class="sub">未建檔商品</div>`}</td>${o.type === '盤點' ? `<td class="num">${it.sys}</td><td class="num">${it.counted}</td><td class="num" style="color:${it.diff < 0 ? '#e5484d' : it.diff > 0 ? '#1a7f37' : ''}">${pSigned(it.diff)}</td>`
          : `<td class="num">${o.type === '調整' ? pSigned(it.qty) : it.qty} <span class="sub">${esc(it.unit || '')}</span></td>${pDocMoney(o) ? `<td class="num">$${money(it.price)}</td><td class="num">$${money(it.price * it.qty)}</td>` : ''}${o.type === '調整' ? `<td>${esc(it.reason || '')}</td>` : ''}`}</tr>`).join('')}
        ${pDocMoney(o) ? `<tr><td colspan="3"><b>合計</b></td><td class="num"><b>$${money(o.total)}</b></td></tr>` : ''}</tbody></table></div>
      ${pDocPayCard(o)}${o.type === '訂購' ? pOrderCard(o) : ''}
      ${PDOC_AR[o.type] ? '<div class="card" id="pdPhotos"></div>' : ''}
      ${P('edit_parts') && o.status !== '已作廢' && o.type !== '訂購' ? `<div class="card">
        ${o.type === '調撥' && o.status === '在途' ? `<p class="small muted" style="margin:0 0 8px">${esc(o.wh)} 收到貨、點清數量後按驗收，數量才會進 ${esc(o.wh)} 的庫存。</p><button class="btn btn-dark btn-block" id="pdrecv">✅ 驗收入庫（${esc(o.wh)}）</button>` : ''}
        <button class="btn btn-ghost btn-block" id="pdvoid" style="margin-top:8px;color:#e5484d;border-color:#f3c2c2">作廢這張單據</button>
        <p class="small muted" style="margin:6px 0 0">作廢會把這張單據造成的庫存變動全部退回（${o.type === '調撥' ? (o.status === '在途' ? '撥出倉加回' : '撥出倉加回、撥入倉扣回') : '反向異動'}），單據保留並標示已作廢。</p></div>` : ''}
    </div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  const upd = async (action, body, msg) => {
    try { const r = await api(action, body); await pReload(); toast(msg); pDocDrawer(r.doc.id); pRerender(); }
    catch (x) { if (x.auth) return start(); toast(x.message); }
  };
  if ($('#pdprint', d)) $('#pdprint', d).onclick = () => pPrintDoc(o);
  if ($('#pdlabel', d)) $('#pdlabel', d).onclick = () => labelDialog(o.items, `${o.id} 條碼標籤`);
  $$('[data-soprint]', d).forEach(b => b.onclick = () => orderPreview(o, b.dataset.soprint));
  $$('[data-pdref]', d).forEach(a => a.onclick = e => { e.preventDefault(); if (pData.docs.some(x => x.id === a.dataset.pdref)) pDocDrawer(a.dataset.pdref); else toast('這張單據比較舊，沒有載入'); });
  if (o.type === '訂購') pOrderBind(d, o);
  if (o.pickSign) loadPhotos(d);
  if ($('#pdPhotos', d)) pDocPhotoCard($('#pdPhotos', d), o);
  if ($('#pdPay', d)) $('#pdPay', d).onclick = () => pPayDrawer(PDOC_AR[o.type], pPartyKey(o), o.id);
  $$('[data-payvoid]', d).forEach(b => b.onclick = () => pPayVoid(b.dataset.payvoid, () => pDocDrawer(o.id)));
  if ($('#pdrecv', d)) $('#pdrecv', d).onclick = async e => {
    const btn = e.currentTarget;
    if (!(await ask(`驗收調撥單 ${o.id}？\n\n${o.items.map(it => `${it.name} ×${it.qty}`).join('\n')}\n\n確認後會進 ${o.wh} 的庫存。`, '確定驗收'))) return;
    btn.disabled = true; upd('partsReceive', { id: o.id }, '已驗收，' + o.wh + ' 庫存已入帳');
  };
  if ($('#pdvoid', d)) $('#pdvoid', d).onclick = async () => {
    const reason = await askReason(`作廢${o.type}單 ${o.id}？\n\n庫存變動會全部退回，會留下紀錄。`, '確定作廢');
    if (reason) upd('partsDocVoid', { id: o.id, reason }, '已作廢，庫存已退回');
  };
}
/** 建立單據的表單 */
function pDocForm(type, pre = {}) {
  if (!(type === '訂購' ? canOrder() : P('edit_parts'))) return;
  const sell = pIsSell(type), ord = type === '訂購', edit = pre.order; // edit：修改已建立的訂購單
  const whs = pWhs();
  const st = { date: localDay(), wh: pre.wh || (type === '調撥' ? whs[1] : whs[0]) || '', from: pre.from || whs[0], supplier: pre.supplier || '', customer: '', payNow: '', photos: [], phone: '', address: '', note: '', items: (pre.items || []).map(x => ({ ...x })), due: '', deposit: '', depPay: '現金', kind: '訂購', ship: '門市取貨', email: '', notify: true };
  if (ord && SHOP && whs.includes(CFG.STORE_NAME)) st.wh = CFG.STORE_NAME; // 門市工作台開單：預設從門市出貨
  if (edit) Object.assign(st, { date: edit.date, wh: edit.wh, customer: edit.customer, phone: edit.phone, address: edit.address, note: edit.note, kind: edit.kind || '訂購', ship: pShip(edit), email: edit.email || '', notify: edit.email ? !!edit.notify : true, due: edit.due, deposit: edit.deposit || '', depPay: edit.depPay || '現金', items: edit.items.map(x => ({ ...x })) });
  const reqId = 'pd' + Date.now() + Math.random().toString(36).slice(2, 8);
  const d = $('#drawer'); d.classList.add('wide');
  const sups = pPartyNames('廠商');
  st.supNew = !!st.supplier && !sups.some(c => pNorm(c) === pNorm(st.supplier)); // 不在清單裡的名稱：直接顯示輸入框
  const sum = () => type === '進貨' || sell ? st.items.reduce((t, it) => t + numv(it.qty) * numv(it.price), 0) : 0;
  const lineP = it => pPart(it.pid) || { id: it.pid, name: it.name || '?', unit: it.unit || '' };
  const lineInfo = it => { const p = lineP(it); return !it.pid ? '未建檔商品，不扣庫存' : type === '出貨' && numv(it.qty) > pQty(p.id, st.wh) ? `<b style="color:#e5484d">${esc(st.wh)} 只有 ${pQty(p.id, st.wh)}</b>` : type === '調撥' ? `${esc(st.from)} 現有 ${pQty(p.id, st.from)}` : `${esc(st.wh)} 現有 ${pQty(p.id, st.wh)}`; };
  const lineHTML = (it, j) => {
    const p = lineP(it);
    return `<div class="pd-line">
      <div><b class="num">${esc(p.id)}</b> ${esc(p.name)}<div class="sub small muted"><span data-pinfo="${j}">${lineInfo(it)}</span> ${it.pid ? esc(p.unit) : ''}</div></div>
      ${type === '盤點' ? `<label class="small">實盤 <input class="input num" data-pc="${j}" inputmode="numeric" value="${esc(it.counted ?? '')}" style="width:80px" placeholder="${pQty(p.id, st.wh)}"></label>`
        : `<label class="small">${type === '調整' ? '＋／−' : '數量'} <input class="input num" data-pqn="${j}" inputmode="${type === '調整' ? 'text' : 'numeric'}" value="${esc(it.qty ?? '')}" style="width:76px" placeholder="${type === '調整' ? '-1' : '1'}"></label>`}
      ${sell ? `<label class="small">售價 <input class="input num" data-pp="${j}" inputmode="numeric" value="${esc(it.price ?? '')}" style="width:86px"></label>`
        : type === '進貨' && pCost() ? `<label class="small">單價 <input class="input num" data-pp="${j}" inputmode="numeric" value="${esc(it.price ?? '')}" style="width:86px"></label>`
        : type === '調整' ? `<select class="input" data-pr="${j}" style="width:120px"><option value="">原因…</option>${pData.reasons.map(r => `<option ${r === it.reason ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : '<span></span>'}
      <button type="button" class="ph-del static" data-pdel="${j}" aria-label="刪除">✕</button></div>`;
  };
  const draw = () => {
    const cats = [...new Set(pData.parts.filter(p => !p.disabled).map(p => p.category).filter(Boolean))];
    d.innerHTML = `<div class="d-head"><b>${edit ? `修改${pSoName(st)} ${esc(edit.id)}` : ord ? `新增${pSoName(st)}` : `新增${type}單`}</b>${pTypeBadge({ type, kind: st.kind })}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card">
      ${ord ? `<div class="field"><span>類別</span><div class="tabs" style="margin:0">${[['訂購', '正式訂購'], ['預購', '預購']].map(([k, l]) => `<button type="button" data-sokind="${k}" class="${st.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div><small class="muted">${st.kind === '預購' ? '商品還沒到貨或還沒上市，單據會印「商品預購單」和預購條款' : '有現貨或已向廠商確認可以訂到，單據會印「商品訂購單」'}</small></div>` : ''}
      <div class="grid2"><label class="field"><span>單據日期</span><input class="input" type="date" id="pdDate" value="${esc(st.date)}"></label>
      ${sell ? `<label class="field"><span>客戶（店家或客人）*</span><input class="input" id="pdCus" list="pdcus" value="${esc(st.customer)}" placeholder="例：○○通訊"><datalist id="pdcus">${pPartyNames('客戶').map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>`
        : type === '進貨' ? `<div class="field"><span>廠商名稱 *</span><select class="input" id="pdSupSel" aria-label="廠商名稱"><option value="">請選擇廠商</option>${sups.map(c => `<option value="${esc(c)}" ${!st.supNew && pNorm(c) === pNorm(st.supplier) ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new" ${st.supNew ? 'selected' : ''}>＋ 新增廠商…</option></select>
          <input class="input" id="pdSup" value="${esc(st.supplier)}" maxlength="40" placeholder="輸入新廠商名稱" aria-label="新廠商名稱" style="margin-top:8px" ${st.supNew ? '' : 'hidden'}></div>` : '<span></span>'}</div>
      ${type === '進貨' || sell ? '<p class="small muted" id="pdPartyHint" style="margin:-4px 0 10px"></p>' : ''}
      ${type === '調撥' ? `<div class="grid2"><label class="field"><span>撥出倉（存檔立即扣）</span><select class="input" id="pdFrom">${whs.map(w => `<option ${w === st.from ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>
        <label class="field"><span>撥入倉（驗收後入帳）</span><select class="input" id="pdWh">${whs.map(w => `<option ${w === st.wh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label></div>`
        : `${sell ? `<div class="grid2"><label class="field"><span>客戶電話（選填）</span><input class="input num" id="pdPh" inputmode="tel" value="${esc(st.phone)}"></label>
          ${ord ? `<label class="field"><span>客戶 Email（選填）</span><input class="input" id="pdMail" type="email" inputmode="email" autocapitalize="off" spellcheck="false" value="${esc(st.email)}"></label></div>
          <label class="chk" style="display:flex;gap:10px;align-items:flex-start;margin:0 0 16px"><input type="checkbox" id="pdNotify" ${st.notify ? 'checked' : ''} style="width:20px;height:20px;flex:none;margin:1px 0 0"><span>商品到貨時自動寄信通知客戶<br><small class="muted">按「商品已到貨」時寄出，要有填 Email 才會寄</small></span></label>
          <div class="field"><span>取貨方式</span><div class="tabs" style="margin:0">${[['門市取貨', '門市取貨'], ['宅配寄送', '宅配寄送']].map(([k, l]) => `<button type="button" data-soship="${k}" class="${st.ship === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          ${st.ship === '宅配寄送' ? `<label class="field"><span>寄送地址 *</span><input class="input" id="pdAd" value="${esc(st.address)}"></label>` : ''}` : `<label class="field"><span>送貨地址（選填）</span><input class="input" id="pdAd" value="${esc(st.address)}"></label></div>`}` : ''}
          <label class="field"><span>${type === '進貨' ? '入庫倉庫' : type === '出貨' ? '出貨倉庫（存檔立即扣）' : ord ? '從哪個倉庫出貨' : '倉庫'}</span><select class="input" id="pdWh">${whs.map(w => `<option ${w === st.wh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>`}
      ${ord ? `<label class="field"><span>預計到貨日（選填）</span><input class="input" type="date" id="pdDue" value="${esc(st.due)}"></label>` : ''}
      <label class="field"><span>備註</span><input class="input" id="pdNote" value="${esc(st.note)}"></label></div>
      <div class="card"><h3>${ord ? '訂購商品' : '品項'}</h3>
        <div style="display:flex;gap:8px"><input class="input" id="pdAdd" placeholder="${ord ? '選零件，或直接輸入商品名稱' : '輸入編號／品名，或掃描條碼後按 Enter'}" style="flex:1"><button type="button" class="btn btn-ghost btn-sm" id="pdAddBtn">加入</button></div>
        ${ord ? '<p class="small muted" style="margin:6px 0 0">清單沒有的商品直接打名稱按「加入」，例：iPhone 17 藍色 256G。</p>' : ''}
        ${type === '盤點' ? `<div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap"><span class="small muted">一次載入：</span><select class="input" id="pdCat" style="max-width:200px"><option value="">全部零件</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select><button type="button" class="btn btn-ghost btn-sm" id="pdLoad">載入</button></div>
          <p class="small muted" style="margin:6px 0 0">實盤留空的品項不會存；存檔時以當下帳面數計算差異。</p>` : ''}
        <div id="pdLines" style="margin-top:8px">${st.items.length ? st.items.map(lineHTML).join('') : '<p class="small muted">還沒有品項</p>'}</div>
        ${sell || (type === '進貨' && pCost()) ? `<p style="text-align:right;margin:10px 0 0">合計 <b class="num" id="pdTotal"></b></p>` : ''}</div>
      ${ord ? `<div class="card"><h3>訂金</h3><div class="grid2"><label class="field"><span>已收訂金（沒收就留空）</span><input class="input num" id="pdDep" inputmode="numeric" value="${esc(st.deposit)}"></label>
        <label class="field"><span>付款方式</span><select class="input" id="pdDepPay">${pData.payMethods.map(m => `<option ${m === st.depPay ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label></div>
        <p class="small muted" style="margin:0">尾款 <b class="num" id="pdRest"></b>　出貨時訂金會自動抵掉。這裡只記帳，不會動到門市現金或 POS。</p></div>` : ''}
      ${PDOC_AR[type] ? '<div class="card" id="pdPhotos"></div>' : ''}
      <div class="card">${PDOC_AR[type] && pCanPay(PDOC_AR[type]) ? `<label class="field"><span>${type === '進貨' ? '付款' : '收款'}</span><select class="input" id="pdPayNow"><option value="">還沒${type === '進貨' ? '付（記入應付帳款）' : '收（記入應收帳款）'}</option>${pData.payMethods.map(m => `<option value="${esc(m)}" ${m === st.payNow ? 'selected' : ''}>已${type === '進貨' ? '付' : '收'}清：${esc(m)}</option>`).join('')}</select></label>` : ''}
        <button class="btn btn-dark btn-block" id="pdSave" >${ord ? (edit ? '儲存修改' : '存檔（不扣庫存）') : `存檔（${{ '進貨': '立即入庫', '出貨': '立即扣庫存', '調撥': '撥出倉立即扣，對方驗收後入帳', '調整': '立即調整庫存', '盤點': '依差異調整庫存' }[type]}）`}</button><p class="err" id="pdErr"></p></div>
    </div>`;
    d.classList.add('show'); $('#scrim').classList.add('show');
    $('.d-close', d).onclick = closeDrawer;
    const keep = () => { st.date = $('#pdDate', d).value; st.note = $('#pdNote', d).value; if ($('#pdSup', d)) st.supplier = $('#pdSup', d).value; if ($('#pdPayNow', d)) st.payNow = $('#pdPayNow', d).value;
      if ($('#pdCus', d)) { st.customer = $('#pdCus', d).value; st.phone = $('#pdPh', d).value; if ($('#pdAd', d)) st.address = $('#pdAd', d).value; if (ord) { st.email = $('#pdMail', d).value.trim(); st.notify = $('#pdNotify', d).checked; } }
      if (ord) { st.due = $('#pdDue', d).value; st.deposit = $('#pdDep', d).value; st.depPay = $('#pdDepPay', d).value; } };
    const showSum = () => { const nt = v => 'NT$ ' + (v ? money(v) : 0); if ($('#pdTotal', d)) $('#pdTotal', d).textContent = nt(sum()); if (ord) $('#pdRest', d).textContent = nt(Math.max(0, sum() - numv($('#pdDep', d).value))); };
    $$('[data-sokind]', d).forEach(b => b.onclick = () => { keep(); st.kind = b.dataset.sokind; draw(); });
    $$('[data-soship]', d).forEach(b => b.onclick = () => { keep(); st.ship = b.dataset.soship; if (st.ship === '宅配寄送' && !st.address) st.address = (pPartyBy('客戶', st.customer) || {}).address || ''; draw(); });
    if (ord) $('#pdDep', d).oninput = showSum;
    showSum();
    if ($('#pdPhotos', d)) pPhotoForm($('#pdPhotos', d), st, type);
    const nameIn = $('#pdSup', d) || $('#pdCus', d);
    if (nameIn) {
      const kind = type === '進貨' ? '廠商' : '客戶';
      const hint = () => { const v = nameIn.value.trim(), p = pPartyBy(kind, v); $('#pdPartyHint', d).textContent = !v ? '' : !p ? `新${kind}：存檔時會自動建檔，之後可到「客戶／廠商」補資料` : p.disabled ? `⚠️ 這個${kind}已設為暫停往來，不能開單` : [p.id, p.payTerm, p.payDay ? `每月 ${p.payDay} 日結帳` : '', p.contact, p.phone || p.mobile].filter(Boolean).join('・'); };
      nameIn.addEventListener('input', hint);
      nameIn.addEventListener('change', () => { const p = kind === '客戶' && pPartyBy(kind, nameIn.value); if (p) { if (!$('#pdPh', d).value) $('#pdPh', d).value = p.phone || p.mobile || ''; if ($('#pdAd', d) && !$('#pdAd', d).value) $('#pdAd', d).value = p.address || ''; if ($('#pdMail', d) && !$('#pdMail', d).value) $('#pdMail', d).value = p.email || ''; } hint(); });
      hint();
      if ($('#pdSupSel', d)) $('#pdSupSel', d).onchange = e => {
        st.supNew = e.target.value === '__new';
        nameIn.value = st.supNew ? '' : e.target.value; nameIn.hidden = !st.supNew; hint();
        if (st.supNew) nameIn.focus();
      };
    }
    $('#pdWh', d).onchange = e => { keep(); st.wh = e.target.value; draw(); };
    if ($('#pdFrom', d)) $('#pdFrom', d).onchange = e => { keep(); st.from = e.target.value; draw(); };
    const add = () => {
      const inp = $('#pdAdd', d), v = inp.value, p = pResolve(v);
      inp.value = ''; // 先清空：重畫時舊輸入框失焦觸發 change，不會再加一次
      if (!p && ord && v.trim()) { keep(); st.items.push({ pid: '', name: v.trim().slice(0, 80), unit: '個', qty: 1, price: '' }); draw(); $('#pdAdd', d).focus(); return; }
      if (!p) { if (v.trim()) { toast('找不到這個零件'); inp.value = v; } return; }
      keep();
      const ex = st.items.find(it => it.pid === p.id);
      if (ex) { if (type !== '盤點') ex.qty = numv(ex.qty) + 1; }
      else st.items.push(type === '盤點' ? { pid: p.id, counted: '' } : { pid: p.id, qty: type === '調整' ? '' : 1, price: type === '進貨' ? (p.cost ?? '') : sell ? (p.price || '') : undefined, reason: '' });
      draw(); $('#pdAdd', d).focus();
    };
    $('#pdAdd', d).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#pdAdd', d).onchange = () => { if ($('#pdAdd', d) && pResolve($('#pdAdd', d).value)) add(); };
    $('#pdAddBtn', d).onclick = add;
    pCombo($('#pdAdd', d), pComboParts, add);
    if ($('#pdLoad', d)) $('#pdLoad', d).onclick = () => {
      keep(); const c = $('#pdCat', d).value;
      pData.parts.filter(p => !p.disabled && (!c || p.category === c) && !st.items.some(it => it.pid === p.id)).forEach(p => st.items.push({ pid: p.id, counted: '' }));
      draw();
    };
    $$('[data-pqn]', d).forEach(el => el.oninput = () => { const i = +el.dataset.pqn; st.items[i].qty = el.value; $(`[data-pinfo="${i}"]`, d).innerHTML = lineInfo(st.items[i]); showSum(); });
    $$('[data-pp]', d).forEach(el => el.oninput = () => { st.items[+el.dataset.pp].price = el.value; showSum(); });
    $$('[data-pc]', d).forEach(el => el.oninput = () => { st.items[+el.dataset.pc].counted = el.value; });
    $$('[data-pr]', d).forEach(el => el.onchange = () => { st.items[+el.dataset.pr].reason = el.value; });
    $$('[data-pdel]', d).forEach(b => b.onclick = () => { keep(); st.items.splice(+b.dataset.pdel, 1); draw(); });
    $('#pdSave', d).onclick = async e => {
      keep();
      const btn = e.currentTarget, perr = m => { $('#pdErr', d).textContent = m || ''; };
      const items = type === '盤點' ? st.items.filter(it => String(it.counted).trim() !== '').map(it => ({ pid: it.pid, counted: Number(it.counted) }))
        : st.items.map(it => ({ pid: it.pid, ...(it.pid ? {} : { name: it.name, unit: it.unit }), qty: Number(String(it.qty).trim()), price: it.price, reason: it.reason }));
      if (!items.length) return perr(type === '盤點' ? '請填寫至少一項實盤數量' : '請加入品項');
      const bad = items.find(it => type === '盤點' ? !(it.counted >= 0) || Math.round(it.counted) !== it.counted : !it.qty || Math.round(it.qty) !== it.qty || (type !== '調整' && it.qty < 0));
      if (bad) return perr(`${(pPart(bad.pid) || bad).name || bad.pid}：數量要是${type === '調整' ? '非 0 的' : '正'}整數`);
      if (type === '調整' && items.some(it => !it.reason)) return perr('每一項都要選調整原因');
      if (sell && !st.customer.trim()) return perr('請填寫客戶');
      if (type === '進貨' && !st.supplier.trim()) return perr(st.supNew ? '請輸入新廠商名稱' : '請選擇廠商');
      if (ord && st.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(st.email)) return perr('Email 格式不正確');
      if (ord && st.ship === '宅配寄送' && !st.address.trim()) return perr('宅配寄送請填寫寄送地址');
      if (ord && numv(st.deposit) > sum()) return perr('訂金超過總額');
      if (sell && items.some(it => String(it.price ?? '').trim() === '')) return perr('請填寫每一項的售價（免費請填 0）');
      if (type === '盤點') {
        const diffs = items.filter(it => it.counted !== pQty(it.pid, st.wh));
        if (!diffs.length) return perr('實盤數量和帳面都一樣，不用存檔');
        if (!(await ask(`盤點 ${st.wh}：${diffs.length} 項有差異\n\n${diffs.slice(0, 15).map(it => `${(pPart(it.pid) || {}).name}：帳面 ${pQty(it.pid, st.wh)} → 實盤 ${it.counted}`).join('\n')}${diffs.length > 15 ? '\n…' : ''}\n\n存檔後庫存會改成實盤數量。`, '確定存檔'))) return;
      }
      const lim = type === '出貨' && !st.payNow && pPartyBy('客戶', st.customer);
      if (lim && lim.limit) {
        const owe = pOpenDocs('應收').filter(o => pPartyKey(o) === lim.id).reduce((t, o) => t + pLeft(o), 0), now = items.reduce((t, it) => t + it.qty * numv(it.price), 0);
        if (owe + now > lim.limit && !(await ask(`${lim.name} 的信用額度是 NT$ ${money(lim.limit)}\n目前未收 NT$ ${money(owe)}，加上這張共 NT$ ${money(owe + now)}，已超過額度。\n\n仍要出貨？`, '仍要出貨'))) return;
      }
      btn.disabled = true; btn.textContent = st.photos.length ? '上傳照片、存檔中…' : '存檔中…'; perr();
      try {
        if (ord) {
          const r = await api('partsOrderSave', { requestId: reqId, id: edit ? edit.id : '', doc: { kind: st.kind, ship: st.ship, email: st.email, notify: st.notify, date: st.date, due: st.due, wh: st.wh, customer: st.customer, phone: st.phone, address: st.ship === '宅配寄送' ? st.address : '', note: st.note, deposit: numv(st.deposit), depPay: st.depPay, items } });
          await pReload(); toast(edit ? '已儲存' + pSoName(r.doc) : `已建立${pSoName(r.doc)} ${r.doc.id}`); pDocDrawer(r.doc.id); pRerender(); return;
        }
        const photos = await stagedList(st.photos);
        const r = await api('partsDocSave', { requestId: reqId, doc: { type, date: st.date, wh: st.wh, from: st.from, supplier: st.supplier, customer: st.customer, phone: st.phone, address: st.address, note: st.note, payNow: st.payNow, photos, items } });
        (r.doc.photos || []).forEach((id, i) => { if (st.photos[i]) photoCache[id] = st.photos[i]; });
        await pReload(); toast(`已建立${type}單 ${r.doc.id}`); pDocDrawer(r.doc.id);
        if (location.hash !== '#parts/docs') location.hash = '#parts/docs'; else pRerender();
        if (type === '進貨') labelDialog(r.doc.items, `${r.doc.id} 條碼標籤`); // 進貨完直接帶入品項和數量
      } catch (x) { if (x.auth) return start(); perr(x.message); btn.disabled = false; btn.textContent = '存檔'; }
    };
  };
  draw();
}

/** 列印單據（出貨單給客人簽收；進貨、調撥單可附在貨上） */
function pPrintDoc(o) {
  const money2 = pDocMoney(o), td = 'border:1px solid #bbb;padding:6px 8px;font-size:13px';
  const rows = o.items.map((it, i) => `<tr><td style="${td};text-align:center">${i + 1}</td><td style="${td}">${esc(it.pid)}</td><td style="${td}">${esc(it.name)}</td>
    <td style="${td};text-align:right">${o.type === '盤點' ? `${it.sys} → ${it.counted}` : (o.type === '調整' ? pSigned(it.qty) : it.qty) + ' ' + esc(it.unit || '')}</td>
    ${money2 ? `<td style="${td};text-align:right">${money(it.price)}</td><td style="${td};text-align:right">${money(it.price * it.qty)}</td>` : o.type === '調整' ? `<td style="${td}">${esc(it.reason || '')}</td>` : ''}</tr>`).join('');
  const kv = [['單號', o.id], ['日期', o.date], o.type === '調撥' ? ['撥出 → 撥入', pDocWhText(o)] : ['倉庫', o.wh], o.supplier && ['廠商', o.supplier], o.customer && ['客戶', o.customer], o.phone && ['電話', o.phone], o.address && ['送貨地址', o.address], o.ref && ['訂購單號', o.ref], o.note && ['備註', o.note], ['經手人', o.by]].filter(Boolean);
  const sign = o.type === '出貨' ? ['出貨人', '客戶簽收'] : o.type === '調撥' ? ['撥出人', '驗收人'] : ['經手人', '覆核'];
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(o.type)}單 ${esc(o.id)}</title><style>@page{size:A4;margin:14mm}body{font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif;color:#111}</style></head><body>
    <table style="width:100%;border-collapse:collapse"><tr><td><div style="font-size:12px;color:#666">佛斯特先生 FirstFix</div><div style="font-size:24px;font-weight:800">零件${esc(o.type)}單</div></td>
      <td style="text-align:right;vertical-align:bottom"><b style="font-size:16px">${esc(o.id)}</b>${['已作廢', '已取消'].includes(o.status) ? `<div style="color:#e5484d;font-weight:700">${o.status}</div>` : ''}</td></tr></table>
    <table style="width:100%;border-collapse:collapse;margin:12px 0">${kv.map(([k, v]) => `<tr><th style="${td};background:#f5f5f7;text-align:left;width:110px">${esc(k)}</th><td style="${td}">${esc(v)}</td></tr>`).join('')}</table>
    <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${td};background:#f5f5f7;width:32px">#</th><th style="${td};background:#f5f5f7;text-align:left">產品編號</th><th style="${td};background:#f5f5f7;text-align:left">品名</th><th style="${td};background:#f5f5f7;text-align:right">${o.type === '盤點' ? '帳面 → 實盤' : '數量'}</th>
      ${money2 ? `<th style="${td};background:#f5f5f7;text-align:right">${pIsSell(o.type) ? '售價' : '單價'}</th><th style="${td};background:#f5f5f7;text-align:right">小計</th>` : o.type === '調整' ? `<th style="${td};background:#f5f5f7;text-align:left">原因</th>` : ''}</tr></thead>
      <tbody>${rows}${money2 ? `<tr><td colspan="5" style="${td};text-align:right"><b>合計</b></td><td style="${td};text-align:right"><b>NT$ ${money(o.total)}</b></td></tr>` : ''}</tbody></table>
    <table style="width:100%;margin-top:40px"><tr>${sign.map(x => `<td style="width:50%;padding-right:24px"><div style="border-bottom:1px solid #111;height:48px"></div><div style="font-size:12px;margin-top:4px">${x}</div></td>`).join('')}</tr></table>
  </body></html>`;
  pPrintHTML(html);
}
function pPrintHTML(html) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300);
}

/* ---------- 條碼標籤：進貨單帶入、單獨列印，可選要不要印價格 ---------- */
const LB_SIZES = ['40x30', '50x30', '50x40', '60x40', '30x20'];
/** 標籤設定：每台裝置各自記（標籤紙尺寸跟著印表機走） */
const lbCfg = () => { let x = {}; try { x = JSON.parse(localStorage.getItem('lbCfg') || '{}') || {}; } catch (e) {} return { size: /^\d{2,3}x\d{2,3}$/.test(x.size) ? x.size : '40x30', price: x.price !== false, code: x.code !== false }; };
const lbSet = x => { try { localStorage.setItem('lbCfg', JSON.stringify({ ...lbCfg(), ...x })); } catch (e) {} };
const eanOk = s => /^[1-9]\d{12}$/.test(s) && (10 - s.slice(0, 12).split('').reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10) % 10 === +s[12];
/** EAN-13 → '1010…'（1＝黑線） */
function lbEan(s) {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'], P0 = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const inv = t => t.replace(/./g, c => c === '1' ? '0' : '1'), rev = t => t.split('').reverse().join(''), p = P0[+s[0]];
  return '101' + s.slice(1, 7).split('').map((c, i) => p[i] === 'L' ? L[+c] : rev(inv(L[+c]))).join('') + '01010' + s.slice(7).split('').map(c => inv(L[+c])).join('') + '101';
}
/** Code 128（原廠條碼、英數字）：偶數長度的純數字用 C 組，其他用 B 組；有中文等不能編碼的字回 null */
function lbC128(s) {
  if (!s || !/^[\x20-\x7e]+$/.test(s)) return null;
  const W = '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'.match(/.{6}/g);
  const c = s.length >= 4 && s.length % 2 === 0 && /^\d+$/.test(s), v = c ? [105, ...s.match(/../g).map(Number)] : [104, ...s.split('').map(x => x.charCodeAt(0) - 32)];
  v.push(v.reduce((t, x, i) => t + x * (i || 1), 0) % 103);
  return [...v.map(x => W[x]), '2331112'].map(w => w.split('').map((n, i) => (i % 2 ? '0' : '1').repeat(+n)).join('')).join('');
}
/** 條碼圖：線寬取印表機的整數點（203dpi 一點 0.125mm），太細會掃不到 → thin */
function lbBars(code, mm) {
  const ean = eanOk(code), bits = ean ? lbEan(code) : lbC128(code);
  if (!bits) return null;
  const quiet = ean ? 18 : 20, dots = Math.floor(mm / (bits.length + quiet) / 0.125), u = dots >= 1 ? Math.min(dots, 4) * 0.125 : mm / (bits.length + quiet);
  let r = ''; bits.replace(/1+/g, (m, i) => { r += `<rect x="${i}" y="0" width="${m.length}" height="10"/>`; return m; });
  return { thin: u < 0.24, svg: `<svg viewBox="0 0 ${bits.length} 10" preserveAspectRatio="none" shape-rendering="crispEdges" style="width:${+(bits.length * u).toFixed(3)}mm">${r}</svg>` };
}
/** 二手機庫存編號 → 13 碼店內條碼：編號直接印太長，40mm 標籤會掃不到。2＋來源（IN＝1／AR＝2／MS＝3）＋日期 6 碼＋流水 3 碼＋第幾台＋檢查碼；對不上格式的就用原編號 */
function devCode(sku) {
  const m = /^(IN|AR|MS)(\d{6})(\d{3})-(\d)$/.exec(String(sku || '')); if (!m) return String(sku || '');
  const b = '2' + { IN: 1, AR: 2, MS: 3 }[m[1]] + m[2] + m[3] + m[4];
  return b + (10 - b.split('').reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10) % 10;
}
/** 標籤上的商品名稱：型號＋容量＋顏色（型號裡已經有容量就不重複；線上估價的字不印） */
const devName = r => { const m = String(r.model || '').replace(/^【[^】]*】[^：]*：/, '').replace(/\s*；線上估價.*$/, '').trim(); return [m, r.capacity && !m.includes(r.capacity) ? r.capacity : '', r.color].filter(Boolean).join(' '); };
const lbItem = x => x.dev ? { id: x.dev.sku, name: devName(x.dev), title: devName({ ...x.dev, model: String(x.dev.model || '').replace(x.dev.capacity || '\n', '').trim(), capacity: '' }), spec: devSpec(x.dev), sn: devSn(x.dev), barcode: devCode(x.dev.sku), price: numv(x.dev.suggestCash), dev: 1 } : pPart(x.pid);
/** 標籤第二行起：容量・健康度、IMEI（15 碼）／序號；沒填的不印 */
const devNoBat = r => famOf(r.model, r.category) === 'Mac'; // MacBook 不印健康度（使用者要求）
const devSpec = r => [r.capacity, r.battery && !devNoBat(r) ? `健康度 ${r.battery}%` : ''].filter(Boolean).join('・');
const devSn = r => r.serial ? (/^\d{15}$/.test(r.serial) ? 'IMEI ' : '序號 ') + r.serial : '';
/** 二手機標籤：庫存資料卡、庫存勾選多台 */
const devLabelDialog = list => labelDialog(list.map(r => ({ dev: r, qty: 1 })), '二手機標籤');
const lbCss = (w, h) => { const k = Math.min(w / 40, h / 30); return `.lb{box-sizing:border-box;width:${w}mm;height:${h - 0.2}mm;padding:${(1.4 * k).toFixed(2)}mm 1mm;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:space-between;color:#000;background:#fff;text-align:center;font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif;line-height:1.2}
  .lb-n{font-size:${(3 * k).toFixed(2)}mm;font-weight:700;max-height:2.4em;overflow:hidden;width:100%;overflow-wrap:anywhere}.lb svg{flex:1 1 0;min-height:0;display:block;overflow:visible;margin:${(0.8 * k).toFixed(2)}mm 0 ${(0.3 * k).toFixed(2)}mm}
  .lb-c{font-size:${(2.5 * k).toFixed(2)}mm;letter-spacing:.04em}.lb-i{font-size:${(2.1 * k).toFixed(2)}mm}.lb-s{font-size:${(2.7 * k).toFixed(2)}mm;font-weight:600}.lb-w{font-size:${(2.1 * k).toFixed(2)}mm}.lb-i,.lb-c{white-space:nowrap}.lb-p{font-size:${(3.9 * k).toFixed(2)}mm;font-weight:800}`; };
function lbHTML(p, cfg) {
  const w = +cfg.size.split('x')[0], code = p.barcode || '2000000000008', b = lbBars(code, w);
  if (p.dev) { // 二手機：型號顏色、容量健康度、條碼、庫存編號、IMEI、售價
    const wide = p.spec.replace(/[^\x00-\x7f]/g, '00').length > 23;
    return `<div class="lb"><div class="lb-n">${esc(p.title)}</div>${p.spec ? `<div class="lb-s${wide ? ' lb-w' : ''}">${esc(p.spec).replace(/・(健康度 [^・]*)/g, '<wbr><span style="white-space:nowrap">・$1</span>')}</div>` : ''}${b ? b.svg : '<div>條碼有不能列印的字</div>'}<div class="lb-i">${esc(p.id)}</div>${p.sn ? `<div class="lb-c">${esc(p.sn)}</div>` : ''}${cfg.price && p.price ? `<div class="lb-p">NT$ ${money(p.price)}</div>` : ''}</div>`;
  }
  return `<div class="lb"><div class="lb-n">${esc(p.name)}</div>${b ? b.svg : '<div>條碼有不能列印的字</div>'}<div class="lb-c">${p.barcode ? esc(code) : '列印時產生'}</div>${cfg.code ? `<div class="lb-i">${esc(p.id)}</div>` : ''}${cfg.price && p.price ? `<div class="lb-p">NT$ ${money(p.price)}</div>` : ''}</div>`;
}
/** 列印條碼的視窗。items：[{pid, qty}]，qty＝要印幾張 */
function labelDialog(items = [], title = '列印條碼標籤') {
  const by = {}, list = [], devs = items.some(it => it.dev); items.forEach(it => { if (it.dev) return list.push({ ...it }); if (!pPart(it.pid)) return; if (by[it.pid]) by[it.pid].qty += numv(it.qty); else list.push(by[it.pid] = { pid: it.pid, qty: numv(it.qty) || 1 }); });
  const w = document.createElement('div'); w.className = 'ask-wrap'; document.body.appendChild(w);
  let custom = !LB_SIZES.includes(lbCfg().size);
  const count = () => list.reduce((t, x) => t + (numv(x.qty) || 0), 0);
  const draw = () => {
    const cfg = lbCfg(), [cw, ch] = cfg.size.split('x').map(Number), ps = list.map(lbItem), none = ps.filter(p => !p.barcode).length, noPrice = cfg.price ? ps.filter(p => !p.price).length : 0;
    const thin = ps.filter(p => { const b = p.barcode && lbBars(p.barcode, cw); return p.barcode && (!b || b.thin); }).length, z = Math.min(1.7, 300 / (cw * 96 / 25.4));
    w.innerHTML = `<div class="ask-box pos-box" role="dialog" aria-modal="true"><b style="font-size:18px">🏷 ${esc(title)}</b>
      <div style="display:${devs ? 'none' : 'flex'};gap:8px;margin:12px 0"><input class="input" id="lbAdd" placeholder="輸入編號／品名，或掃描條碼" style="flex:1;min-width:0"><button type="button" class="btn btn-ghost btn-sm" id="lbAddB">加入</button></div>
      <div style="max-height:32vh;overflow:auto${devs ? ';margin-top:12px' : ''}">${list.map((x, i) => `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #ececf0"><div style="flex:1;min-width:0"><b>${esc(ps[i].name)}</b><div class="small muted num">${esc(devs ? ps[i].id : ps[i].barcode || '還沒有條碼')}${cfg.price ? '・' + (ps[i].price ? '$' + money(ps[i].price) : devs ? '沒有建議售價' : '沒有售價') : ''}</div></div>
        <input class="input num" data-lq="${i}" inputmode="numeric" aria-label="張數" value="${esc(x.qty)}" style="width:72px;text-align:center"><span class="small">張</span><button type="button" class="ph-del static" data-lx="${i}" aria-label="移除">✕</button></div>`).join('') || '<p class="small muted" style="margin:12px 0">先加入要印條碼的零件</p>'}</div>
      <div style="display:flex;gap:10px 18px;align-items:center;flex-wrap:wrap;margin:12px 0">
        <div class="chips" role="radiogroup" aria-label="標籤價格" style="width:100%">${[[1, '有價格'], [0, '沒有價格']].map(([v, l]) => `<label class="chip"><input type="radio" name="lbP" value="${v}" ${!!cfg.price === !!v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <label style="display:${devs ? 'none' : 'flex'};gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="lbC" ${cfg.code ? 'checked' : ''}>顯示產品編號</label>
        <span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">標籤紙<select class="input" id="lbS" style="width:auto">${LB_SIZES.map(s => `<option value="${s}" ${!custom && s === cfg.size ? 'selected' : ''}>${s.replace('x', '×')} mm</option>`).join('')}<option value="c" ${custom ? 'selected' : ''}>自訂</option></select>
        ${custom ? `<input class="input num" id="lbW" inputmode="numeric" aria-label="寬 mm" value="${cw}" style="width:64px">×<input class="input num" id="lbH" inputmode="numeric" aria-label="高 mm" value="${ch}" style="width:64px">` : ''}</span></div>
      ${list.length ? `<style>${lbCss(cw, ch)}</style><div style="background:#f2f2f7;border-radius:12px;padding:12px;display:flex;justify-content:center"><div style="zoom:${z.toFixed(2)};box-shadow:0 1px 6px rgba(0,0,0,.2)">${lbHTML(ps[0], cfg)}</div></div>` : ''}
      ${none ? `<p class="small muted" style="margin:10px 0 0;text-align:left">${none} 項還沒有條碼，${P('edit_parts') ? '按列印時會自動產生，並存進零件主檔。' : '請有零件權限的人先產生。'}</p>` : ''}
      ${noPrice ? `<p class="small muted" style="margin:6px 0 0;text-align:left">${noPrice} ${devs ? '台沒有建議售價' : '項沒有填售價'}，標籤上不會印價格。</p>` : ''}
      ${devs && list.some(x => !x.dev.battery && !devNoBat(x.dev)) ? `<p class="small muted" style="margin:6px 0 0;text-align:left">${list.filter(x => !x.dev.battery && !devNoBat(x.dev)).length} 台沒有填電池健康度，標籤上不會印。</p>` : ''}
      ${devs && Math.min(cw / 40, ch / 30) < 0.9 && list.length ? '<p class="err" style="margin:6px 0 0;text-align:left">這個尺寸字很小，IMEI 可能看不清楚，建議用 40×30 以上。</p>' : ''}
      ${thin ? `<p class="err" style="margin:6px 0 0;text-align:left">${thin} 項的條碼太長，這個尺寸的線條太細，可能掃不到，請換寬一點的標籤紙。</p>` : ''}
      <p class="err" id="lbE" style="margin:8px 0;text-align:left"></p>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-lc>關閉</button><button type="button" class="btn btn-dark" id="lbGo">🖨 列印 <span id="lbN">${count()}</span> 張</button></div></div>`;
    const add = () => { const v = $('#lbAdd', w).value; if (!v.trim()) return; const p = pResolve(v); $('#lbAdd', w).value = ''; if (!p) return toast('找不到這個零件'); const x = list.find(y => y.pid === p.id); if (x) x.qty = numv(x.qty) + 1; else list.push({ pid: p.id, qty: 1 }); draw(); $('#lbAdd', w).focus(); };
    $('#lbAdd', w).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#lbAdd', w).onchange = () => { if ($('#lbAdd', w) && pResolve($('#lbAdd', w).value)) add(); };
    $('#lbAddB', w).onclick = add;
    if (!devs) pCombo($('#lbAdd', w), pComboParts, add);
    $$('[data-lq]', w).forEach(el => el.oninput = () => { list[+el.dataset.lq].qty = el.value; $('#lbN', w).textContent = count(); });
    $$('[data-lx]', w).forEach(b => b.onclick = () => { list.splice(+b.dataset.lx, 1); draw(); });
    $$('input[name=lbP]', w).forEach(x => x.onchange = () => { lbSet({ price: x.value === '1' }); draw(); $('input[name=lbP]:checked', w).focus({ preventScroll: true }); });
    $('#lbC', w).onchange = e => { lbSet({ code: e.target.checked }); draw(); };
    $('#lbS', w).onchange = e => { custom = e.target.value === 'c'; if (!custom) lbSet({ size: e.target.value }); draw(); };
    if (custom) ['#lbW', '#lbH'].forEach(k => { $(k, w).onchange = () => { const a = numv($('#lbW', w).value), b = numv($('#lbH', w).value); if (a < 20 || a > 120 || b < 15 || b > 120) return toast('寬 20～120、高 15～120 mm'); lbSet({ size: a + 'x' + b }); draw(); }; });
    $('[data-lc]', w).onclick = () => w.remove();
    $('#lbGo', w).onclick = async e => {
      const btn = e.currentTarget, er = m => { $('#lbE', w).textContent = m || ''; }, n = count(); er();
      if (!n) return er(devs ? '請填寫張數' : '請加入零件並填寫張數');
      if (list.some(x => String(x.qty).trim() !== '' && !/^\d+$/.test(String(x.qty).trim()))) return er('張數要填整數');
      if (n > 500) return er('一次最多印 500 張，請分批列印');
      const use = list.filter(x => numv(x.qty)), ids = use.filter(x => !lbItem(x).barcode).map(x => x.pid);
      if (ids.length) {
        if (!P('edit_parts')) return er('有零件還沒有條碼，請有零件權限的人先產生');
        btn.disabled = true; btn.textContent = '產生條碼中…';
        try {
          const r = await api('partsBatch', { ids, change: { barcode: 'AUTO' } }), m = new Map(r.parts.map(p => [p.id, p]));
          pData.parts = pData.parts.map(p => m.get(p.id) || p);
          if (ids.some(id => !(pPart(id) || {}).barcode)) await pReload();
        } catch (x) { if (x.auth) { w.remove(); return start(); } draw(); return er(x.message); }
        draw();
        if (ids.some(id => !(pPart(id) || {}).barcode)) return er('條碼沒有產生成功，請重新整理再試');
      }
      const bad = use.find(x => !lbBars(lbItem(x).barcode, 40)); if (bad) return er(`${lbItem(bad).name}：條碼裡有不能列印的字，請先修改`);
      labelPrint(use);
    };
  };
  draw();
}
function labelPrint(list) {
  const cfg = lbCfg(), [w, h] = cfg.size.split('x').map(Number);
  pPrintHTML(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>條碼標籤</title><style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0}${lbCss(w, h)}.lb{break-after:page;break-inside:avoid}.lb:last-child{break-after:auto}</style></head><body>${list.map(x => lbHTML(lbItem(x), cfg).repeat(numv(x.qty))).join('')}</body></html>`);
}

/* ---------- 客戶訂購單 ---------- */
/* 條款與後端 ORDER_TERMS_ 相同（PDF 用），改一邊要一起改 */
const ORDER_TERMS = kind => [
  ['訂金尾款', '訂金可抵總價，尾款於取貨或出貨前付清。'],
  ['到貨時間', (kind === '預購' ? '本單為預購，商品尚未到貨或上市。' : '') + '預計到貨日為預估，到貨後由門市通知。無法如期交貨時可另約日期；約定不成，客戶可取消並全額退款。'],
  ['取貨核對', '門市取貨請出示本單，當場核對商品後簽收；宅配請於收到後儘速核對。'],
  ['逾期未取', '到貨通知後逾期未取貨或未付尾款，經門市再次通知期限仍未辦理，門市可取消訂購，訂金依「取消退款」處理。'],
  ['取消退款', '因門市或供貨因素無法交貨，全額退還已付款項。客戶要求取消時，依民法及消費者保護法處理；網路或電話訂購依法享有七日解約權。'],
  ['商品保固', '依原廠或門市標示的保固條件辦理，不影響客戶的法定權利。'],
  ['其他事項', '客戶資料僅用於本次訂購、聯絡、交貨及保固。本單一式二份，雙方各執一份。'],
];
/** 訂購時客戶不用簽名，門市取貨時才簽收：取貨前客戶聯不留簽名欄，門市存聯留一格 */
function orderPickSign(o, shop, sign, img) {
  if (shop === 'sign') return `<td data-signcell><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:16px">取貨簽收</b><button type="button" class="link" data-signclear style="font-size:14px">清除重簽</button></div>
    <div class="so-padwrap"><canvas class="sig-pad sig-big so-pad" width="900" height="520"></canvas><span class="so-hint">請在這裡簽名</span></div><div style="font-size:12px;margin-top:6px;color:#6e6e73">${esc(o.customer)}</div></td>`;
  if (o.pickSign) return sign('取貨簽收', `${o.customer}・${o.pickAt || ''}`, img);
  return shop && o.ship !== '宅配寄送' && o.status !== '已取消' ? sign('取貨簽收', '取貨時再請客戶簽名') : '<td style="width:49%;border:0;padding:0"></td>';
}
/** 取貨／出貨後還沒收的錢：0＝已付清，還沒取貨是 undefined。沒收清的出貨單一定會載入，找不到就是已收清的舊單 */
const orderLeft = o => { if (!['已出貨', '已完成'].includes(o.status) || !o.ref) return undefined; const s = pData.docs.find(x => x.id === o.ref); return s ? Math.max(0, o.total - (s.paid || 0)) : 0; };
/** 正式訂購單／預購單（和門市收購單同一種版面）：customer 客戶聯、shop 門市存聯 */
// 版面和後端 orderHtml_ 完全相同，要一起改
function orderDocHTML(o, kind) {
  o = { ...o, ship: pShip(o) }; const left = orderLeft(o);
  const pre = o.kind === '預購', dead = o.status === '已取消', nt = v => 'NT$ ' + (v ? money(v) : 0);
  const T = 'width:100%;border-collapse:collapse;border:0;margin:0', G = '#6e6e73', R = ';text-align:right;white-space:nowrap';
  const row = (k, v) => v ? `<tr><td style="border:0;background:none;padding:3px 10px 3px 0;width:1%;font-size:12px;color:${G};white-space:nowrap;vertical-align:top;line-height:1.5">${k}</td><td style="border:0;background:none;padding:3px 0;font-size:13px;vertical-align:top;word-break:break-word;line-height:1.4">${esc(v)}</td></tr>` : '';
  const cell = (k, v) => `<td style="border:0;background:#f5f5f7;padding:12px 14px;vertical-align:top;word-break:break-word"><div style="font-size:12px;color:${G}">${k}</div><div style="font-size:15px;font-weight:700;margin-top:3px">${esc(v || '—')}</div></td>`;
  const gap = '<td style="width:2%;border:0;padding:0"></td>', head = t => `<div style="font-size:14px;font-weight:800;margin-bottom:6px">${t}</div>`;
  const hd = `border:0;border-bottom:1px solid #111;background:none;font-size:12px;font-weight:600;color:${G};padding:6px 8px;white-space:nowrap`, td = `border:0;border-bottom:1px solid #e3e3e8;font-size:${o.items.length > 4 ? 13 : 14}px;padding:${o.items.length > 4 ? 5 : 10}px 8px;vertical-align:top`;
  const sum = (k, v, big) => { const c = `border:0;padding:${big ? '10px 12px' : '5px 12px'};font-size:${big ? 15 : 13}px;font-weight:${big ? 800 : 400}${big ? ';background:#f5f5f7' : ''}`; return `<tr><td style="${c};text-align:left${o.refund ? '' : ';white-space:nowrap'}">${k}</td><td style="${c}${R}${big ? ';font-size:18px' : ''}">${nt(v)}</td></tr>`; };
  const sign = (t, n, img) => `<td style="width:49%;border:0;padding:0;vertical-align:bottom"><div style="font-size:14px;font-weight:800">${t}</div><div style="height:112px;border-bottom:1px solid #111;text-align:center">${img || '&nbsp;'}</div><div style="font-size:12px;margin-top:6px;color:${G}">${esc(n)}</div></td>`;
  return `<div id="report" class="receipt">
  <table style="${T};border-bottom:2px solid #111;margin-bottom:16px"><tr>
    <td style="border:0;padding:0 0 10px;vertical-align:bottom"><div style="font-size:12px;color:${G}">${esc(COMPANY)}・佛斯特先生 FirstFix</div><div style="font-size:26px;font-weight:800;margin-top:3px">${pre ? '商品預購單' : '商品訂購單'}</div></td>
    <td style="border:0;padding:0 0 10px;text-align:right;vertical-align:bottom;white-space:nowrap"><div style="font-size:12px;color:${G}">${kind === 'shop' ? '門市存聯' : '客戶聯'}</div><div style="font-size:16px;font-weight:800;margin-top:3px">${esc(o.id)}</div>${dead ? '<b style="font-size:13px;color:#e5484d">已取消</b>' : ''}</td></tr></table>
  <table style="${T};margin-bottom:18px"><tr>
    ${cell('姓名', o.customer)}${cell('電話', o.phone)}${cell('Email', o.email)}</tr></table>
  <table style="${T}">
    <tr><td style="${hd}">商品</td><td style="${hd}${R}">數量</td><td style="${hd}${R}">單價</td><td style="${hd}${R}">金額</td></tr>
    ${o.items.map(it => `<tr><td style="${td};font-weight:700">${esc(it.name)}${it.pid ? `<div style="font-size:11px;color:${G};font-weight:400">${esc(it.pid)}</div>` : ''}</td><td style="${td}${R}">${it.qty} ${esc(it.unit || '')}</td><td style="${td}${R}">${nt(it.price)}</td><td style="${td}${R}">${nt(it.price * it.qty)}</td></tr>`).join('')}</table>
  <table style="${T};margin:6px 0 16px"><tr>
    <td style="border:0;padding:0"></td>
    <td style="width:51%;border:0;vertical-align:top;padding:0"><table style="${T}">${sum('總額', o.total)}${sum('已收訂金' + (o.deposit ? `（${esc(o.depPay)}）` : '') + (o.refund ? '・' + esc(o.refund) : ''), o.deposit)}${dead ? '' : left > 0 ? sum('尾款（未付清）', left, 1) : sum(left === 0 ? '尾款（已付清）' : o.ship === '宅配寄送' ? '尾款（出貨前付清）' : '尾款（取貨時付清）', o.total - o.deposit, 1)}</table></td></tr></table>
  <table style="${T};margin-bottom:18px">${row('預計到貨', o.due || '未定，到貨後通知')}${row('取貨方式', o.ship === '宅配寄送' ? '宅配寄送：' + o.address : '門市取貨（' + (CFG.STORE_NAME || '') + '）')}${row('備註', o.note)}</table>
  ${head('訂購須知')}
  <table style="${T}">${[['賣方資訊', '佛斯特先生-獨立維修中心（' + COMPANY + '）' + (CFG.STORE_NAME || '') + '，電話 ' + (CFG.PHONE || '') + '，經手人 ' + o.by + '。']].concat(ORDER_TERMS(o.kind)).map(([a, t], i) => `<tr><td style="border:0;padding:3px 14px 3px 0;width:1%;font-size:12.5px;line-height:1.6;font-weight:700;white-space:nowrap;vertical-align:top">${i + 1}. ${esc(a)}</td><td style="border:0;padding:3px 0;font-size:12.5px;line-height:1.6;vertical-align:top">${esc(t)}</td></tr>`).join('')}</table>
  <div style="font-size:12.5px;font-weight:700;margin:10px 0 14px">${o.ship === '宅配寄送' || left != null ? '請保留本單，供日後查詢及保固使用。' : '請保留本單，取貨時出示並簽收。'}<span style="font-weight:400;color:${G}">本單不是統一發票。</span></div>
  <table style="${T}"><tr>${orderPickSign(o, kind === 'sign' ? 'sign' : kind === 'shop', sign, o.pickSign ? `<img data-picksign data-photo="${esc(o.pickSign)}" alt="取貨簽名" style="height:100px;width:auto;max-width:100%">` : '')}${gap}${sign('門市簽章', '佛斯特先生-獨立維修中心', dead ? '' : '<img data-stamp alt="公司印章" style="display:none;height:108px;width:auto;max-width:100%">')}</tr></table>
  <div style="font-size:13px;font-weight:600;text-align:right;margin-top:8px">訂購日期　${esc(String(o.date).replace(/^(\d+)-(\d+)-(\d+)$/, '$1 年 $2 月 $3 日'))}</div>
  </div>`;
}
/* ---------- 公司印章：老闆上傳一次，訂購單賣方簽章自動帶入 ---------- */
const canStamp = () => isBoss() || P('manage_users');
let stampReq = null;
const stampGet = () => stampReq || (stampReq = api('stampGet').then(r => r.dataUrl || '', e => { stampReq = null; throw e; }));
/** 去背：白紙變透明，再裁掉四周空白 */
function stampClean(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('無法讀取這張圖（HEIC 請改用 JPG 或 PNG）')); };
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1400 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
      const im = x.getImageData(0, 0, w, h), a = im.data, low = i => Math.min(a[i], a[i + 1], a[i + 2]);
      // 分區估紙的亮度，手機拍照的陰影才不會留下灰底
      const B = Math.max(24, Math.round(Math.max(w, h) / 12)), gw = Math.ceil(w / B), gh = Math.ceil(h / B), bg = [];
      for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { const v = []; for (let y = gy * B; y < Math.min(h, gy * B + B); y += 3) for (let q = gx * B; q < Math.min(w, gx * B + B); q += 3) v.push(low((y * w + q) * 4)); v.sort((m, n) => m - n); bg.push(v[Math.floor(v.length * 0.9)]); }
      const top = [...bg].sort((m, n) => m - n)[Math.floor(bg.length * 0.7)];
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) {
        const i = (y * w + q) * 4, b = Math.max(bg[Math.floor(y / B) * gw + Math.floor(q / B)], top - 50), al = Math.max(0, Math.min(1, (b - 30 - low(i)) / 60));
        a[i + 3] = Math.round(al * 255);
        if (al > 0.5) { if (q < x0) x0 = q; if (q > x1) x1 = q; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 - x0 < 20 || y1 - y0 < 20) return rej(new Error('圖上找不到印章，請拍清楚一點、背景用白紙'));
      x.putImageData(im, 0, 0);
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, z = Math.min(1, 700 / Math.max(cw, ch)), o = document.createElement('canvas');
      o.width = Math.round(cw * z); o.height = Math.round(ch * z); o.getContext('2d').drawImage(c, x0, y0, cw, ch, 0, 0, o.width, o.height);
      res(o.toDataURL('image/png'));
    };
    img.src = url;
  });
}
async function stampDrawer() {
  const d = $('#drawer'); d.classList.remove('wide');
  let cur = '', fresh = '';
  const draw = (msg = '') => {
    const u = fresh || cur;
    d.innerHTML = `<div class="d-head"><b>公司印章</b><button class="d-close" aria-label="關閉">✕</button></div><div class="d-body"><div class="card">
      <p class="small muted" style="margin:0 0 12px">上傳後，每張訂購單、預購單的「門市簽章」會自動帶入。已取消的訂購單不會蓋章。</p>
      <div style="height:170px;display:flex;align-items:center;justify-content:center;border:1px dashed var(--line-2);border-radius:12px;background:#fff">${u ? `<img src="${esc(u)}" alt="公司印章" style="max-width:80%;max-height:140px">` : '<span class="small muted">還沒有印章</span>'}</div>
      ${fresh ? '<p class="small muted" style="margin:10px 0 0">已自動去掉白底並裁邊，確認清楚再儲存。</p>' : ''}
      <label class="btn btn-ghost btn-block" style="margin-top:12px;text-align:center;cursor:pointer">${u ? '換一張圖' : '選擇印章圖片或拍照'}<input type="file" accept="image/*" hidden id="stFile"></label>
      <p class="small muted" style="margin:8px 0 0">印章蓋在白紙上，從正上方拍或掃描，不要有其他文字。</p>
      ${fresh ? '<button class="btn btn-dark btn-block" id="stSave" style="margin-top:12px">儲存印章</button>' : cur ? '<button class="btn btn-ghost btn-block" id="stDel" style="margin-top:12px;color:#e5484d;border-color:#f3c2c2">移除印章</button>' : ''}
      <p class="err" id="stErr">${esc(msg)}</p></div></div>`;
    $('.d-close', d).onclick = closeDrawer;
    $('#stFile', d).onchange = async e => { const f = e.target.files[0]; if (!f) return; try { fresh = await stampClean(f); draw(); } catch (x) { draw(x.message); } };
    const put = async (btn, dataUrl, ok) => { btn.disabled = true; try { await api('stampSave', { dataUrl }); stampReq = Promise.resolve(dataUrl); cur = dataUrl; fresh = ''; toast(ok); draw(); } catch (x) { if (x.auth) return start(); draw(x.message); } };
    if ($('#stSave', d)) $('#stSave', d).onclick = e => put(e.currentTarget, fresh, '印章已儲存');
    if ($('#stDel', d)) $('#stDel', d).onclick = async e => { const b = e.currentTarget; if (await ask('移除公司印章？\n\n之後的訂購單，門市簽章會留空。', '移除')) put(b, '', '印章已移除'); };
  };
  d.classList.add('show'); $('#scrim').classList.add('show'); draw();
  try { cur = await stampGet(); draw(); } catch (x) { if (x.auth) return start(); draw(x.message); }
}
/** 取貨：把訂購單打開給客戶看，直接在單子下方的空白處簽名。回傳簽名圖，按返回就是空字串 */
function orderSign(o) {
  return new Promise(done => {
    const w = document.createElement('div'); w.className = 'lightbox prev so-signing'; let pick = '';
    w.innerHTML = `<div class="prev-box">${orderDocHTML(o, 'sign')}
      <div class="no-print prev-bar"><button class="btn" style="flex:1;background:#fff;color:#111" data-ok disabled>確認簽收</button>
        <button class="btn" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)" data-back>返回</button></div></div>`;
    document.body.appendChild(w);
    const c = $('.so-pad', w), hint = $('.so-hint', w), okb = $('[data-ok]', w), im = $('[data-stamp]', w), end = v => { w.remove(); done(v); };
    stampGet().then(u => { if (u && im) { im.src = u; im.style.display = ''; } }).catch(() => {});
    sigPad(c, '', v => { pick = v; okb.disabled = false; });
    c.addEventListener('pointerdown', () => { hint.hidden = true; });
    $('[data-signclear]', w).onclick = () => { pick = ''; okb.disabled = true; hint.hidden = false; c.getContext('2d').clearRect(0, 0, c.width, c.height); };
    $('[data-back]', w).onclick = () => end('');
    okb.onclick = async () => { okb.disabled = true; end(await trimSign(pick)); };
    const top = $('[data-signcell]', w); w.scrollTop += top.getBoundingClientRect().top - 24; // 簽名框一打開就完整看得到，往上滑可以看商品
  });
}
function orderPreview(o, kind) {
  const w = document.createElement('div'); w.className = 'lightbox prev';
  w.innerHTML = `<div class="prev-box">${orderDocHTML(o, kind)}
    <div class="no-print prev-bar">
      <button class="btn" style="flex:1;background:#fff;color:#111;min-width:180px" data-pdf disabled>📄 PDF 準備中…</button>
      ${canPrint() ? '<button class="btn" style="background:#fff;color:#111" data-print>🖨 列印</button>' : ''}
      <button class="btn" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)" data-close>關閉</button></div></div>`;
  document.body.appendChild(w);
  w.onclick = e => { if (e.target === w || e.target.dataset.close !== undefined) w.remove(); };
  const pr = $('[data-print]', w), im = $('[data-stamp]', w);
  const sg = $('[data-picksign]', w), signed = sg ? loadPhotos(w).then(() => sg.decode()).catch(() => toast('取貨簽名讀取失敗，請關閉後再開一次')) : null;
  const ready = !im ? Promise.resolve() : stampGet().then(async u => { if (!u) return; im.src = u; im.style.display = ''; await im.decode().catch(() => {}); });
  ready.catch(() => toast('公司印章讀取失敗，請關閉後再開一次'));
  if (pr) pr.onclick = async () => { pr.disabled = true; await ready.catch(() => {}); await signed; pr.disabled = false; if (w.isConnected) printOnePage($('#report', w)); };
  pdfCacheClear(o.id); // 訂購單可以修改，每次開都重新產生
  bindPdfButton($('[data-pdf]', w), 'partsOrderPdf', { id: o.id, kind }, '📄 PDF（列印／存檔／分享）');
}
/** 按「商品已到貨」會不會自動寄信（只自動寄第一次） */
const pWillMail = o => !!(o.email && o.notify && !o.arriveMail);
const pShort = o => o.items.filter(it => it.pid && pQty(it.pid, o.wh) < it.qty);
/** 已到貨、門市取貨：等客戶來簽收 */
const pNeedSign = o => o.type === '訂購' && o.status === '已到貨' && pShip(o) === '門市取貨';
/** 尾款＋結單按鈕 */
function pOrderFin(o) {
  const rest = o.total - o.deposit, m0 = v => 'NT$ ' + (v ? money(v) : 0), short = pShort(o);
  return `<label class="field" style="margin-top:14px"><span>${SHOP ? '客人取貨結單' : '轉成出貨單'}：尾款 ${m0(rest)}</span><select class="input" id="soPay"><option value="">${rest > 0 ? '還沒收（記入應收帳款）' : '訂金已付清'}</option>${rest > 0 ? pData.payMethods.map(m => `<option value="${esc(m)}">已收清：${esc(m)}</option>`).join('') : ''}</select></label>
      <button class="btn ${o.status === '已到貨' ? 'btn-dark' : 'btn-ghost'} btn-block" id="soShip" ${short.length ? 'disabled' : ''}>🚚 ${pNeedSign(o) ? '確認取件結單' : SHOP ? '取貨結單' : '轉成出貨單'}（${pShip(o) === '門市取貨' && !pNeedSign(o) ? '客戶簽名、' : ''}扣庫存）</button>`;
}
/** 到貨後放在訂購單最上面：客戶點一下就打開單子簽名 */
function pPickCard(o) {
  if (!pNeedSign(o) || !canOrder()) return '';
  const short = pShort(o);
  return `<div class="card" id="soPick"><h3>取件簽收</h3>
      ${short.length ? `<p class="small" style="color:#e5484d;margin:0 0 10px">${esc(o.wh)} 庫存不夠，還不能出貨：${short.map(it => `${esc(it.name)}（要 ${it.qty}、有 ${pQty(it.pid, o.wh)}）`).join('、')}</p>` : ''}
      <button type="button" class="so-signbox" id="soSign"></button>
      ${pOrderFin(o)}<p class="err" data-soerr></p></div>`;
}
function pOrderCard(o) {
  const rest = o.total - o.deposit, m0 = v => 'NT$ ' + (v ? money(v) : 0), short = pNeedSign(o) ? [] : pShort(o), open = pOrderOpen(o);
  return `<div class="card"><h3>訂金</h3><dl class="kv"><dt>總額</dt><dd class="num">${m0(o.total)}</dd><dt>訂金</dt><dd class="num">${o.deposit ? `${m0(o.deposit)}（${esc(o.depPay)}）${o.refund ? '・' + esc(o.refund) : ''}` : '沒有收'}</dd>${o.status !== '已取消' ? `<dt>尾款</dt><dd class="num"><b>${m0(rest)}</b>${orderLeft(o) === 0 ? '（已付清）' : orderLeft(o) > 0 ? `（未付清，還差 ${m0(orderLeft(o))}）` : ''}</dd>` : ''}</dl></div>
    ${open && canOrder() ? `<div class="card"><h3>處理</h3>
      ${short.length ? `<p class="small" style="color:#e5484d;margin:0 0 10px">${esc(o.wh)} 庫存不夠，還不能出貨：${short.map(it => `${esc(it.name)}（要 ${it.qty}、有 ${pQty(it.pid, o.wh)}）`).join('、')}</p>` : ''}
      <button class="btn ${o.status === '訂購中' ? 'btn-dark' : 'btn-ghost'} btn-block" id="soArr">${o.status === '訂購中' ? `📦 商品已到貨${pWillMail(o) ? '（寄信通知客戶）' : ''}` : '改回訂購中'}</button>
      ${o.status === '已到貨' && o.email ? `<button class="btn btn-ghost btn-block" id="soMail" style="margin-top:8px">✉️ ${o.arriveMail ? '重寄' : '寄出'}到貨通知信</button>` : ''}
      ${pNeedSign(o) ? '' : pOrderFin(o)}
      <div style="display:flex;gap:8px;margin-top:14px"><button class="btn btn-ghost btn-sm" id="soEdit" style="flex:1">修改訂購單</button>${P('edit_parts') ? '<button class="btn btn-ghost btn-sm" id="soCancel" style="flex:1;color:#e5484d;border-color:#f3c2c2">取消訂購</button>' : ''}</div>${P('edit_parts') ? '' : '<p class="small muted" style="margin:10px 0 0">取消訂購請找店長處理。</p>'}<p class="err" data-soerr></p></div>` : ''}${o.ref && ['已出貨', '已完成'].includes(o.status) && canOrder() ? `<div class="card"><h3>進度</h3>
      <button class="btn ${o.status === '已出貨' ? 'btn-dark' : 'btn-ghost'} btn-block" id="soDone">${o.status === '已出貨' ? '✅ 標示已完成' : '改回已出貨'}</button><p class="err" id="soDoneErr"></p></div>` : ''}`;
}
function pOrderBind(d, o) {
  const dn = $('#soDone', d);
  if (dn) dn.onclick = async () => {
    const done = o.status === '已出貨', left = orderLeft(o);
    if (done && left > 0 && !(await ask(`尾款還沒收清，還差 NT$ ${money(left)}。\n\n仍然要標示已完成嗎？`, '標示已完成', '返回'))) return;
    dn.disabled = true; $('#soDoneErr', d).textContent = '儲存中…';
    try { const r = await api('partsOrderAct', { id: o.id, act: done ? 'done' : 'undone' }); await pReload(); toast(done ? '訂購單已完成' : '已改回已出貨'); pDocDrawer(r.doc.id); pRerender(); }
    catch (x) { if (x.auth) return start(); dn.disabled = false; $('#soDoneErr', d).textContent = x.message; }
  };
  if (!$('#soArr', d)) return;
  const req = 'so' + Date.now() + Math.random().toString(36).slice(2, 8);
  const say = t => $$('[data-soerr]', d).forEach(p => { p.textContent = t; });
  const go = async (body, msg, action = 'partsOrderAct') => {
    const btns = [...$$('button', $('#soArr', d).parentNode), ...$$('#soPick button', d)], was = btns.map(b => b.disabled); btns.forEach(b => { b.disabled = true; }); say('儲存中…');
    try { const r = await api(action, { id: o.id, ...body }); await pReload(); toast(msg(r.doc)); pDocDrawer(r.doc.id); pRerender(); if (body.act === 'arrive' && $('#soPick', d)) $('#soPick', d).scrollIntoView({ block: 'center' }); }
    catch (x) { if (x.auth) return start(); btns.forEach((b, i) => { b.disabled = was[i]; }); say(x.message); }
  };
  $('#soArr', d).onclick = async () => {
    const mail = o.status === '訂購中' && pWillMail(o);
    if (mail && !(await ask(`商品已到貨？\n\n會自動寄到貨通知給 ${o.customer}\n${o.email}`, '已到貨，寄出通知'))) return;
    go({ act: o.status === '訂購中' ? 'arrive' : 'back' }, () => o.status === '訂購中' ? (mail ? '已標示到貨，通知信約 1 分鐘內寄出' : '已標示到貨') : '已改回訂購中');
  };
  if ($('#soMail', d)) $('#soMail', d).onclick = async () => { if (await ask(`寄到貨通知給 ${o.customer}？\n\n${o.email}`, '寄出')) go({}, () => '通知信約 1 分鐘內寄出', 'partsOrderMail'); };
  $('#soEdit', d).onclick = () => pDocForm('訂購', { order: o });
  let pick = ''; // 客戶在訂購單上簽好的簽名；店員按取消再按一次時不用重簽
  const box = $('#soSign', d), sign = async () => { const v = await orderSign(o); if (v) { pick = v; showSign(); } return pick; };
  const showSign = () => { if (box && box.isConnected) box.innerHTML = pick ? `<img src="${pick}" alt="客戶簽名"><small>已簽名，點一下可以重簽</small>` : '<b>✍️ 請客戶在這裡簽名</b><small>點一下打開訂購單，核對商品後簽名</small>'; };
  if (box) { showSign(); box.onclick = sign; }
  $('#soShip', d).onclick = async () => {
    if (pShip(o) === '門市取貨' && !pick && !(await sign())) return;
    say('');
    const payNow = $('#soPay', d).value, rest = o.total - o.deposit;
    if (await ask(`把訂購單 ${o.id} 轉成出貨單？\n\n${o.customer}\n${o.items.map(it => `${it.name} ×${it.qty}`).join('\n')}\n\n${o.wh} 會立即扣庫存。${o.deposit ? `\n訂金 NT$ ${money(o.deposit)} 自動抵收款。` : ''}${rest > 0 ? `\n尾款 NT$ ${money(rest)}：${payNow ? payNow + '收清' : '還沒收'}` : ''}`, '轉成出貨單')) go({ act: 'ship', requestId: req, payNow, pickSign: pick }, r => '已建立出貨單 ' + r.id);
  };
  if ($('#soCancel', d)) $('#soCancel', d).onclick = async () => {
    const reason = await askReason(`取消訂購單 ${o.id}？\n\n${o.customer}・總額 NT$ ${money(o.total)}`, '下一步'); if (!reason) return;
    let refund = '';
    if (o.deposit) refund = await ask(`已收的訂金 NT$ ${money(o.deposit)} 怎麼處理？`, '已退還客戶', '不退還') ? '已退還' : '不退還';
    if (await ask(`確定取消訂購單 ${o.id}？${refund ? `\n\n訂金 NT$ ${money(o.deposit)}：${refund}` : ''}\n取消後不能恢復。`, '確定取消訂購', '返回')) go({ act: 'cancel', reason, refund }, () => '已取消訂購');
  };
}

/* ---------- 單據照片 ---------- */
const PDOC_AR = { '進貨': '應付', '出貨': '應收' }, PDOC_PHOTO_MAX = 8;
const pPhotoAdd = n => n < PDOC_PHOTO_MAX ? `<label class="ph-add">📷 拍照<input type="file" accept="image/*" capture="environment" hidden data-pdph></label>
  <label class="ph-add">＋ 相簿<input type="file" accept="image/*" multiple hidden data-pdph></label>` : '';
/** 讀取選到的照片：壓縮（單據要看得清楚字，留 1600px）並在背景先上傳 */
async function pReadPhotos(inp, have) {
  const out = [];
  for (const f of [...inp.files].slice(0, PDOC_PHOTO_MAX - have)) { try { const u = await resizeImage(f, 1600, 0.8); stagePhoto(u); out.push(u); } catch (e) { toast(e.message); } }
  return out;
}
/** 建單時的照片區（只重畫自己，不影響正在輸入的欄位） */
function pPhotoForm(box, st, type) {
  const draw = () => {
    box.innerHTML = `<h3>${type}單據照片<span class="small muted">・選填，最多 ${PDOC_PHOTO_MAX} 張</span></h3><p class="small muted" style="margin:0 0 10px">把${type === '進貨' ? '廠商的出貨單、發票' : '出貨單、客戶簽收單'}拍起來留底，存檔後也可以再補拍。</p>
      <div class="ph-grid">${st.photos.map((u, i) => `<div class="ph"><img src="${u}" alt="單據照片" data-pdsee="${i}"><button type="button" class="ph-del" data-pdrm="${i}" aria-label="刪除">✕</button></div>`).join('')}${pPhotoAdd(st.photos.length)}</div>`;
    $$('[data-pdsee]', box).forEach(i => i.onclick = () => lightbox(i.src, type + '單據'));
    $$('[data-pdrm]', box).forEach(b => b.onclick = () => { st.photos.splice(+b.dataset.pdrm, 1); draw(); });
    $$('[data-pdph]', box).forEach(inp => inp.onchange = async () => { st.photos.push(...await pReadPhotos(inp, st.photos.length)); if (box.isConnected) draw(); else if ($('#pdPhotos')) pPhotoForm($('#pdPhotos'), st, type); });
  };
  draw();
}
/** 已建立的單據：看照片、補拍、刪除 */
function pDocPhotoCard(box, o) {
  const see = o.type !== '進貨' || pCost(), n = o.photoCount || 0, edit = P('edit_parts') && o.status !== '已作廢';
  box.innerHTML = `<h3>單據照片${n ? `<span class="small muted">・${n} 張</span>` : ''}</h3>
    ${!see && n ? `<p class="small muted" style="margin:0 0 10px">已留底 ${n} 張。單據上有進價，${SHOP ? '請到總部後台查看' : '需要「查看成本」權限才能看'}。</p>` : !n && !edit ? '<p class="small muted" style="margin:0">沒有照片</p>' : ''}
    <div class="ph-grid">${see ? (o.photos || []).map((id, i) => `<div class="ph"><img data-photo="${esc(id)}" alt="${esc(o.id)} 單據照片 ${i + 1}">${edit ? `<button type="button" class="ph-del" data-pdrm="${esc(id)}" aria-label="刪除">✕</button>` : ''}</div>`).join('') : ''}${edit ? pPhotoAdd(n) : ''}</div><p class="err" id="pdPhErr"></p>`;
  loadPhotos(box);
  const save = async (body, msg) => {
    $('#pdPhErr', box).textContent = '儲存照片中…'; $$('label,button', box).forEach(x => { x.style.pointerEvents = 'none'; });
    try {
      const r = await api('partsDocPhotos', { id: o.id, ...body }), i = pData.docs.findIndex(x => x.id === o.id);
      if (i >= 0) pData.docs[i] = r.doc;
      toast(msg); if (box.isConnected) pDocPhotoCard(box, r.doc); if (location.hash === '#parts/docs') pRerender();
    } catch (x) { if (x.auth) return start(); if (box.isConnected) pDocPhotoCard(box, o); if ($('#pdPhErr', box)) $('#pdPhErr', box).textContent = x.message; }
  };
  $$('[data-pdph]', box).forEach(inp => inp.onchange = async () => { const list = await pReadPhotos(inp, n); if (list.length) save({ add: await stagedList(list) }, `已存 ${list.length} 張照片`); });
  $$('[data-pdrm]', box).forEach(b => b.onclick = async () => { if (await ask('刪除這張單據照片？', '刪除')) save({ del: b.dataset.pdrm }, '已刪除照片'); });
}

/* ---------- 客戶／廠商、應收應付 ---------- */
const pCanParty = () => P('edit_parts') || P('edit_payment');
const pCanPay = kind => pCanParty() && (kind === '應付' ? pCost() : P('edit_parts') || P('view_cost'));
const pNorm = v => String(v || '').replace(/[\s　]/g, '').toUpperCase();
const pPartyBy = (kind, v) => { const k = pNorm(v); if (!k) return null; const l = (pData.parties || []).filter(p => p.kind === kind); return l.find(p => pNorm(p.name) === k) || l.find(p => pNorm(p.fullName) === k) || null; };
/** 開單可選的名稱：建檔（不含暫停往來）＋零件主檔的主供應商 */
function pPartyNames(kind) {
  const l = (pData.parties || []).filter(p => p.kind === kind), off = new Set(l.filter(p => p.disabled).map(p => pNorm(p.name))), seen = new Set();
  return [...l.map(p => p.name), ...(kind === '廠商' ? pData.parts.map(p => p.supplier) : pData.docs.map(o => o.customer))].filter(n => { const k = pNorm(n); if (!k || off.has(k) || seen.has(k)) return false; seen.add(k); return true; });
}
const pPartyKey = o => o.partyId || 'n:' + pNorm(o.supplier || o.customer);
const pPartyOf = o => (pData.parties || []).find(p => p.id === o.partyId) || pPartyBy(o.type === '進貨' ? '廠商' : '客戶', o.supplier || o.customer);
const pLeft = o => (o.total || 0) - (o.paid || 0);
const pArDocs = kind => pData.docs.filter(o => PDOC_AR[o.type] === kind && o.status !== '已作廢' && o.paid != null);
const pOpenDocs = kind => pArDocs(kind).filter(o => pLeft(o) > 0);
/** 帳款月份：結帳日之後的單據算下個月 */
function pBillMonth(o) {
  const p = pPartyOf(o), [y, m, day] = o.date.split('-').map(Number);
  const t = new Date(y, m - 1 + (p && p.payDay && day > p.payDay ? 1 : 0), 1);
  return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0');
}
function pPayBadge(o) {
  if (!PDOC_AR[o.type] || o.status === '已作廢' || !pDocMoney(o) || o.paid == null || !o.total) return '';
  const w = o.type === '進貨' ? '付' : '收';
  return pLeft(o) <= 0 ? pBadge(`已${w}清`, '#34C759') : o.paid > 0 ? pBadge(`部分${w}款`, '#FF9500') : pBadge(`未${w}款`, '#FF3B30');
}
function pDocPayCard(o) {
  if (!PDOC_AR[o.type] || !pDocMoney(o) || o.paid == null) return '';
  const w = o.type === '進貨' ? '付' : '收', list = (pData.pays || []).filter(v => v.items.some(it => it.id === o.id));
  return `<div class="card"><h3>${w}款 ${pPayBadge(o)}</h3><dl class="kv"><dt>帳款月份</dt><dd class="num">${esc(pBillMonth(o))}</dd><dt>已${w}</dt><dd class="num">$${money(o.paid)}</dd><dt>未${w}</dt><dd class="num"><b style="color:${pLeft(o) > 0 && o.status !== '已作廢' ? '#e5484d' : ''}">$${money(o.status === '已作廢' ? 0 : pLeft(o))}</b></dd></dl>
    ${list.map(v => pPayRow(v, o.id)).join('')}
    ${o.status !== '已作廢' && pLeft(o) > 0 && pCanPay(PDOC_AR[o.type]) && !SHOP ? `<button class="btn btn-dark btn-block" id="pdPay" style="margin-top:10px">登記${w}款</button>` : ''}</div>`;
}
const pPayRow = (v, id) => `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 0;border-top:1px solid #f0f0f2${v.voidAt ? ';opacity:.55' : ''}"><div><b class="num">${esc(v.id)}</b> <span class="small">${esc(v.date)}・${esc(v.method)}・${esc(v.by)}</span>${v.note ? `<div class="sub small muted">${esc(v.note)}</div>` : ''}${v.voidAt ? `<div class="small" style="color:#e5484d">已作廢：${esc(v.voidReason)}</div>` : ''}</div>
  <div style="display:flex;gap:8px;align-items:center;flex:none"><b class="num">$${money(id ? (v.items.find(it => it.id === id) || {}).amount : v.amount)}</b>${!v.voidAt && pCanPay(v.kind) ? `<button class="btn btn-ghost btn-sm" data-payvoid="${esc(v.id)}">作廢</button>` : ''}</div></div>`;
async function pPayVoid(id, then) {
  const v = pData.pays.find(x => x.id === id); if (!v) return;
  const reason = await askReason(`作廢沖帳單 ${id}？\n\n${v.party}・${v.method}・NT$ ${money(v.amount)}\n${v.items.length > 1 ? `這張一次沖了 ${v.items.length} 張單據，會全部` : '單據會'}回到未${v.kind === '應付' ? '付' : '收'}。`, '確定作廢');
  if (!reason) return;
  try { await api('partsPayVoid', { id, reason }); await pReload(); toast('已作廢沖帳單'); pRerender(); if (then) then(); } catch (x) { if (x.auth) return start(); toast(x.message); }
}

let pPayTab = '', pPayQ = '';
function partsPayPage() {
  if (SHOP || !(P('edit_parts') || P('view_cost'))) { location.hash = '#parts'; return; }
  if (!pPayTab || (pPayTab === '應付' && !pCost())) pPayTab = pCost() ? '應付' : '應收';
  const sum = l => l.reduce((t, o) => t + pLeft(o), 0), cur = localDay().slice(0, 7);
  const ap = pCost() ? pOpenDocs('應付') : [], ar = pOpenDocs('應收');
  const tabs = [pCost() && '應付', '應收', '沖帳紀錄'].filter(Boolean);
  app.innerHTML = `${pagesNav('parts/pay')}
    <div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      ${pCost() ? `<div class="stat" style="--c:#FF3B30"><div class="n" style="font-size:24px">$${money(sum(ap))}</div><div class="l">應付未付・${ap.length} 張</div></div>` : ''}
      <div class="stat" style="--c:#0A84FF"><div class="n" style="font-size:24px">$${money(sum(ar))}</div><div class="l">應收未收・${ar.length} 張</div></div></div>
    <div class="toolbar" style="margin-top:18px"><div class="tabs">${tabs.map(t => `<button data-pyt="${t}" class="${t === pPayTab ? 'on' : ''}">${t === '應付' ? '應付帳款' : t === '應收' ? '應收帳款' : t}</button>`).join('')}</div>
      <input class="input" id="pyq" placeholder="搜尋 名稱／單號" value="${esc(pPayQ)}"><button class="btn btn-ghost btn-sm" id="pycsv" style="margin-left:auto">⬇ 匯出 CSV</button></div>
    <div id="pytbl"></div>`;
  const vouchers = () => (pData.pays || []).filter(v => !pPayQ.trim() || qHit([v.id, v.party, v.method, v.note, v.items.map(i => i.id).join(' ')].join(' '), pPayQ.trim())).filter(v => v.kind === '應收' || pCost());
  const groups = () => {
    const g = {};
    pOpenDocs(pPayTab).forEach(o => { const k = pPartyKey(o), p = pPartyOf(o); (g[k] = g[k] || { k, p, name: p ? p.name : o.supplier || o.customer, docs: [], late: 0, now: 0 }).docs.push(o); g[k][pBillMonth(o) < cur ? 'late' : 'now'] += pLeft(o); });
    return Object.values(g).filter(x => !pPayQ.trim() || qHit([x.name, x.p && x.p.fullName, x.docs.map(o => o.id).join(' ')].join(' '), pPayQ.trim())).sort((a, b) => b.late + b.now - a.late - a.now);
  };
  const draw = () => {
    if (pPayTab === '沖帳紀錄') {
      const l = vouchers();
      $('#pytbl').innerHTML = l.length ? `<div class="card">${l.map(v => `<div><div class="small" style="padding-top:10px">${pBadge(v.kind === '應付' ? '付款' : '收款', v.kind === '應付' ? '#FF3B30' : '#0A84FF')} <b>${esc(v.party)}</b> <span class="muted num">${v.items.map(i => esc(i.id)).join('、')}</span></div>${pPayRow(v).replace('border-top:1px solid #f0f0f2', 'border-bottom:1px solid #f0f0f2')}</div>`).join('')}</div>` : '<div class="card empty">還沒有沖帳紀錄</div>';
      $$('[data-payvoid]').forEach(b => b.onclick = () => pPayVoid(b.dataset.payvoid));
      return;
    }
    const w = pPayTab === '應付' ? '付' : '收', l = groups();
    if (!l.length) { $('#pytbl').innerHTML = `<div class="card empty">${pPayQ.trim() ? '沒有符合的帳款' : `目前沒有${pPayTab}帳款。${pPayTab === '應付' ? '進貨單' : '出貨單'}存檔時選「還沒${w}」就會出現在這裡。`}</div>`; return; }
    $('#pytbl').innerHTML = `<table class="table"><thead><tr><th>${pPayTab === '應付' ? '廠商' : '客戶'}</th><th class="num">單據</th><th class="num">前期未${w}</th><th class="num">本期未${w}</th><th class="num">合計未${w}</th></tr></thead><tbody>
      ${l.map((x, i) => `<tr data-pyk="${i}"><td><div class="pt-name" style="margin:0">${esc(x.name)}</div><span class="sub">${x.p ? esc([x.p.id, x.p.payTerm, x.p.payDay ? `${x.p.payDay} 日結帳` : ''].filter(Boolean).join('・')) : ''}</span></td><td class="num" data-l="單據">${x.docs.length} 張</td>
        <td class="num" data-l="前期未${w}" ${x.late ? 'style="color:#e5484d"' : ''}>${x.late ? '$' + money(x.late) : '—'}</td><td class="num" data-l="本期未${w}">${x.now ? '$' + money(x.now) : '—'}</td><td class="num" data-l="合計未${w}"><b>$${money(x.late + x.now)}</b></td></tr>`).join('')}</tbody></table>
      <p class="small muted" style="margin:8px 4px">點一家可以看單據、登記${w}款、列印對帳單。「前期」是帳款月份在 ${esc(cur)} 以前的。</p>`;
    $$('[data-pyk]').forEach(tr => tr.onclick = () => pPayDrawer(pPayTab, l[+tr.dataset.pyk].k));
  };
  $('#pyq').oninput = e => { pPayQ = e.target.value; draw(); };
  $$('[data-pyt]').forEach(b => b.onclick = () => { pPayTab = b.dataset.pyt; partsPayPage(); });
  $('#pycsv').onclick = () => pPayTab === '沖帳紀錄'
    ? csvDownload(`沖帳紀錄_${localDay()}.csv`, ['沖帳單號', '類別', '日期', '客戶／廠商', '方式', '金額', '沖帳單據', '備註', '建立人員', '作廢'], vouchers().map(v => [v.id, v.kind, v.date, v.party, v.method, v.amount, v.items.map(i => `${i.id} ${i.amount}`).join('；'), v.note, v.by, v.voidAt ? v.voidReason : '']))
    : csvDownload(`${pPayTab}帳款_${localDay()}.csv`, ['客戶／廠商', '帳款月份', '單據日期', '單號', '總額', '已沖', '未沖'], groups().flatMap(x => x.docs.map(o => [x.name, pBillMonth(o), o.date, o.id, o.total, o.paid, pLeft(o)])));
  draw();
}
/** 某一家的帳款：選單據、登記收付款、對帳單 */
function pPayDrawer(kind, key, only) {
  const all = pArDocs(kind).filter(o => pPartyKey(o) === key).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1); if (!all.length) return closeDrawer();
  const p = pPartyOf(all[0]), name = p ? p.name : all[0].supplier || all[0].customer, w = kind === '應付' ? '付' : '收';
  const months = [...new Set(all.map(pBillMonth))].sort().reverse();
  const st = { month: '', amt: {}, on: {}, date: localDay(), method: kind === '應付' ? '匯款' : '現金', note: '' };
  all.forEach(o => { if (pLeft(o) > 0) { st.amt[o.id] = pLeft(o); st.on[o.id] = !only || o.id === only; } });
  let req = 'pp' + Date.now() + Math.random().toString(36).slice(2, 8);
  const d = $('#drawer'); d.classList.add('wide');
  const shown = () => all.filter(o => st.month ? pBillMonth(o) === st.month : pLeft(o) > 0);
  const picked = () => shown().filter(o => pLeft(o) > 0 && st.on[o.id]);
  const total = () => picked().reduce((t, o) => t + numv(st.amt[o.id]), 0);
  const draw = () => {
    const l = shown(), can = pCanPay(kind);
    d.innerHTML = `<div class="d-head"><b>${esc(name)}</b>${pBadge(kind, kind === '應付' ? '#FF3B30' : '#0A84FF')}<button class="d-close" aria-label="關閉">✕</button></div><div class="d-body">
      <div class="card">${p ? `<dl class="kv">${[['編號', p.id], ['統一編號', p.taxId], ['連絡人', p.contact], ['電話', [p.phone, p.mobile].filter(Boolean).join('／')], ['付款方式', p.payTerm + (p.payDay ? `・每月 ${p.payDay} 日結帳` : '')], kind === '應付' && ['匯款帳號', p.bank], kind === '應收' && p.limit && ['信用額度', '$' + money(p.limit)]].filter(x => x && x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn btn-ghost btn-sm" id="pyPrint">🖨 列印對帳單</button>${p && pCanParty() ? `<button class="btn btn-ghost btn-sm" id="pyEdit">編輯${p.kind}資料</button>` : ''}</div></div>
      <div class="card"><label class="field"><span>帳款月份</span><select class="input" id="pyMonth"><option value="">全部未${w}</option>${months.map(m => `<option ${m === st.month ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        ${l.length ? l.map(o => { const left = pLeft(o); return `<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #f0f0f2">
          ${left > 0 && can ? `<input type="checkbox" data-pyon="${esc(o.id)}" ${st.on[o.id] ? 'checked' : ''} aria-label="選擇 ${esc(o.id)}" style="width:20px;height:20px;flex:none">` : ''}
          <div style="flex:1;min-width:0"><b class="num">${esc(o.id)}</b><div class="sub small muted">${esc(o.date)}・總額 $${money(o.total)}${o.paid ? `・已${w} $${money(o.paid)}` : ''}</div></div>
          ${left <= 0 ? pBadge(`已${w}清`, '#34C759') : can ? `<input class="input num" data-pyamt="${esc(o.id)}" inputmode="numeric" value="${esc(st.amt[o.id])}" aria-label="${esc(o.id)} 本次金額" style="width:104px;text-align:right">` : `<b class="num">$${money(left)}</b>`}</div>`; }).join('') : '<p class="small muted">這個月份沒有單據</p>'}
        <p style="text-align:right;margin:12px 0 0">未${w}合計 <b class="num">$${money(l.reduce((t, o) => t + pLeft(o), 0))}</b></p></div>
      ${can && l.some(o => pLeft(o) > 0) ? `<div class="card"><h3>登記${w}款</h3><div class="grid2"><label class="field"><span>${w}款日期</span><input class="input" type="date" id="pyDate" value="${esc(st.date)}"></label>
        <label class="field"><span>${w}款方式</span><select class="input" id="pyMethod">${pData.payMethods.map(m => `<option ${m === st.method ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label></div>
        <label class="field"><span>備註（選填）</span><input class="input" id="pyNote" value="${esc(st.note)}" placeholder="例：匯款末五碼、支票號碼"></label>
        <button class="btn btn-dark btn-block" id="pyGo"></button><p class="err" id="pyErr"></p>
        <p class="small muted" style="margin:6px 0 0">金額可以改小，當作部分${w}款。這裡只記帳，不會動到門市現金或 POS。</p></div>` : ''}</div>`;
    d.classList.add('show'); $('#scrim').classList.add('show');
    $('.d-close', d).onclick = closeDrawer;
    const keep = () => { if ($('#pyDate', d)) { st.date = $('#pyDate', d).value; st.method = $('#pyMethod', d).value; st.note = $('#pyNote', d).value; } };
    const btn = () => { const b = $('#pyGo', d); if (b) { b.textContent = `登記${w}款 NT$ ${money(total())}（${picked().length} 張）`; b.disabled = !picked().length; } };
    btn();
    $('#pyMonth', d).onchange = e => { keep(); st.month = e.target.value; draw(); };
    $$('[data-pyon]', d).forEach(c => c.onchange = () => { st.on[c.dataset.pyon] = c.checked; btn(); });
    $$('[data-pyamt]', d).forEach(i => i.oninput = () => { st.amt[i.dataset.pyamt] = i.value; btn(); });
    $('#pyPrint', d).onclick = () => pPrintStatement(kind, name, p, l, st.month);
    if ($('#pyEdit', d)) $('#pyEdit', d).onclick = () => partyForm(p);
    if ($('#pyGo', d)) $('#pyGo', d).onclick = async e => {
      keep();
      const items = picked().map(o => ({ id: o.id, amount: numv(st.amt[o.id]) })), bad = picked().find(o => !(numv(st.amt[o.id]) > 0) || numv(st.amt[o.id]) > pLeft(o));
      if (bad) { $('#pyErr', d).textContent = `${bad.id}：金額要在 1～${money(pLeft(bad))} 之間`; return; }
      if (!(await ask(`登記${w}款？\n\n${name}・${st.method}・${st.date}\nNT$ ${money(total())}（${items.length} 張單據）`, `確定${w}款`))) return;
      const b = e.target; b.disabled = true; b.textContent = '儲存中…'; $('#pyErr', d).textContent = '';
      try {
        const r = await api('partsPay', { requestId: req, kind, date: st.date, method: st.method, note: st.note.trim(), items });
        await pReload(); toast(`已登記${w}款 ${r.pay.id}`); pRerender();
        if (only) pDocDrawer(only); else if (pOpenDocs(kind).some(o => pPartyKey(o) === key)) pPayDrawer(kind, key); else closeDrawer();
      } catch (x) { if (x.auth) return start(); $('#pyErr', d).textContent = x.message; btn(); }
    };
  };
  draw();
}
function pPrintStatement(kind, name, p, list, month) {
  const w = kind === '應付' ? '付' : '收', td = 'border:1px solid #bbb;padding:6px 8px;font-size:13px', th = td + ';background:#f5f5f7', sum = f => list.reduce((t, o) => t + f(o), 0);
  const kv = [[kind === '應付' ? '廠商' : '客戶', (p && p.fullName) || name], ['統一編號', p && p.taxId], ['連絡人', p && p.contact], ['電話', p && (p.phone || p.mobile)], ['地址', p && p.address], ['帳款月份', month || `全部未${w}`], ['列印日期', localDay()]].filter(x => x[1]);
  pPrintHTML(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>對帳單 ${esc(name)}</title><style>@page{size:A4;margin:14mm}body{font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif;color:#111}</style></head><body>
    <div style="font-size:12px;color:#666">佛斯特先生 FirstFix</div><div style="font-size:24px;font-weight:800">${kind === '應付' ? '廠商' : '客戶'}對帳單</div>
    <table style="width:100%;border-collapse:collapse;margin:12px 0">${kv.map(([k, v]) => `<tr><th style="${th};text-align:left;width:110px">${k}</th><td style="${td}">${esc(v)}</td></tr>`).join('')}</table>
    <table style="width:100%;border-collapse:collapse"><thead><tr>${['日期', '單號', '品項'].map(x => `<th style="${th};text-align:left">${x}</th>`).join('')}${['總額', '已' + w, '未' + w].map(x => `<th style="${th};text-align:right">${x}</th>`).join('')}</tr></thead><tbody>
      ${list.map(o => `<tr><td style="${td};white-space:nowrap">${esc(o.date)}</td><td style="${td}">${esc(o.id)}</td><td style="${td}">${o.items.map(it => `${esc(it.name)} ×${it.qty}`).join('<br>')}</td>${[o.total, o.paid, pLeft(o)].map(v => `<td style="${td};text-align:right">${money(v)}</td>`).join('')}</tr>`).join('')}
      <tr><td colspan="3" style="${td};text-align:right"><b>合計</b></td>${[sum(o => o.total), sum(o => o.paid), sum(pLeft)].map(v => `<td style="${td};text-align:right"><b>${money(v)}</b></td>`).join('')}</tr></tbody></table></body></html>`);
}

let pPartyKind = '廠商', pPartyQ = '';
function partsPartyPage() {
  if (SHOP || !(pCanParty() || P('view_cost'))) { location.hash = '#parts'; return; }
  app.innerHTML = `${pagesNav('parts/party')}
    <div class="toolbar" style="margin-top:18px"><div class="tabs">${['廠商', '客戶'].map(k => `<button data-ptk="${k}" class="${k === pPartyKind ? 'on' : ''}">${k}<i>${pData.parties.filter(p => p.kind === k).length}</i></button>`).join('')}</div>
      <input class="input" id="ptq" placeholder="搜尋 名稱／統編／電話" value="${esc(pPartyQ)}">${pCanParty() ? `<button class="btn btn-dark btn-sm" id="ptnew" style="margin-left:auto">＋ 新增${pPartyKind}</button>` : ''}</div>
    <div id="pttbl"></div>`;
  const draw = () => {
    const l = pData.parties.filter(p => p.kind === pPartyKind && (!pPartyQ.trim() || qHit([p.id, p.name, p.fullName, p.taxId, p.contact, p.phone, p.mobile].join(' '), pPartyQ.trim()))).sort((a, b) => a.disabled - b.disabled || (a.id < b.id ? -1 : 1));
    if (!l.length) { $('#pttbl').innerHTML = `<div class="card empty">${pPartyQ.trim() ? '沒有符合的資料' : `還沒有${pPartyKind}資料。可以按「＋ 新增${pPartyKind}」，或在${pPartyKind === '廠商' ? '進貨單' : '出貨單'}直接輸入名稱，存檔時會自動建檔。`}</div>`; return; }
    $('#pttbl').innerHTML = `<table class="table"><thead><tr><th>${pPartyKind}</th><th>連絡人</th><th>電話</th><th>付款方式</th></tr></thead><tbody>${l.map(p => `<tr data-ptid="${esc(p.id)}"><td><span class="num pt-id">${esc(p.id)}</span>${p.disabled ? ' ' + pBadge('暫停往來') : ''}<div class="pt-name">${esc(p.name)}</div>${p.taxId ? `<span class="sub num">統編 ${esc(p.taxId)}</span>` : ''}</td>
      <td data-l="連絡人">${esc(p.contact || '—')}</td><td class="num" data-l="電話">${esc(p.phone || p.mobile || '—')}</td><td data-l="付款方式">${esc(p.payTerm)}${p.payDay ? `・${p.payDay} 日結帳` : ''}</td></tr>`).join('')}</tbody></table>`;
    $$('[data-ptid]').forEach(tr => tr.onclick = () => partyForm(pData.parties.find(p => p.id === tr.dataset.ptid)));
  };
  $('#ptq').oninput = e => { pPartyQ = e.target.value; draw(); };
  $$('[data-ptk]').forEach(b => b.onclick = () => { pPartyKind = b.dataset.ptk; partsPartyPage(); });
  if ($('#ptnew')) $('#ptnew').onclick = () => partyForm({ kind: pPartyKind }, true);
  draw();
}
function partyForm(p, isNew) {
  const d = $('#drawer'), can = pCanParty(), k = p.kind, v = f => esc(p[f] || ''); d.classList.remove('wide');
  const inp = (f, label, attr = '') => `<label class="field"><span>${label}</span><input class="input" name="${f}" value="${v(f)}" ${attr}></label>`;
  const seeBank = P('view_cost') || P('view_bank');
  d.innerHTML = `<div class="d-head"><b>${isNew ? '新增' : '編輯'}${k}</b><button class="d-close" aria-label="關閉">✕</button></div><div class="d-body"><div class="card"><form id="ptform" autocomplete="off" onsubmit="return false"><fieldset ${can ? '' : 'disabled'} style="border:0;padding:0;margin:0;min-width:0">
    <div class="grid2">${inp('id', isNew ? '編號（留空自動編號）' : '編號（不能改）', isNew ? 'style="text-transform:uppercase"' : 'readonly')}${inp('name', k + '簡稱 *', 'maxlength="40"')}</div>
    ${inp('fullName', '全稱／發票抬頭')}
    <div class="grid2">${inp('taxId', '統一編號', 'inputmode="numeric" maxlength="8"')}${inp('contact', '連絡人')}</div>
    <div class="grid2">${inp('phone', '電話', 'inputmode="tel"')}${inp('mobile', '行動電話', 'inputmode="tel"')}</div>
    ${inp('email', 'E-Mail', 'inputmode="email"')}${inp('address', k === '客戶' ? '送貨地址' : '公司地址')}
    <div class="grid2"><label class="field"><span>付款方式</span><select class="input" name="payTerm">${['月結', '現結'].map(t => `<option ${t === (p.payTerm || '月結') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="field"><span>結帳日</span><select class="input" name="payDay"><option value="0">月底</option>${Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}" ${p.payDay === i + 1 ? 'selected' : ''}>每月 ${i + 1} 日</option>`).join('')}</select></label></div>
    ${k === '廠商' ? (seeBank ? inp('bank', '匯款帳號', 'placeholder="例：013 國泰世華 123456789012"') : '') : inp('limit', '信用額度（未收超過會提醒，空白＝不限）', 'inputmode="numeric"')}
    <label class="field"><span>備註</span><textarea class="input" name="note" rows="2" maxlength="300">${v('note')}</textarea></label>
    <label style="display:flex;gap:8px;align-items:center;margin-bottom:12px"><input type="checkbox" name="disabled" ${p.disabled ? 'checked' : ''}> 暫停往來（不能再開單）</label>
    ${can ? '<button class="btn btn-dark btn-block" id="ptsave">儲存</button>' : ''}<p class="err" id="pterr"></p></fieldset></form></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  if (can) $('#ptsave', d).onclick = async e => {
    const el = $('#ptform', d).elements, b = e.target, party = { kind: k, disabled: el.namedItem('disabled').checked };
    ['id', 'name', 'fullName', 'taxId', 'contact', 'phone', 'mobile', 'email', 'address', 'payTerm', 'payDay', 'bank', 'limit', 'note'].forEach(f => { const x = el.namedItem(f); if (x) party[f] = x.value.trim(); else if (p[f] !== undefined) party[f] = p[f]; });
    if (!party.name) { $('#pterr', d).textContent = `請填寫${k}簡稱`; return; }
    b.disabled = true; b.textContent = '儲存中…'; $('#pterr', d).textContent = '';
    try {
      const r = await api('partySave', { isNew: !!isNew, party }), i = pData.parties.findIndex(x => x.id === r.party.id);
      if (i >= 0) pData.parties[i] = r.party; else pData.parties.push(r.party);
      toast(r.unchanged ? '沒有變動' : '已儲存'); closeDrawer(); pRerender();
    } catch (x) { if (x.auth) return start(); $('#pterr', d).textContent = x.message; b.disabled = false; b.textContent = '儲存'; }
  };
}

/* ---------- 異動明細 ---------- */
async function partsMovesPage(refresh) {
  const q = pMoveQ;
  app.innerHTML = `${pagesNav('parts/moves')}
    <div class="card" style="margin-top:18px"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;align-items:end">
      <label class="field" style="margin:0"><span>零件</span><input class="input" id="pmPid" value="${esc(q.pid ? pLabel(pPart(q.pid) || { id: q.pid, name: '' }) : '')}" placeholder="全部"></label>
      <label class="field" style="margin:0"><span>倉庫</span><select class="input" id="pmWh"><option value="">全部</option>${pWhs().map(w => `<option ${w === q.wh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>
      <label class="field" style="margin:0"><span>類別</span><select class="input" id="pmKind"><option value="">全部</option>${PMOVE_KINDS.map(k => `<option ${k === q.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="field" style="margin:0"><span>從</span><input class="input" type="date" id="pmFrom" value="${esc(q.from)}"></label>
      <label class="field" style="margin:0"><span>到</span><input class="input" type="date" id="pmTo" value="${esc(q.to)}"></label>
      <div style="display:flex;gap:8px"><button class="btn btn-dark btn-sm" id="pmGo">查詢</button><button class="btn btn-ghost btn-sm" id="pmCsv">⬇ CSV</button></div></div></div>
    <div id="pmtbl"><div class="spinner"></div></div>`;
  const run = async () => {
    const pv = $('#pmPid').value.trim(), p = pResolve(pv);
    if (pv && !p) return toast('找不到這個零件');
    Object.assign(q, { pid: p ? p.id : '', wh: $('#pmWh').value, kind: $('#pmKind').value, from: $('#pmFrom').value, to: $('#pmTo').value });
    $('#pmtbl').innerHTML = '<div class="spinner"></div>';
    try { pMoves = (await api('partsMoves', q)).moves; } catch (e) { if (e.auth) return start(); $('#pmtbl').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
    draw();
  };
  const draw = () => {
    if (!pMoves.length) { $('#pmtbl').innerHTML = '<div class="card empty">沒有符合的異動</div>'; return; }
    $('#pmtbl').innerHTML = `<table class="table"><thead><tr><th>時間</th><th>零件</th><th>倉庫</th><th>類別</th><th class="num">數量</th>${pCost() ? '<th class="num">單位成本</th>' : ''}<th class="hide-m">單號／備註</th><th class="hide-m">人員</th></tr></thead><tbody>
      ${pMoves.map(m => `<tr data-ref="${esc(m.ref)}"><td class="num small">${esc(m.at)}</td><td><b class="num">${esc(m.pid)}</b><div class="sub">${esc(m.name)}</div></td><td>${whTag(m.wh)}</td><td>${esc(m.kind)}</td>
        <td class="num" style="font-weight:700;color:${m.qty < 0 ? '#e5484d' : '#1a7f37'}">${pSigned(m.qty)}</td>${pCost() ? `<td class="num">$${money(m.cost)}</td>` : ''}
        <td class="hide-m"><span class="num">${esc(m.ref)}</span>${m.note ? `<div class="sub">${esc(m.note)}</div>` : ''}</td><td class="hide-m">${esc(m.by)}</td></tr>`).join('')}</tbody></table>
      ${pMoves.length >= 3000 ? '<p class="small muted" style="margin:8px 4px">只顯示最近 3000 筆，請縮小條件</p>' : ''}`;
    $$('#pmtbl tbody tr').forEach(tr => tr.onclick = () => { const r = tr.dataset.ref; if (pData.docs.some(o => o.id === r)) pDocDrawer(r); else if (/^RP/.test(r)) { const o = typeof repairs !== 'undefined' && repairs.find(x => x.id === r); if (o) repairDrawer(o); else toast('維修單 ' + r + '：請到「維修單／保固查詢」搜尋'); } });
  };
  $('#pmGo').onclick = run; pCombo($('#pmPid'), () => pComboParts(true), run);
  $('#pmCsv').onclick = () => { if (!pMoves) return; csvDownload(`零件異動_${localDay()}.csv`, ['時間', '產品編號', '品名', '倉庫', '類別', '數量', ...(pCost() ? ['單位成本'] : []), '單號', '人員', '備註'], pMoves.map(m => [m.at, m.pid, m.name, m.wh, m.kind, m.qty, ...(pCost() ? [m.cost] : []), m.ref, m.by, m.note])); };
  if (pMoves && !refresh) draw(); else run();
}

/* ---------- 維修單用：載入主檔（快取） ---------- */
let pRepairLoading = null;
function partsForRepair() {
  if (pData) return Promise.resolve(pData);
  if (!pRepairLoading) pRepairLoading = bgFetch('parts', 'partsData').then(r => { if (!pData) partsApply(r); return pData; }).catch(() => null).finally(() => { pRepairLoading = null; });
  return pRepairLoading;
}

/* ---------- 預覽（?mock=1）用的假後端 ---------- */
const mockParts = (() => {
  let s = null; try { s = JSON.parse(localStorage.getItem('mockParts') || 'null'); } catch (e) {}
  return s || {
    parts: [
      { id: 'WA13IP13M000002', name: 'IP-13MINI-尾插模組-黑', unit: '組', category: '排線零件模組', supplier: '宏達零件', brand: '副廠', cost: 120, stdCost: 130, price: 0, barcode: '2000000000015', safety: { '總倉': 5, '永和門市': 2 }, disabled: false, note: '' },
      { id: 'WA13IP13M000001', name: 'IP-13MINI-尾插模組-白', unit: '組', category: '排線零件模組', supplier: '宏達零件', brand: '副廠', cost: 120, stdCost: 130, price: 0, barcode: '', safety: { '永和門市': 1 }, disabled: false, note: '' },
      { id: 'WA13IP12PM09002', name: 'IP-12PM-尾插模組-藍', unit: '組', category: '排線零件模組', supplier: '宏達零件', brand: '副廠', cost: 150, stdCost: 150, price: 0, barcode: '', safety: {}, disabled: false, note: '' },
      { id: 'DEA12IP13P00001', name: 'IP13P-電池', unit: '顆', category: '電池', supplier: '電池王', brand: 'BSMI', cost: 380, stdCost: 400, price: 1490, barcode: '', safety: { '總倉': 10, '永和門市': 3 }, disabled: false, note: '' },
    ],
    docs: [], moves: [{ at: '2026-12-01 10:00', date: '2026-12-01', pid: 'WA13IP13M000002', name: 'IP-13MINI-尾插模組-黑', wh: '總倉', qty: 8, kind: '進貨', ref: 'PI261201001', cost: 120, by: '老闆', note: '宏達零件' },
      { at: '2026-12-01 10:00', date: '2026-12-01', pid: 'DEA12IP13P00001', name: 'IP13P-電池', wh: '總倉', qty: 6, kind: '進貨', ref: 'PI261201001', cost: 380, by: '老闆', note: '電池王' },
      { at: '2026-12-01 10:00', date: '2026-12-01', pid: 'DEA12IP13P00001', name: 'IP13P-電池', wh: '永和門市', qty: 1, kind: '進貨', ref: 'PI261201001', cost: 380, by: '老闆', note: '電池王' }], seq: 0, bar: 1,
  };
})();
function mockPartsSave() { try { localStorage.setItem('mockParts', JSON.stringify(mockParts)); } catch (e) {} }
function mockPartsApi(action, d, need) {
  const M = mockParts, whs = ['總倉', '永和門市'], now = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
  const canSee = s => ['edit_parts', 'repair', 'view_cost'].some(p => s.perms.includes(p));
  const stock = () => { const st = {}; M.moves.forEach(m => { const p = st[m.pid] = st[m.pid] || {}; p[m.wh] = (p[m.wh] || 0) + m.qty; }); return st; };
  const transit = () => { const t = {}; M.docs.filter(o => o.type === '調撥' && o.status === '在途').forEach(o => o.items.forEach(it => { const p = t[it.pid] = t[it.pid] || {}; p[o.wh] = (p[o.wh] || 0) + it.qty; })); return t; };
  M.parties = M.parties || [{ id: 'A016', kind: '廠商', name: '宏達零件', fullName: '宏達零件有限公司', taxId: '12345678', contact: '王先生', phone: '02-12345678', mobile: '', email: '', address: '台北市測試路 1 號', payDay: 25, payTerm: '月結', bank: '013 測試銀行 000111222', limit: 0, disabled: false, note: '' }, { id: 'C001', kind: '客戶', name: '測試通訊行', fullName: '', taxId: '', contact: '小陳', phone: '0900000000', mobile: '', email: '', address: '新北市測試街 2 號', payDay: 0, payTerm: '月結', bank: '', limit: 5000, disabled: false, note: '' }];
  M.pays = M.pays || [];
  const paid = id => M.pays.filter(v => !v.voidAt).reduce((t, v) => t + v.items.filter(i => i.id === id).reduce((a, i) => a + i.amount, 0), 0);
  const party = (kind, name) => { let p = M.parties.find(x => x.kind === kind && pNorm(x.name) === pNorm(name)); if (!p) { let n = 1; const pre = kind === '廠商' ? 'V' : 'C'; while (M.parties.some(x => x.id === pre + String(n).padStart(3, '0'))) n++; p = { id: pre + String(n).padStart(3, '0'), kind, name, payTerm: '月結', payDay: 0, limit: 0, disabled: false }; M.parties.push(p); } if (p.disabled) throw new Error(`${kind}「${p.name}」已設為暫停往來`); return p; };
  const addPay = (s, x) => { const v = { id: (x.kind === '應付' ? 'PY' : 'PR') + localDay().slice(2).replace(/-/g, '') + String(M.pays.length + 1).padStart(3, '0'), note: '', at: now(), by: s.name, voidAt: '', voidBy: '', voidReason: '', ...x, amount: x.items.reduce((t, i) => t + i.amount, 0) }; M.pays.unshift(v); return v; };
  const needOrder = () => { const s = need(); if (!s.perms.includes('edit_parts') && !(s.perms.includes('repair') && (s.perms.includes('create_intake') || s.perms.includes('use_pos')))) throw new Error('您沒有這項權限'); return s; };
  const savePics = l => (l || []).map(u => { if (/^stg:/.test(u)) return u.slice(4); const k = 'pd' + Date.now() + Math.random().toString(36).slice(2, 6); mockPhotos[k] = u; return k; });
  const mask = (s, o) => { const c = JSON.parse(JSON.stringify(o)), see = s.perms.includes('view_cost') || pIsSell(o.type); c.photos = c.photos || []; c.photoCount = c.photos.length; c.paid = PDOC_AR[o.type] && see ? paid(o.id) : null; if (!see && o.type === '進貨') c.photos = []; if (!s.perms.includes('view_cost') && !pIsSell(o.type)) { c.total = null; c.items.forEach(it => { it.price = null; }); } return c; };
  const move = (s, list) => list.filter(m => m.qty).forEach(m => M.moves.push({ at: now(), date: now().slice(0, 10), by: s.name, note: '', ...m }));
  const out = s => ({ ok: true, parts: M.parts.map(p => ({ ...p, cost: s.perms.includes('view_cost') ? p.cost : null, stdCost: s.perms.includes('view_cost') ? p.stdCost : null })), stock: stock(), transit: transit(), docs: M.docs.slice().reverse().map(o => mask(s, o)), parties: M.parties, pays: M.pays.filter(v => v.kind === '應收' || s.perms.includes('view_cost')), payMethods: ['現金', '匯款', '刷卡', 'LINE Pay', '支票', '其他'], whs, units: ['組', '顆', '片', '個', '條', '台', '張'], cats: ['排線零件模組', '電池', '螢幕', '保護貼', '背蓋', '鏡頭', '外殼', '耗材', '其他'], reasons: ['報廢', '損壞', '盤差', '樣品／自用', '退回廠商', '其他'], repairWh: '永和門市', canCost: s.perms.includes('view_cost') });
  try {
    switch (action) {
      case 'partsData': { const s = need(); if (!canSee(s)) throw new Error('您沒有這項權限'); return out(s); }
      case 'partsMoves': { const s = need(); return { ok: true, moves: M.moves.filter(m => (!d.pid || m.pid === d.pid) && (!d.wh || m.wh === d.wh) && (!d.kind || m.kind === d.kind) && (!d.from || m.date >= d.from) && (!d.to || m.date <= d.to)).slice().reverse().map(m => ({ ...m, cost: s.perms.includes('view_cost') ? m.cost : null })) }; }
      case 'partSave': {
        const s = need('edit_parts'), x = d.part, id = String(x.id || '').toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9\-_.]{1,29}$/.test(id)) throw new Error('產品編號請用英文字母、數字（2～30 字）');
        if (!x.name) throw new Error('請填寫品名');
        let p = M.parts.find(q => q.id === id);
        if (d.isNew && p) throw new Error('產品編號 ' + id + ' 已經有了，請換一個');
        if (String(x.barcode).toUpperCase() === 'AUTO') { const b = '200' + String(++M.bar).padStart(9, '0'); const sum = b.split('').reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0); x.barcode = b + ((10 - sum % 10) % 10); }
        if (x.barcode && M.parts.some(q => q.id !== id && q.barcode === x.barcode)) throw new Error('條碼 ' + x.barcode + ' 已經被其他零件使用');
        const n = { ...x, id }; if (!s.perms.includes('view_cost')) { delete n.cost; delete n.stdCost; }
        if (p) Object.assign(p, n); else { p = { cost: 0, stdCost: 0, ...n }; M.parts.push(p); }
        return { ok: true, part: { ...p } };
      }
      case 'partsBatch': {
        const s = need('edit_parts'), used = new Set([...M.moves.map(m => m.pid), ...M.docs.flatMap(o => o.items.map(i => i.pid))]), skipped = [], done = [];
        M.parts.filter(p => d.ids.includes(p.id)).forEach(p => {
          if (d.del) return used.has(p.id) ? skipped.push(p.id) : done.push(p);
          const { safety, ...c } = d.change; if (c.barcode === 'AUTO') { if (p.barcode) return; const b = '200' + String(++M.bar).padStart(9, '0'); c.barcode = b + ((10 - b.split('').reduce((t, x, i) => t + x * (i % 2 ? 3 : 1), 0) % 10) % 10); } Object.assign(p, c); if (safety) { p.safety = { ...p.safety, ...safety }; Object.keys(p.safety).forEach(w => { if (!p.safety[w]) delete p.safety[w]; }); } done.push(p);
        });
        if (d.del) M.parts = M.parts.filter(p => !done.includes(p));
        mockPartsSave();
        return { ok: true, parts: d.del ? [] : done.map(p => ({ ...p })), deleted: d.del ? done.map(p => p.id) : [], count: done.length, skipped };
      }
      case 'partsDocSave': {
        const s = need('edit_parts'), x = d.doc, type = x.type, st = stock();
        if (type === '調撥' && x.from === x.wh) throw new Error('撥出倉和撥入倉不能一樣');
        const items = x.items.map(r => { const p = M.parts.find(q => q.id === r.pid); const it = { pid: p.id, name: p.name, unit: p.unit };
          if (type === '盤點') { it.sys = (st[p.id] || {})[x.wh] || 0; it.counted = r.counted; it.diff = r.counted - it.sys; return it; }
          it.qty = r.qty; if (type === '出貨') { it.price = r.price === '' || r.price == null ? p.price : Number(r.price); if (((st[p.id] || {})[x.wh] || 0) < r.qty) throw new Error(`${p.name}：${x.wh} 庫存只有 ${(st[p.id] || {})[x.wh] || 0}，不夠出 ${r.qty}`); }
          if (type === '進貨') it.price = r.price === '' || r.price == null ? p.cost : Number(r.price); if (type === '調整') it.reason = r.reason;
          if (type === '調撥' && ((st[p.id] || {})[x.from] || 0) < r.qty) throw new Error(`${p.name}：${x.from} 庫存只有 ${(st[p.id] || {})[x.from] || 0}，不夠撥 ${r.qty}`);
          return it; });
        if (type === '盤點' && !items.some(it => it.diff)) throw new Error('盤點數量和帳面都一樣，沒有差異需要調整');
        if (type === '出貨' && !x.customer) throw new Error('請填寫客戶名稱');
        const id = { '進貨': 'PI', '出貨': 'PS', '調撥': 'PT', '調整': 'PA', '盤點': 'PC' }[type] + localDay().slice(2).replace(/-/g, '') + String(++M.seq).padStart(3, '0');
        const o = { id, type, date: x.date, status: { '進貨': '已入庫', '出貨': '已出貨', '調撥': '在途', '調整': '已完成', '盤點': '已完成' }[type], from: type === '調撥' ? x.from : '', wh: x.wh, supplier: x.supplier || '', customer: x.customer || '', phone: x.phone || '', address: x.address || '', total: type === '進貨' || type === '出貨' ? items.reduce((t, it) => t + it.qty * it.price, 0) : 0, note: x.note, createdAt: now(), by: s.name, recvAt: '', recvBy: '', voidAt: '', voidBy: '', voidReason: '', items };
        if (PDOC_AR[type]) { const p = party(type === '進貨' ? '廠商' : '客戶', x.supplier || x.customer); o.partyId = p.id; o.photos = savePics(x.photos); if (x.payNow) addPay(s, { kind: PDOC_AR[type], date: x.date, partyId: p.id, party: p.name, method: x.payNow, items: [{ id, amount: o.total }] }); }
        M.docs.push(o);
        move(s, items.map(it => type === '進貨' ? { pid: it.pid, name: it.name, wh: x.wh, qty: it.qty, kind: '進貨', ref: id, cost: it.price, note: o.supplier } : type === '出貨' ? { pid: it.pid, name: it.name, wh: x.wh, qty: -it.qty, kind: '出貨', ref: id, note: o.customer } : type === '調撥' ? { pid: it.pid, name: it.name, wh: x.from, qty: -it.qty, kind: '調撥出', ref: id, note: '撥到 ' + x.wh } : type === '調整' ? { pid: it.pid, name: it.name, wh: x.wh, qty: it.qty, kind: '調整', ref: id, note: it.reason } : { pid: it.pid, name: it.name, wh: x.wh, qty: it.diff, kind: '盤點', ref: id, note: `帳面 ${it.sys}→實盤 ${it.counted}` }));
        if (type === '進貨') items.forEach(it => { const p = M.parts.find(q => q.id === it.pid); if (it.price) p.cost = it.price; });
        return { ok: true, doc: mask(s, o) };
      }
      case 'partsReceive': { const s = need('edit_parts'), o = M.docs.find(x => x.id === d.id); if (o.status !== '在途') throw new Error('這張調撥單已經驗收過了'); move(s, o.items.map(it => ({ pid: it.pid, name: it.name, wh: o.wh, qty: it.qty, kind: '調撥入', ref: o.id, note: '來自 ' + o.from }))); Object.assign(o, { status: '已驗收', recvAt: now(), recvBy: s.name }); return { ok: true, doc: o }; }
      case 'partsDocVoid': { const s = need('edit_parts'), o = M.docs.find(x => x.id === d.id); if (!d.reason) throw new Error('請填寫作廢原因'); if (paid(o.id)) throw new Error('這張單據已經登記付款／收款，請先作廢沖帳單，再作廢單據'); const sum = {}; M.moves.filter(m => m.ref === o.id).forEach(m => { const k = m.pid + '|' + m.wh; sum[k] = sum[k] || { pid: m.pid, name: m.name, wh: m.wh, qty: 0 }; sum[k].qty += m.qty; }); move(s, Object.values(sum).map(m => ({ ...m, qty: -m.qty, kind: '作廢', ref: o.id, note: d.reason }))); Object.assign(o, { status: '已作廢', voidAt: now(), voidBy: s.name, voidReason: d.reason }); return { ok: true, doc: mask(s, o) }; }
      case 'partsOrderMail': { const s = needOrder(), o = M.docs.find(x => x.id === d.id); o.arriveMail = now(); o.mailLog = `${now()} 排程寄送（到貨通知）→ ${o.email}（模擬）\n${o.mailLog || ''}`.trim(); return { ok: true, doc: mask(s, o) }; }
      case 'stampGet': need(); return { ok: true, dataUrl: M.stamp || '' };
      case 'stampSave': { const s = need(); if (s.role !== '老闆' && !s.perms.includes('manage_users')) throw new Error('公司印章只有老闆可以更換'); M.stamp = d.dataUrl || ''; return { ok: true }; }
      case 'partsOrderSave': { const s = needOrder(), x = d.doc; if (x.ship === '宅配寄送' && !x.address.trim()) throw new Error('宅配寄送請填寫寄送地址'); let o = d.id && M.docs.find(y => y.id === d.id); const items = x.items.map(r => { const p = r.pid && M.parts.find(q => q.id === r.pid); return { pid: r.pid || '', name: p ? p.name : r.name, unit: p ? p.unit : '個', qty: r.qty, price: Number(r.price) || 0 }; }), p = party('客戶', x.customer), v = { ...x, type: '訂購', kind: x.kind === '預購' ? '預購' : '訂購', items, partyId: p.id, customer: p.name, total: items.reduce((t, i) => t + i.qty * i.price, 0) }; if (o) Object.assign(o, v); else { o = { id: 'SO' + localDay().slice(2).replace(/-/g, '') + String(++M.seq).padStart(3, '0'), status: '訂購中', createdAt: now(), by: s.name, ref: '', ...v }; M.docs.push(o); } return { ok: true, doc: mask(s, o) }; }
      case 'partsOrderAct': {
        const s = d.act === 'cancel' ? need('edit_parts') : needOrder(), o = M.docs.find(x => x.id === d.id);
        if (d.act === 'ship') { if (pShip(o) === '門市取貨' && !d.pickSign) throw new Error('請客戶完成取貨簽名'); const st = stock(); o.items.filter(i => i.pid).forEach(i => { if (((st[i.pid] || {})[o.wh] || 0) < i.qty) throw new Error(`${i.name}：庫存不夠`); }); const n = { ...JSON.parse(JSON.stringify(o)), id: 'PS' + localDay().slice(2).replace(/-/g, '') + String(++M.seq).padStart(3, '0'), type: '出貨', status: '已出貨', date: localDay(), ref: o.id, due: '', deposit: 0 }; M.docs.push(n); move(s, n.items.filter(i => i.pid).map(i => ({ pid: i.pid, name: i.name, wh: n.wh, qty: -i.qty, kind: '出貨', ref: n.id, note: n.customer }))); const pay = (method, amount, note) => amount > 0 && addPay(s, { kind: '應收', date: localDay(), partyId: n.partyId, party: n.customer, method, note, items: [{ id: n.id, amount }] }); pay(o.depPay, o.deposit, '訂金（訂購單 ' + o.id + '）'); if (d.payNow) pay(d.payNow, o.total - o.deposit, ''); o.status = '已出貨'; o.ref = n.id; if (d.pickSign) { o.pickSign = savePics([d.pickSign])[0]; o.pickAt = now(); } return { ok: true, doc: mask(s, n) }; }
        if (d.act === 'done' || d.act === 'undone') { if (o.status !== (d.act === 'done' ? '已出貨' : '已完成')) throw new Error('這張訂購單已經是「' + o.status + '」'); o.status = d.act === 'done' ? '已完成' : '已出貨'; }
        else if (d.act === 'cancel') Object.assign(o, { status: '已取消', refund: d.refund, voidAt: now(), voidBy: s.name, voidReason: d.reason }); else { o.status = d.act === 'arrive' ? '已到貨' : '訂購中'; if (d.act === 'arrive' && pWillMail(o)) o.arriveMail = o.mailLog = `${now()} 排程寄送（到貨通知）→ ${o.email}（模擬）`; }
        return { ok: true, doc: mask(s, o) };
      }
      case 'partsDocPhotos': { const s = need('edit_parts'), o = M.docs.find(x => x.id === d.id); o.photos = (o.photos || []).filter(x => x !== d.del).concat(savePics(d.add)); return { ok: true, doc: mask(s, o) }; }
      case 'partySave': { const s = need(), x = { ...d.party, payDay: Number(d.party.payDay) || 0, limit: Number(d.party.limit) || 0 }; if (x.taxId && !/^\d{8}$/.test(x.taxId)) throw new Error('統一編號是 8 位數字'); if (M.parties.some(p => p.kind === x.kind && pNorm(p.name) === pNorm(x.name) && (d.isNew || p.id !== x.id))) throw new Error(`已經有${x.kind}「${x.name}」了`); if (d.isNew) { const p = party(x.kind, x.name); Object.assign(p, x, { id: x.id.toUpperCase() || p.id }); return { ok: true, party: { ...p } }; } const p = M.parties.find(y => y.id === x.id); Object.assign(p, x); return { ok: true, party: { ...p } }; }
      case 'partsPay': { const s = need(); d.items.forEach(i => { const o = M.docs.find(x => x.id === i.id); if (i.amount > o.total - paid(i.id)) throw new Error(`${i.id}：金額超過未沖餘額`); }); const o = M.docs.find(x => x.id === d.items[0].id); return { ok: true, pay: addPay(s, { kind: d.kind, date: d.date, partyId: o.partyId, party: o.supplier || o.customer, method: d.method, note: d.note, items: d.items }) }; }
      case 'partsPayVoid': { const s = need(), v = M.pays.find(x => x.id === d.id); Object.assign(v, { voidAt: now(), voidBy: s.name, voidReason: d.reason }); return { ok: true, pay: v }; }
    }
  } finally { mockPartsSave(); }
}
/** 預覽：維修單選主檔零件時扣永和門市（和後端一樣比對差額） */
function mockPartsRepair(s, o) {
  const want = {}; if (!o.deletedAt) (o.parts || []).forEach(p => { if (p.pid) want[p.pid] = (want[p.pid] || 0) + (Number(p.qty) || 1); });
  const done = {}; mockParts.moves.filter(m => m.ref === o.id && m.kind === '維修').forEach(m => { done[m.pid] = (done[m.pid] || 0) - m.qty; });
  [...new Set([...Object.keys(want), ...Object.keys(done)])].forEach(pid => { const diff = (want[pid] || 0) - (done[pid] || 0); if (diff) mockParts.moves.push({ at: new Date().toISOString().slice(0, 16).replace('T', ' '), date: localDay(), pid, name: (mockParts.parts.find(p => p.id === pid) || {}).name || pid, wh: '永和門市', qty: -diff, kind: '維修', ref: o.id, cost: 0, by: s.name, note: diff > 0 ? '維修用料' : '退回' }); });
  mockPartsSave(); pData = null;
}
