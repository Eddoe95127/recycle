/* ============================== 零件進銷存 ==============================
 * 後台分頁：#parts 庫存、#parts/low 低於安全存量（叫貨單）、#parts/docs 進貨／調撥／調整／盤點、#parts/items 零件主檔、#parts/moves 異動明細
 * 權限：看＝edit_parts、repair、view_cost 任一；新增修改＝edit_parts；成本＝view_cost（門市工作台不顯示成本）
 * 維修單選主檔零件時扣「永和門市」庫存（後端比對差額，不會重複扣） */
let pData = null, pQuery = '', pCat = '', pWh = '', pShowOff = false, pDocType = '', pDocQuery = '', pMoveQ = { pid: '', wh: '', kind: '', from: '', to: '' }, pMoves = null;
const PDOC_COLOR = { '進貨': '#34C759', '出貨': '#FF2D55', '調撥': '#0A84FF', '調整': '#FF9500', '盤點': '#5E5CE6' };
const PDOC_STATUS_COLOR = { '已入庫': '#34C759', '已出貨': '#34C759', '在途': '#FF9500', '已驗收': '#34C759', '已完成': '#34C759', '已作廢': '#AEAEB2' };
const PMOVE_KINDS = ['進貨', '出貨', '調撥出', '調撥入', '調整', '盤點', '維修', 'POS銷售', 'POS退貨', 'POS作廢', '作廢'];
const isPartsRoute = page => page === 'parts' || String(page).startsWith('parts/');
const canPartsView = () => ['edit_parts', 'repair', 'view_cost'].some(P);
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
const pPickList = (id, all) => `<datalist id="${id}">${pData.parts.filter(p => all || !p.disabled).map(p => `<option value="${esc(pLabel(p))}">`).join('')}</datalist>`;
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

async function partsRoute(page, refresh) {
  if (!canPartsView()) { location.hash = '#'; return; }
  $('#refresh').onclick = () => partsRoute(page, true);
  if (!pData || refresh) {
    if (!pData) app.innerHTML = pagesNav(page) + '<div class="spinner"></div>';
    try { pData = await api('partsData'); if (refresh) toast('已更新'); }
    catch (e) { if (e.auth) return start(); app.innerHTML = pagesNav(page) + `<div class="card gate empty">${esc(e.message)}</div>`; return; }
  }
  if (page === 'parts/items') return partsItemsPage();
  if (page === 'parts/docs') return partsDocsPage();
  if (page === 'parts/low') return partsLowPage();
  if (page === 'parts/moves') return partsMovesPage(refresh);
  return partsStockPage();
}
const pReload = async () => { try { pData = await api('partsData'); } catch (e) { if (e.auth) return start(); toast(e.message); } };
const pRerender = () => { const h = location.hash.slice(1); if (isPartsRoute(h)) partsRoute(h); };

/* ---------- 庫存 ---------- */
function pFilterParts() {
  const q = pQuery.trim();
  return pData.parts.filter(p => (pShowOff || !p.disabled) && (!pCat || p.category === pCat) && (!q || qHit([p.id, p.name, p.barcode, p.supplier, p.brand, p.category].join(' '), q)));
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
      <a class="stat ${transitDocs.length ? 'hot' : ''}" style="--c:#FF9500;text-decoration:none" href="#parts/docs" data-transit><div class="n">${transitDocs.length}</div><div class="l">調撥在途待驗收 ›</div></a>
    </div>
    ${pToolbar(`<div class="tabs"><button data-pw="" class="${!pWh ? 'on' : ''}">全部倉庫</button>${whs.map(w => `<button data-pw="${esc(w)}" class="${pWh === w ? 'on' : ''}">${esc(w)}</button>`).join('')}</div>
      <button class="btn btn-ghost btn-sm" id="pcsv" style="margin-left:auto">⬇ 匯出 CSV</button>`)}
    <div id="ptbl"></div>`;
  const draw = () => {
    const list = pFilterParts(), cols = pWh ? [pWh] : whs;
    if (!pData.parts.length) { $('#ptbl').innerHTML = `<div class="card empty">還沒有零件。${P('edit_parts') ? '<a href="#parts/items">到「零件主檔」新增 ›</a>' : ''}</div>`; return; }
    if (!list.length) { $('#ptbl').innerHTML = '<div class="card empty">沒有符合的零件</div>'; return; }
    $('#ptbl').innerHTML = `<table class="table"><thead><tr><th>零件</th><th class="hide-m">類別</th>${cols.map(w => `<th class="num">${esc(w)}</th>`).join('')}<th class="num">在途</th>${pWh ? '' : '<th class="num">合計</th>'}${pCost() ? '<th class="num">成本金額</th>' : ''}</tr></thead><tbody>
      ${list.map(p => { const tot = pWh ? pQty(p.id, pWh) : pTotal(p.id), tr = pWh ? pTr(p.id, pWh) : pTrTotal(p.id);
        const lowAt = w => { const s = Number((p.safety || {})[w]) || 0; return s && pQty(p.id, w) + pTr(p.id, w) < s; };
        return `<tr data-pid="${esc(p.id)}"><td><span class="num pt-id">${esc(p.id)}</span>${p.disabled ? ' ' + pBadge('停用') : ''}<div class="pt-name">${esc(p.name)}</div></td><td class="hide-m">${esc(p.category || '—')}</td>
        ${cols.map(w => `<td class="num" style="${lowAt(w) ? 'color:#e5484d;font-weight:700' : pQty(p.id, w) < 0 ? 'color:#e5484d' : ''}"><span class="sub" style="display:none">${esc(w)} </span>${pQty(p.id, w)}${(p.safety || {})[w] ? `<span class="sub"> / ${p.safety[w]}</span>` : ''}</td>`).join('')}
        <td class="num">${tr || '<span class="sub">—</span>'}</td>${pWh ? '' : `<td class="num"><b>${pTotal(p.id)}</b> <span class="sub">${esc(p.unit)}</span></td>`}
        ${pCost() ? `<td class="num">$${money(Math.max(0, tot) * (p.cost || 0))}</td>` : ''}</tr>`; }).join('')}</tbody></table>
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
      ${groups[n].map(r => `<tr data-pid="${esc(r.p.id)}"><td><span class="num pt-id">${esc(r.p.id)}</span><div class="pt-name">${esc(r.p.name)}</div></td><td>${esc(r.wh)}</td><td class="num">${r.have}</td><td class="num">${r.tr || '—'}</td><td class="num">${r.safe}</td><td class="num" style="color:#e5484d;font-weight:700">${r.short} ${esc(r.p.unit)}</td></tr>`).join('')}</tbody></table></div>`).join('')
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
        ${P('edit_parts') ? `<div style="display:flex;gap:8px;margin-top:10px"><button class="btn btn-ghost btn-sm" data-pedit>✏️ 編輯</button><button class="btn btn-ghost btn-sm" data-pcopy>⧉ 複製成新零件</button></div>` : ''}</div>
      <div class="card"><h3>各倉庫存</h3><table class="table" style="box-shadow:none;margin:0"><thead><tr><th>倉庫</th><th class="num">現有</th><th class="num">在途</th><th class="num">安全存量</th></tr></thead><tbody>
        ${pWhs().map(w => `<tr><td>${esc(w)}</td><td class="num"><b>${pQty(p.id, w)}</b></td><td class="num">${pTr(p.id, w) || '—'}</td><td class="num">${(p.safety || {})[w] || '—'}</td></tr>`).join('')}</tbody></table></div>
      <div class="card"><h3>異動明細</h3>${mv == null ? '<div class="spinner"></div>' : mv.length ? `<ul class="edit-log">${mv.slice(0, 80).map(m => `<li><div class="small"><b class="num" style="color:${m.qty < 0 ? '#e5484d' : '#1a7f37'}">${pSigned(m.qty)}</b>・${esc(m.wh)}・${esc(m.kind)}・<span class="num">${esc(m.ref)}</span></div><div class="small muted">${esc(m.at)}・${esc(m.by)}${m.note ? '・' + esc(m.note) : ''}</div></li>`).join('')}</ul>` : '<p class="small muted">還沒有異動</p>'}</div>
    </div>`;
  const bind = () => {
    d.classList.add('show'); $('#scrim').classList.add('show');
    $('.d-close', d).onclick = closeDrawer;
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
  app.innerHTML = `${pagesNav('parts/items')}${pToolbar(P('edit_parts') ? '<button class="btn btn-dark btn-sm" id="pnew" style="margin-left:auto">＋ 新增零件</button>' : '')}<div id="ptbl"></div>`;
  const draw = () => {
    const list = pFilterParts();
    if (!list.length) { $('#ptbl').innerHTML = `<div class="card empty">${pData.parts.length ? '沒有符合的零件' : '還沒有零件，按右上「＋ 新增零件」開始建立'}</div>`; return; }
    $('#ptbl').innerHTML = `<table class="table"><thead><tr><th>產品編號／品名</th><th>單位</th><th class="hide-m">類別</th><th class="hide-m">主供應商</th><th class="hide-m">廠牌</th>${pCost() ? '<th class="num">進價</th>' : ''}<th class="num">售價</th><th class="hide-m">安全存量</th></tr></thead><tbody>
      ${list.map(p => `<tr data-pid="${esc(p.id)}"><td><span class="num pt-id">${esc(p.id)}</span>${p.disabled ? ' ' + pBadge('停用') : ''}<div class="pt-name">${esc(p.name)}</div></td><td>${esc(p.unit)}</td><td class="hide-m">${esc(p.category || '—')}</td>
        <td class="hide-m">${esc(p.supplier || '—')}</td><td class="hide-m">${esc(p.brand || '—')}</td>${pCost() ? `<td class="num">$${money(p.cost)}</td>` : ''}<td class="num">${p.price ? '$' + money(p.price) : '<span class="sub">—</span>'}</td>
        <td class="hide-m small">${pWhs().map(w => (p.safety || {})[w] ? `${esc(w)} ${p.safety[w]}` : '').filter(Boolean).join('、') || '<span class="sub">—</span>'}</td></tr>`).join('')}</tbody></table>`;
    $$('#ptbl tbody tr').forEach(tr => tr.onclick = () => P('edit_parts') ? partForm(pPart(tr.dataset.pid)) : partDrawer(tr.dataset.pid));
  };
  pBindToolbar(draw);
  if ($('#pnew')) $('#pnew').onclick = () => partForm(null, true);
  draw();
}
function partForm(p, isNew) {
  if (!P('edit_parts')) return;
  const x = p ? { ...p, safety: { ...(p.safety || {}) } } : { id: '', name: '', unit: '組', category: '', supplier: '', brand: '', cost: '', stdCost: '', price: '', barcode: '', safety: {}, disabled: false, note: '' };
  const d = $('#drawer'); d.classList.remove('wide');
  const sups = [...new Set(pData.parts.map(q => q.supplier).filter(Boolean))], brands = [...new Set(pData.parts.map(q => q.brand).filter(Boolean))];
  const cats = [...new Set([...pData.cats, ...pData.parts.map(q => q.category).filter(Boolean)])];
  d.innerHTML = `<div class="d-head"><b>${isNew ? (p ? '複製成新零件' : '新增零件') : '編輯零件'}</b><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card"><form id="pform" autocomplete="off" onsubmit="return false">
      <label class="field"><span>產品編號${isNew ? '' : '（建立後不能改）'}</span><input class="input num" name="id" value="${esc(x.id)}" ${isNew ? '' : 'readonly'} placeholder="例：WA13IP13M000002" style="text-transform:uppercase"></label>
      ${isNew ? '<p class="small muted" style="margin:-6px 0 10px">編號規則沿用：尾插 WA13IP＋機型＋顏色碼＋流水（…000002＝黑、…000001＝白）；電池 DEA12IP＋機型＋流水。</p>' : ''}
      <label class="field"><span>品名</span><input class="input" name="name" value="${esc(x.name)}" placeholder="例：IP-13MINI-尾插模組-黑"></label>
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
      ${!isNew ? '<button type="button" class="btn btn-ghost btn-block" id="pcopy2" style="margin-top:8px">⧉ 複製成新零件</button>' : ''}
      <datalist id="pcats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="psups">${sups.map(c => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="pbrands">${brands.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    </form></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  const f = $('#pform', d);
  $('#pbar', d).onclick = () => { f.elements.barcode.value = 'AUTO'; toast('存檔時會自動產生內部條碼（200 開頭 13 碼）'); };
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
const pDocMoney = o => o.type === '出貨' || (o.type === '進貨' && pCost());
function pDocWhText(o) { return o.type === '調撥' ? `${o.from} → ${o.wh}` : o.wh; }
function partsDocsPage() {
  const types = ['進貨', '出貨', '調撥', '調整', '盤點'], nTr = pData.docs.filter(o => o.type === '調撥' && o.status === '在途').length;
  app.innerHTML = `${pagesNav('parts/docs')}
    ${P('edit_parts') ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px">${types.map(t => `<button class="btn btn-dark btn-sm" data-pnew="${t}" style="background:${PDOC_COLOR[t]};border-color:${PDOC_COLOR[t]}">＋ ${t}單</button>`).join('')}</div>` : ''}
    <div class="toolbar" style="margin-top:14px"><input class="input" id="pdq" placeholder="搜尋 單號／廠商／零件" value="${esc(pDocQuery)}">
      <div class="tabs"><button data-pdt="" class="${!pDocType ? 'on' : ''}">全部</button>${nTr ? `<button data-pdt="在途" class="${pDocType === '在途' ? 'on' : ''}">在途待驗收<i>${nTr}</i></button>` : ''}${types.map(t => `<button data-pdt="${t}" class="${pDocType === t ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div id="pdtbl"></div>`;
  const draw = () => {
    const q = pDocQuery.trim();
    const list = pData.docs.filter(o => (!pDocType || (pDocType === '在途' ? o.type === '調撥' && o.status === '在途' : o.type === pDocType)) && (!q || qHit([o.id, o.supplier, o.note, o.items.map(it => it.pid + ' ' + it.name).join(' ')].join(' '), q)));
    if (!list.length) { $('#pdtbl').innerHTML = `<div class="card empty">${pData.docs.length ? '沒有符合的單據' : '還沒有單據'}</div>`; return; }
    $('#pdtbl').innerHTML = `<table class="table"><thead><tr><th>單號</th><th>類別</th><th>倉庫</th><th>品項</th><th class="num">合計</th><th>狀態</th></tr></thead><tbody>
      ${list.map(o => `<tr data-pdoc="${esc(o.id)}"><td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.date)}・${esc(o.by)}</div></td><td>${pBadge(o.type, PDOC_COLOR[o.type])}</td>
        <td>${esc(pDocWhText(o))}${o.supplier || o.customer ? `<div class="sub">${esc(o.customer ? '客戶：' + o.customer : o.supplier)}</div>` : ''}</td>
        <td>${esc((o.items[0] || {}).name || '')}${o.items.length > 1 ? ` <span class="sub">等 ${o.items.length} 項</span>` : ''}</td>
        <td class="num">${pDocMoney(o) ? '$' + money(o.total) : '<span class="sub">—</span>'}</td><td>${pBadge(o.status, PDOC_STATUS_COLOR[o.status])}</td></tr>`).join('')}</tbody></table>
      ${pData.docs.length >= 400 ? '<p class="small muted" style="margin:8px 4px">只顯示最近 400 張單據</p>' : ''}`;
    $$('#pdtbl tbody tr').forEach(tr => tr.onclick = () => pDocDrawer(tr.dataset.pdoc));
  };
  $('#pdq').oninput = e => { pDocQuery = e.target.value; draw(); };
  $$('[data-pdt]').forEach(b => b.onclick = () => { pDocType = b.dataset.pdt; partsDocsPage(); });
  $$('[data-pnew]').forEach(b => b.onclick = () => pDocForm(b.dataset.pnew));
  draw();
}
function pDocDrawer(id) {
  const o = pData.docs.find(x => x.id === id); if (!o) return;
  const d = $('#drawer'); d.classList.add('wide');
  const head = o.type === '盤點' ? '<th class="num">帳面</th><th class="num">實盤</th><th class="num">差異</th>' : `<th class="num">數量</th>${pDocMoney(o) ? `<th class="num">${o.type === '出貨' ? '售價' : '單價'}</th><th class="num">小計</th>` : ''}${o.type === '調整' ? '<th>原因</th>' : ''}`;
  d.innerHTML = `<div class="d-head"><b class="num">${esc(o.id)}</b>${pBadge(o.type, PDOC_COLOR[o.type])}${pBadge(o.status, PDOC_STATUS_COLOR[o.status])}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-dark btn-sm" id="pdprint">🖨 列印${esc(o.type)}單</button></div>
      <div class="card"><dl class="kv"><dt>單據日期</dt><dd>${esc(o.date)}</dd><dt>${o.type === '調撥' ? '撥出 → 撥入' : '倉庫'}</dt><dd>${esc(pDocWhText(o))}</dd>
        ${o.supplier ? `<dt>廠商</dt><dd>${esc(o.supplier)}</dd>` : ''}${o.customer ? `<dt>客戶</dt><dd>${esc(o.customer)}${o.phone ? `<div class="small num">${esc(o.phone)}</div>` : ''}${o.address ? `<div class="small">${esc(o.address)}</div>` : ''}</dd>` : ''}<dt>建立</dt><dd>${esc(o.createdAt)}・${esc(o.by)}</dd>
        ${o.recvAt ? `<dt>驗收</dt><dd>${esc(o.recvAt)}・${esc(o.recvBy)}</dd>` : ''}${o.note ? `<dt>備註</dt><dd>${esc(o.note)}</dd>` : ''}
        ${o.voidAt ? `<dt>作廢</dt><dd>${esc(o.voidAt)}・${esc(o.voidBy)}<div class="small muted">原因：${esc(o.voidReason)}</div></dd>` : ''}</dl></div>
      <div class="card"><h3>品項（${o.items.length}）</h3><table class="table" style="box-shadow:none;margin:0"><thead><tr><th>零件</th>${head}</tr></thead><tbody>
        ${o.items.map(it => `<tr><td><b class="num">${esc(it.pid)}</b><div class="sub">${esc(it.name)}</div></td>${o.type === '盤點' ? `<td class="num">${it.sys}</td><td class="num">${it.counted}</td><td class="num" style="color:${it.diff < 0 ? '#e5484d' : it.diff > 0 ? '#1a7f37' : ''}">${pSigned(it.diff)}</td>`
          : `<td class="num">${o.type === '調整' ? pSigned(it.qty) : it.qty} <span class="sub">${esc(it.unit || '')}</span></td>${pDocMoney(o) ? `<td class="num">$${money(it.price)}</td><td class="num">$${money(it.price * it.qty)}</td>` : ''}${o.type === '調整' ? `<td>${esc(it.reason || '')}</td>` : ''}`}</tr>`).join('')}
        ${pDocMoney(o) ? `<tr><td colspan="3"><b>合計</b></td><td class="num"><b>$${money(o.total)}</b></td></tr>` : ''}</tbody></table></div>
      ${P('edit_parts') && o.status !== '已作廢' ? `<div class="card">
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
  $('#pdprint', d).onclick = () => pPrintDoc(o);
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
  if (!P('edit_parts')) return;
  const whs = pWhs();
  const st = { date: localDay(), wh: pre.wh || (type === '調撥' ? whs[1] : whs[0]) || '', from: pre.from || whs[0], supplier: pre.supplier || '', customer: '', phone: '', address: '', note: '', items: (pre.items || []).map(x => ({ ...x })) };
  const reqId = 'pd' + Date.now() + Math.random().toString(36).slice(2, 8);
  const d = $('#drawer'); d.classList.add('wide');
  const sups = [...new Set(pData.parts.map(q => q.supplier).filter(Boolean))];
  const lineHTML = (it, j) => {
    const p = pPart(it.pid) || { id: it.pid, name: '?', unit: '' };
    const info = type === '出貨' && numv(it.qty) > pQty(p.id, st.wh) ? `<b style="color:#e5484d">${esc(st.wh)} 只有 ${pQty(p.id, st.wh)}</b>` : type === '調撥' ? `${esc(st.from)} 現有 ${pQty(p.id, st.from)}` : `${esc(st.wh)} 現有 ${pQty(p.id, st.wh)}`;
    return `<div class="pd-line" style="display:grid;grid-template-columns:1fr auto auto auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid #f0f0f2">
      <div><b class="num">${esc(p.id)}</b> ${esc(p.name)}<div class="sub small muted">${info} ${esc(p.unit)}</div></div>
      ${type === '盤點' ? `<label class="small">實盤 <input class="input num" data-pc="${j}" inputmode="numeric" value="${esc(it.counted ?? '')}" style="width:80px" placeholder="${pQty(p.id, st.wh)}"></label>`
        : `<label class="small">${type === '調整' ? '＋／−' : '數量'} <input class="input num" data-pqn="${j}" inputmode="${type === '調整' ? 'text' : 'numeric'}" value="${esc(it.qty ?? '')}" style="width:76px" placeholder="${type === '調整' ? '-1' : '1'}"></label>`}
      ${type === '出貨' ? `<label class="small">售價 <input class="input num" data-pp="${j}" inputmode="numeric" value="${esc(it.price ?? '')}" style="width:86px"></label>`
        : type === '進貨' && pCost() ? `<label class="small">單價 <input class="input num" data-pp="${j}" inputmode="numeric" value="${esc(it.price ?? '')}" style="width:86px"></label>`
        : type === '調整' ? `<select class="input" data-pr="${j}" style="width:120px"><option value="">原因…</option>${pData.reasons.map(r => `<option ${r === it.reason ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : '<span></span>'}
      <button type="button" class="ph-del static" data-pdel="${j}" aria-label="刪除">✕</button></div>`;
  };
  const draw = () => {
    const total = type === '進貨' || type === '出貨' ? st.items.reduce((t, it) => t + numv(it.qty) * numv(it.price), 0) : 0;
    const cats = [...new Set(pData.parts.filter(p => !p.disabled).map(p => p.category).filter(Boolean))];
    d.innerHTML = `<div class="d-head"><b>新增${type}單</b>${pBadge(type, PDOC_COLOR[type])}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card">
      <div class="grid2"><label class="field"><span>單據日期</span><input class="input" type="date" id="pdDate" value="${esc(st.date)}"></label>
      ${type === '出貨' ? `<label class="field"><span>客戶（店家或客人）</span><input class="input" id="pdCus" list="pdcus" value="${esc(st.customer)}" placeholder="例：○○通訊"><datalist id="pdcus">${[...new Set(pData.docs.map(o => o.customer).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>`
        : type === '進貨' ? `<label class="field"><span>廠商</span><input class="input" id="pdSup" list="pdsups" value="${esc(st.supplier)}"><datalist id="pdsups">${sups.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>` : '<span></span>'}</div>
      ${type === '調撥' ? `<div class="grid2"><label class="field"><span>撥出倉（存檔立即扣）</span><select class="input" id="pdFrom">${whs.map(w => `<option ${w === st.from ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>
        <label class="field"><span>撥入倉（驗收後入帳）</span><select class="input" id="pdWh">${whs.map(w => `<option ${w === st.wh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label></div>`
        : `${type === '出貨' ? `<div class="grid2"><label class="field"><span>客戶電話（選填）</span><input class="input num" id="pdPh" inputmode="tel" value="${esc(st.phone)}"></label>
          <label class="field"><span>送貨地址（選填）</span><input class="input" id="pdAd" value="${esc(st.address)}"></label></div>` : ''}
          <label class="field"><span>${type === '進貨' ? '入庫倉庫' : type === '出貨' ? '出貨倉庫（存檔立即扣）' : '倉庫'}</span><select class="input" id="pdWh">${whs.map(w => `<option ${w === st.wh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select></label>`}
      <label class="field"><span>備註</span><input class="input" id="pdNote" value="${esc(st.note)}"></label></div>
      <div class="card"><h3>品項</h3>
        <div style="display:flex;gap:8px"><input class="input" id="pdAdd" list="pdlist" placeholder="輸入編號／品名，或掃描條碼後按 Enter" style="flex:1"><button type="button" class="btn btn-ghost btn-sm" id="pdAddBtn">加入</button></div>
        ${pPickList('pdlist')}
        ${type === '盤點' ? `<div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap"><span class="small muted">一次載入：</span><select class="input" id="pdCat" style="max-width:200px"><option value="">全部零件</option>${cats.map(c => `<option>${esc(c)}</option>`).join('')}</select><button type="button" class="btn btn-ghost btn-sm" id="pdLoad">載入</button></div>
          <p class="small muted" style="margin:6px 0 0">實盤留空的品項不會存；存檔時以當下帳面數計算差異。</p>` : ''}
        <div id="pdLines" style="margin-top:8px">${st.items.length ? st.items.map(lineHTML).join('') : '<p class="small muted">還沒有品項</p>'}</div>
        ${type === '出貨' || (type === '進貨' && pCost()) ? `<p style="text-align:right;margin:10px 0 0">合計 <b class="num">NT$ ${money(total)}</b></p>` : ''}
        <button class="btn btn-dark btn-block" id="pdSave" style="margin-top:12px">存檔（${{ '進貨': '立即入庫', '出貨': '立即扣庫存', '調撥': '撥出倉立即扣，對方驗收後入帳', '調整': '立即調整庫存', '盤點': '依差異調整庫存' }[type]}）</button><p class="err" id="pdErr"></p></div>
    </div>`;
    d.classList.add('show'); $('#scrim').classList.add('show');
    $('.d-close', d).onclick = closeDrawer;
    const keep = () => { st.date = $('#pdDate', d).value; st.note = $('#pdNote', d).value; if ($('#pdSup', d)) st.supplier = $('#pdSup', d).value;
      if ($('#pdCus', d)) { st.customer = $('#pdCus', d).value; st.phone = $('#pdPh', d).value; st.address = $('#pdAd', d).value; } };
    $('#pdWh', d).onchange = e => { keep(); st.wh = e.target.value; draw(); };
    if ($('#pdFrom', d)) $('#pdFrom', d).onchange = e => { keep(); st.from = e.target.value; draw(); };
    const add = () => {
      const inp = $('#pdAdd', d), v = inp.value, p = pResolve(v);
      inp.value = ''; // 先清空：重畫時舊輸入框失焦觸發 change，不會再加一次
      if (!p) { if (v.trim()) { toast('找不到這個零件'); inp.value = v; } return; }
      keep();
      const ex = st.items.find(it => it.pid === p.id);
      if (ex) { if (type !== '盤點') ex.qty = numv(ex.qty) + 1; }
      else st.items.push(type === '盤點' ? { pid: p.id, counted: '' } : { pid: p.id, qty: type === '調整' ? '' : 1, price: type === '進貨' ? (p.cost ?? '') : type === '出貨' ? (p.price || '') : undefined, reason: '' });
      draw(); $('#pdAdd', d).focus();
    };
    $('#pdAdd', d).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#pdAdd', d).onchange = () => { if ($('#pdAdd', d) && pResolve($('#pdAdd', d).value)) add(); };
    $('#pdAddBtn', d).onclick = add;
    if ($('#pdLoad', d)) $('#pdLoad', d).onclick = () => {
      keep(); const c = $('#pdCat', d).value;
      pData.parts.filter(p => !p.disabled && (!c || p.category === c) && !st.items.some(it => it.pid === p.id)).forEach(p => st.items.push({ pid: p.id, counted: '' }));
      draw();
    };
    $$('[data-pqn]', d).forEach(el => el.oninput = () => { st.items[+el.dataset.pqn].qty = el.value; });
    $$('[data-pp]', d).forEach(el => el.oninput = () => { st.items[+el.dataset.pp].price = el.value; });
    $$('[data-pp],[data-pqn]', d).forEach(el => el.onchange = () => { if (type === '進貨' || type === '出貨') { keep(); draw(); } });
    $$('[data-pc]', d).forEach(el => el.oninput = () => { st.items[+el.dataset.pc].counted = el.value; });
    $$('[data-pr]', d).forEach(el => el.onchange = () => { st.items[+el.dataset.pr].reason = el.value; });
    $$('[data-pdel]', d).forEach(b => b.onclick = () => { keep(); st.items.splice(+b.dataset.pdel, 1); draw(); });
    $('#pdSave', d).onclick = async e => {
      keep();
      const btn = e.currentTarget, perr = m => { $('#pdErr', d).textContent = m || ''; };
      const items = type === '盤點' ? st.items.filter(it => String(it.counted).trim() !== '').map(it => ({ pid: it.pid, counted: Number(it.counted) }))
        : st.items.map(it => ({ pid: it.pid, qty: Number(String(it.qty).trim()), price: it.price, reason: it.reason }));
      if (!items.length) return perr(type === '盤點' ? '請填寫至少一項實盤數量' : '請加入品項');
      const bad = items.find(it => type === '盤點' ? !(it.counted >= 0) || Math.round(it.counted) !== it.counted : !it.qty || Math.round(it.qty) !== it.qty || (type !== '調整' && it.qty < 0));
      if (bad) return perr(`${(pPart(bad.pid) || {}).name || bad.pid}：數量要是${type === '調整' ? '非 0 的' : '正'}整數`);
      if (type === '調整' && items.some(it => !it.reason)) return perr('每一項都要選調整原因');
      if (type === '出貨' && !st.customer.trim()) return perr('請填寫客戶');
      if (type === '出貨' && items.some(it => String(it.price ?? '').trim() === '')) return perr('請填寫每一項的售價（免費請填 0）');
      if (type === '盤點') {
        const diffs = items.filter(it => it.counted !== pQty(it.pid, st.wh));
        if (!diffs.length) return perr('實盤數量和帳面都一樣，不用存檔');
        if (!(await ask(`盤點 ${st.wh}：${diffs.length} 項有差異\n\n${diffs.slice(0, 15).map(it => `${(pPart(it.pid) || {}).name}：帳面 ${pQty(it.pid, st.wh)} → 實盤 ${it.counted}`).join('\n')}${diffs.length > 15 ? '\n…' : ''}\n\n存檔後庫存會改成實盤數量。`, '確定存檔'))) return;
      }
      btn.disabled = true; btn.textContent = '存檔中…'; perr();
      try {
        const r = await api('partsDocSave', { requestId: reqId, doc: { type, date: st.date, wh: st.wh, from: st.from, supplier: st.supplier, customer: st.customer, phone: st.phone, address: st.address, note: st.note, items } });
        await pReload(); toast(`已建立${type}單 ${r.doc.id}`); pDocDrawer(r.doc.id);
        if (location.hash !== '#parts/docs') location.hash = '#parts/docs'; else pRerender();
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
  const kv = [['單號', o.id], ['日期', o.date], o.type === '調撥' ? ['撥出 → 撥入', pDocWhText(o)] : ['倉庫', o.wh], o.supplier && ['廠商', o.supplier], o.customer && ['客戶', o.customer], o.phone && ['電話', o.phone], o.address && ['送貨地址', o.address], o.note && ['備註', o.note], ['經手人', o.by]].filter(Boolean);
  const sign = o.type === '出貨' ? ['出貨人', '客戶簽收'] : o.type === '調撥' ? ['撥出人', '驗收人'] : ['經手人', '覆核'];
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(o.type)}單 ${esc(o.id)}</title><style>@page{size:A4;margin:14mm}body{font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif;color:#111}</style></head><body>
    <table style="width:100%;border-collapse:collapse"><tr><td><div style="font-size:12px;color:#666">佛斯特先生 FirstFix</div><div style="font-size:24px;font-weight:800">零件${esc(o.type)}單</div></td>
      <td style="text-align:right;vertical-align:bottom"><b style="font-size:16px">${esc(o.id)}</b>${o.status === '已作廢' ? '<div style="color:#e5484d;font-weight:700">已作廢</div>' : ''}</td></tr></table>
    <table style="width:100%;border-collapse:collapse;margin:12px 0">${kv.map(([k, v]) => `<tr><th style="${td};background:#f5f5f7;text-align:left;width:110px">${esc(k)}</th><td style="${td}">${esc(v)}</td></tr>`).join('')}</table>
    <table style="width:100%;border-collapse:collapse"><thead><tr><th style="${td};background:#f5f5f7;width:32px">#</th><th style="${td};background:#f5f5f7;text-align:left">產品編號</th><th style="${td};background:#f5f5f7;text-align:left">品名</th><th style="${td};background:#f5f5f7;text-align:right">${o.type === '盤點' ? '帳面 → 實盤' : '數量'}</th>
      ${money2 ? `<th style="${td};background:#f5f5f7;text-align:right">${o.type === '出貨' ? '售價' : '單價'}</th><th style="${td};background:#f5f5f7;text-align:right">小計</th>` : o.type === '調整' ? `<th style="${td};background:#f5f5f7;text-align:left">原因</th>` : ''}</tr></thead>
      <tbody>${rows}${money2 ? `<tr><td colspan="5" style="${td};text-align:right"><b>合計</b></td><td style="${td};text-align:right"><b>NT$ ${money(o.total)}</b></td></tr>` : ''}</tbody></table>
    <table style="width:100%;margin-top:40px"><tr>${sign.map(x => `<td style="width:50%;padding-right:24px"><div style="border-bottom:1px solid #111;height:48px"></div><div style="font-size:12px;margin-top:4px">${x}</div></td>`).join('')}</tr></table>
  </body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300);
}

/* ---------- 異動明細 ---------- */
async function partsMovesPage(refresh) {
  const q = pMoveQ;
  app.innerHTML = `${pagesNav('parts/moves')}
    <div class="card" style="margin-top:18px"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;align-items:end">
      <label class="field" style="margin:0"><span>零件</span><input class="input" id="pmPid" list="pmlist" value="${esc(q.pid ? pLabel(pPart(q.pid) || { id: q.pid, name: '' }) : '')}" placeholder="全部"></label>${pPickList('pmlist', true)}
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
      ${pMoves.map(m => `<tr data-ref="${esc(m.ref)}"><td class="num small">${esc(m.at)}</td><td><b class="num">${esc(m.pid)}</b><div class="sub">${esc(m.name)}</div></td><td>${esc(m.wh)}</td><td>${esc(m.kind)}</td>
        <td class="num" style="font-weight:700;color:${m.qty < 0 ? '#e5484d' : '#1a7f37'}">${pSigned(m.qty)}</td>${pCost() ? `<td class="num">$${money(m.cost)}</td>` : ''}
        <td class="hide-m"><span class="num">${esc(m.ref)}</span>${m.note ? `<div class="sub">${esc(m.note)}</div>` : ''}</td><td class="hide-m">${esc(m.by)}</td></tr>`).join('')}</tbody></table>
      ${pMoves.length >= 3000 ? '<p class="small muted" style="margin:8px 4px">只顯示最近 3000 筆，請縮小條件</p>' : ''}`;
    $$('#pmtbl tbody tr').forEach(tr => tr.onclick = () => { const r = tr.dataset.ref; if (pData.docs.some(o => o.id === r)) pDocDrawer(r); else if (/^RP/.test(r)) { const o = typeof repairs !== 'undefined' && repairs.find(x => x.id === r); if (o) repairDrawer(o); else toast('維修單 ' + r + '：請到「維修單／保固查詢」搜尋'); } });
  };
  $('#pmGo').onclick = run;
  $('#pmCsv').onclick = () => { if (!pMoves) return; csvDownload(`零件異動_${localDay()}.csv`, ['時間', '產品編號', '品名', '倉庫', '類別', '數量', ...(pCost() ? ['單位成本'] : []), '單號', '人員', '備註'], pMoves.map(m => [m.at, m.pid, m.name, m.wh, m.kind, m.qty, ...(pCost() ? [m.cost] : []), m.ref, m.by, m.note])); };
  if (pMoves && !refresh) draw(); else run();
}

/* ---------- 維修單用：載入主檔（快取） ---------- */
let pRepairLoading = null;
function partsForRepair() {
  if (pData) return Promise.resolve(pData);
  if (!pRepairLoading) pRepairLoading = api('partsData').then(r => (pData = r)).catch(() => null).finally(() => { pRepairLoading = null; });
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
  const mask = (s, o) => { const c = JSON.parse(JSON.stringify(o)); if (!s.perms.includes('view_cost') && o.type !== '出貨') { c.total = null; c.items.forEach(it => { it.price = null; }); } return c; };
  const move = (s, list) => list.filter(m => m.qty).forEach(m => M.moves.push({ at: now(), date: now().slice(0, 10), by: s.name, note: '', ...m }));
  const out = s => ({ ok: true, parts: M.parts.map(p => ({ ...p, cost: s.perms.includes('view_cost') ? p.cost : null, stdCost: s.perms.includes('view_cost') ? p.stdCost : null })), stock: stock(), transit: transit(), docs: M.docs.slice().reverse().map(o => mask(s, o)), whs, units: ['組', '顆', '片', '個', '條', '台', '張'], cats: ['排線零件模組', '電池', '螢幕', '保護貼', '背蓋', '鏡頭', '外殼', '耗材', '其他'], reasons: ['報廢', '損壞', '盤差', '樣品／自用', '退回廠商', '其他'], repairWh: '永和門市', canCost: s.perms.includes('view_cost') });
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
        M.docs.push(o);
        move(s, items.map(it => type === '進貨' ? { pid: it.pid, name: it.name, wh: x.wh, qty: it.qty, kind: '進貨', ref: id, cost: it.price, note: o.supplier } : type === '出貨' ? { pid: it.pid, name: it.name, wh: x.wh, qty: -it.qty, kind: '出貨', ref: id, note: o.customer } : type === '調撥' ? { pid: it.pid, name: it.name, wh: x.from, qty: -it.qty, kind: '調撥出', ref: id, note: '撥到 ' + x.wh } : type === '調整' ? { pid: it.pid, name: it.name, wh: x.wh, qty: it.qty, kind: '調整', ref: id, note: it.reason } : { pid: it.pid, name: it.name, wh: x.wh, qty: it.diff, kind: '盤點', ref: id, note: `帳面 ${it.sys}→實盤 ${it.counted}` }));
        if (type === '進貨') items.forEach(it => { const p = M.parts.find(q => q.id === it.pid); if (it.price) p.cost = it.price; });
        return { ok: true, doc: o };
      }
      case 'partsReceive': { const s = need('edit_parts'), o = M.docs.find(x => x.id === d.id); if (o.status !== '在途') throw new Error('這張調撥單已經驗收過了'); move(s, o.items.map(it => ({ pid: it.pid, name: it.name, wh: o.wh, qty: it.qty, kind: '調撥入', ref: o.id, note: '來自 ' + o.from }))); Object.assign(o, { status: '已驗收', recvAt: now(), recvBy: s.name }); return { ok: true, doc: o }; }
      case 'partsDocVoid': { const s = need('edit_parts'), o = M.docs.find(x => x.id === d.id); if (!d.reason) throw new Error('請填寫作廢原因'); const sum = {}; M.moves.filter(m => m.ref === o.id).forEach(m => { const k = m.pid + '|' + m.wh; sum[k] = sum[k] || { pid: m.pid, name: m.name, wh: m.wh, qty: 0 }; sum[k].qty += m.qty; }); move(s, Object.values(sum).map(m => ({ ...m, qty: -m.qty, kind: '作廢', ref: o.id, note: d.reason }))); Object.assign(o, { status: '已作廢', voidAt: now(), voidBy: s.name, voidReason: d.reason }); return { ok: true, doc: o }; }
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
