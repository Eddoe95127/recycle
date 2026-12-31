/* ============================== POS 管理 ==============================
 * #pos 收銀、#pos/sales 銷售查詢（退貨、作廢、補印收據）、#pos/shift 開班／日結／交班紀錄、#pos/restock 補貨單、#pos/members 會員
 * #pos/report 銷售分析、#pos/settings 收銀設定（manage_pos）
 * 結帳會扣該門市的零件庫存（跟零件進銷存共用異動帳）；二手機結帳後在庫存自動標成已售出 */
let posD = null, posWh = '', posSalesQ = { from: '', to: '', wh: '', q: '', cashier: '' }, posSalesList = null, posRestockData = null, posRestockFilter = '未到貨', posRepQ = { preset: 'month', from: '', to: '', wh: '' }, posRepData = null, posMemQ = '';
const POS_STATUS_COLOR = { '已完成': '#34C759', '部分退貨': '#FF9500', '已退貨': '#8E8E93', '已作廢': '#AEAEB2' };
const RQ_STATUS_COLOR = { '待處理': '#FF9500', '調撥在途': '#0A84FF', '已到貨': '#34C759', '已取消': '#AEAEB2', '調撥已作廢': '#AEAEB2' };
const pm = v => money(String(v == null ? 0 : v)); // 0 也要顯示 0
const isPosRoute = page => page === 'pos' || String(page).startsWith('pos/');
const canPosView = () => P('use_pos') || P('manage_pos');
const canRestockView = () => canPosView() || P('edit_parts');
const posCost = () => !!posD && posD.canCost && !SHOP;
const posProfit = () => posCost() && P('view_profit');
const posCart = (() => { try { return JSON.parse(sessionStorage.getItem('posCart') || 'null'); } catch (e) { return null; } })() || { items: [], discount: '', phone: '', member: '', taxId: '', carrier: '', note: '' };
const posCartSave = () => { try { sessionStorage.setItem('posCart', JSON.stringify(posCart)); } catch (e) {} };
const posCartClear = () => { Object.assign(posCart, { items: [], discount: '', phone: '', member: '', taxId: '', carrier: '', note: '', pm: '', phRep: '' }); posCartSave(); };
const posLineNet = it => Math.max(0, numv(it.qty) * numv(it.price) - numv(it.disc));
const posGross = () => posCart.items.reduce((t, it) => t + posLineNet(it), 0);
const posTotal = () => Math.max(0, posGross() - Math.min(numv(posCart.discount), posGross()));
const posDevLabel = d => [d.model, d.capacity, d.color].filter(Boolean).join(' ');
const posKindText = { part: '零件／配件', dev: '二手機', misc: '手動品項', rep: '維修' };
let posPendingRep = ''; // 從維修單按「帶到 POS」時，進收銀畫面後自動帶入
const posRepSub = it => it.kind === 'rep' ? `維修單 ${it.rid}${it.dev ? '・' + it.dev : ''}` : '';
function posTabs(cur) { return pagesNav(cur); }

async function posRoute(page, refresh) {
  if (page === 'pos/restock' ? !canRestockView() : !canPosView()) { location.hash = '#'; return; }
  if ((page === 'pos/report' || page === 'pos/settings') && !P('manage_pos')) { location.hash = '#pos'; return; }
  $('#refresh').onclick = () => posRoute(page, true);
  if (page === 'pos/restock') return posRestockPage(refresh);
  if (page === 'pos/sales') return posSalesPage(refresh);
  if (page === 'pos/members') return posMembersPage();
  if (page === 'pos/report') return posReportPage(refresh);
  if (!posD || refresh) {
    if (!posD) app.innerHTML = posTabs(page) + '<div class="spinner"></div>';
    if (!(await posLoad(refresh))) return;
    if (curPage() !== page) return;
    if (refresh) toast('已更新');
  } else if (page === 'pos' && dataOld('pos')) bgRefresh('pos|' + posWhKey(), 'posData', { wh: posWhKey() }, posApply, () => posCashierPage());
  if (page === 'pos/shift') return posShiftPage(refresh);
  if (page === 'pos/settings') return posSettingsPage();
  return posCashierPage();
}
const posWhKey = () => posWh || (SHOP ? '永和門市' : '');
const posFetch = fresh => bgFetch('pos|' + posWhKey(), 'posData', { wh: posWhKey(), ...(fresh ? { fresh: 1 } : listFreshArg('posData')) });
/** 換成最新的收銀資料；購物車裡還是原價（沒手動改過）的品項，跟著換成最新售價 */
function posApply(r) {
  const old = posD; posD = r; posWh = r.wh; dataAt.pos = Date.now();
  if (!old || !old.parts) return;
  let n = 0;
  posCart.items.forEach(it => {
    const pick = d => it.kind === 'part' ? (d.parts.find(p => p.id === it.pid) || {}).price : it.kind === 'dev' ? (d.devs.find(x => x.sku === it.sku) || {}).cash : null;
    const a = pick(old), b = pick(r);
    if (a && b && a !== b && numv(it.price) === a) { it.price = b; n++; }
  });
  if (n) { posCartSave(); toast(`購物車有 ${n} 個品項的售價剛更新`); }
}
async function posLoad(fresh) {
  try { posApply(await posFetch(fresh)); return true; }
  catch (e) { if (e.auth) { start(); return false; } if (!isPosRoute(curPage())) return false; app.innerHTML = posTabs(location.hash.slice(1)) + `<div class="card gate empty">${esc(e.message)}</div>`; return false; }
}
const posRerender = () => { const h = location.hash.slice(1); if (isPosRoute(h)) posRoute(h); };

/* ---------- 收銀 ---------- */
function posFind(v) {
  const s = String(v || '').trim(); if (!s) return null;
  const u = s.toUpperCase();
  const p = posD.parts.find(x => x.id === u || (x.barcode && x.barcode === s));
  if (p) return { kind: 'part', p };
  const d = posD.devs.find(x => x.sku.toUpperCase() === u || devCode(x.sku) === s || (x.serial && x.serial === s));
  if (d) return { kind: 'dev', d };
  return null;
}
function posSearch(q) {
  q = String(q || '').trim(); if (!q) return [];
  const parts = partSearch(posD.parts, q, p => ({ name: p.name, code: p.id + ' ' + (p.barcode || ''), more: p.category })).map(p => ({ kind: 'part', p }));
  const devs = devSearch(posD.devs, q, d => ({ name: d.model, more: d.capacity + ' ' + d.color, code: d.sku + ' ' + devCode(d.sku) + ' ' + d.serial })).map(d => ({ kind: 'dev', d }));
  return parts.concat(devs);
}
function posAdd(hit) {
  if (hit.kind === 'part') {
    const ex = posCart.items.find(it => it.kind === 'part' && it.pid === hit.p.id);
    if (ex) ex.qty = numv(ex.qty) + 1;
    else posCart.items.push({ kind: 'part', pid: hit.p.id, name: hit.p.name, qty: 1, price: hit.p.price, disc: '' });
  } else if (hit.kind === 'dev') {
    if (posCart.items.some(it => it.kind === 'dev' && it.sku === hit.d.sku)) return toast('這台已經在購物車裡了');
    if (hit.d.wh && hit.d.wh !== posWh) toast(`注意：這台登記在「${hit.d.wh}」`);
    posCart.items.push({ kind: 'dev', sku: hit.d.sku, name: posDevLabel(hit.d), serial: hit.d.serial, qty: 1, price: hit.d.cash || '', disc: '' });
  } else posCart.items.push({ kind: 'misc', name: hit.name, qty: 1, price: hit.price, disc: '' });
  posCartSave();
}
function posQuickList() {
  return (posD.settings.quick || []).map(q => {
    if (q.kind === 'part') { const p = posD.parts.find(x => x.id === q.pid); return p ? { label: q.label || p.name, sub: '$' + pm(p.price), hit: { kind: 'part', p } } : null; }
    return { label: q.label || q.name, sub: '$' + pm(q.price), hit: { kind: 'misc', name: q.name, price: q.price } };
  }).filter(Boolean);
}
/** 各付款方式收了多少（退貨已扣掉）：總額、現金、刷卡、LINE Pay… 沒收的方式顯示 0 */
const posPaysBar = (total, by, hideZero) => `<div class="pos-pays">${[['總額', total], ...[...new Set([...((posD && posD.settings.pays) || []), ...Object.keys(by)])].map(m => [m, by[m] || 0]).filter(x => !hideZero || x[1])].map(([m, v], i) => `<div class="${i ? v ? '' : 'zero' : 'all'}"><span>${esc(m)}</span><b class="num">$${pm(v)}</b></div>`).join('')}</div>`;
function posCashierPage() {
  const sh = posD.shift, set = posD.settings;
  const shiftBar = sh ? `<div class="pos-shift on"><span>🟢 營業中 <b class="num">${esc(sh.id)}</b>・${esc(sh.openBy)} ${esc(sh.openAt.slice(11))} 開班・本班 ${sh.sum.count} 筆${sh.sum.cost ? `・雜支 <b class="num">$${pm(sh.sum.cost)}</b>` : ''}</span><span style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" id="posCost" ${P('use_pos') ? '' : 'disabled'}>＋ 當日雜支</button><a class="btn btn-ghost btn-sm" href="#pos/shift">日結／交班</a></span></div>`
    : `<div class="pos-shift"><span>⚪ ${esc(posWh)} 還沒開班</span></div>`;
  app.innerHTML = `${posTabs('pos')}
    <div class="pos-top">${!SHOP ? `<select class="input" id="posWh" style="max-width:160px;border-radius:999px">${posD.whs.map(w => `<option ${w === posWh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select>` : ''}${shiftBar}</div>${sh ? posPaysBar(sh.sum.net, sh.sum.pays || {}) : ''}
    ${!sh ? `<div class="card pos-open"><h3>開班</h3><p class="small muted" style="margin:0 0 10px">開班後才能結帳。請清點收銀機裡的零用金。</p>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><label class="field" style="margin:0;flex:1;min-width:160px"><span>零用金（NT$）</span><input class="input num" id="posFloat" inputmode="numeric" value="5000"></label>
      <button class="btn btn-dark" id="posOpen" ${P('use_pos') ? '' : 'disabled'}>開班</button></div><p class="err" id="posOpenErr"></p></div>` : ''}
    <div class="pos-wrap">
      <div class="pos-left">
        <div class="pos-search"><input class="input" id="posQ" placeholder="掃條碼，或輸入品名／編號／IMEI 搜尋" autocomplete="off"><button class="btn btn-ghost" id="posMisc" type="button">＋ 手動品項</button></div>
        <button class="btn btn-ghost btn-block" id="posRep" type="button" style="margin-top:10px">🔧 帶入維修單收款</button>
        <div id="posHits"></div>
        ${posQuickList().length ? `<div class="pos-quick">${posQuickList().map((q, i) => `<button type="button" data-q="${i}"><b>${esc(q.label)}</b><small>${esc(q.sub)}</small></button>`).join('')}</div>`
          : `<p class="small muted" style="margin:14px 4px">${P('manage_pos') ? '到「收銀設定」可以加常賣品項的快捷按鈕。' : '常賣品項的快捷按鈕可以請管理員在「收銀設定」新增。'}</p>`}
      </div>
      <div class="pos-cart card" id="posCart"></div>
    </div>`;
  if ($('#posWh')) $('#posWh').onchange = async e => { posWh = e.target.value; app.innerHTML = posTabs('pos') + '<div class="spinner"></div>'; if (await posLoad()) posCashierPage(); };
  if ($('#posCost')) $('#posCost').onclick = () => posCostForm(() => { toast('已登記雜支'); posCashierPage(); });
  if ($('#posOpen')) $('#posOpen').onclick = async e => {
    const btn = e.currentTarget; btn.disabled = true;
    try { await api('posShiftOpen', { wh: posWh, float: $('#posFloat').value }); await posLoad(); toast('已開班'); posCashierPage(); }
    catch (x) { if (x.auth) return start(); $('#posOpenErr').textContent = x.message; btn.disabled = false; }
  };
  const q = $('#posQ');
  let tab = 'part'; // 零件和二手機都有符合時，用上面兩顆按鈕切換
  const showHits = () => {
    const all = posSearch(q.value), nP = all.filter(h => h.kind === 'part').length, nD = all.length - nP, both = nP && nD;
    const hits = both ? all.filter(h => h.kind === tab) : all;
    $('#posHits').innerHTML = hits.length ? `<div class="pk-n">${both ? `<button type="button" data-ht="part" class="${tab === 'part' ? 'on' : ''}">零件 ${nP}</button><button type="button" data-ht="dev" class="${tab === 'dev' ? 'on' : ''}">二手機 ${nD}</button>` : `符合 ${hits.length} 項`}${hits.length > 6 ? (both ? '' : '・') + '往下滑看更多' : ''}</div><div class="pos-hits">${hits.map((h, i) => h.kind === 'part'
      ? `<button type="button" data-h="${i}"><span><b>${esc(h.p.name)}</b><small class="num">${esc(h.p.id)}・${esc(posWh)} 庫存 ${h.p.qty}</small></span><b class="num">$${pm(h.p.price)}</b></button>`
      : `<button type="button" data-h="${i}"><span><b>📱 ${esc(posDevLabel(h.d))}</b><small class="num">${esc(h.d.sku)}${h.d.serial ? '・' + esc(h.d.serial) : ''}${h.d.wh ? '・' + esc(h.d.wh) : ''}</small></span><b class="num">$${pm(h.d.cash)}</b></button>`).join('')}</div>`
      : q.value.trim() ? '<p class="small muted" style="margin:8px 4px">找不到，可以用「＋ 手動品項」</p>' : '';
    $$('[data-ht]').forEach(b => b.onclick = () => { tab = b.dataset.ht; showHits(); });
    $$('[data-h]').forEach(b => b.onclick = () => { posAdd(hits[+b.dataset.h]); q.value = ''; $('#posHits').innerHTML = ''; posDrawCart(); q.focus(); });
  };
  q.oninput = showHits;
  q.onkeydown = e => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const hit = posFind(q.value) || (posSearch(q.value).length === 1 ? posSearch(q.value)[0] : null);
    if (!hit) { if (q.value.trim()) toast('找不到這個條碼／品項'); return; }
    posAdd(hit); q.value = ''; $('#posHits').innerHTML = ''; posDrawCart();
  };
  $$('[data-q]').forEach(b => b.onclick = () => { posAdd(posQuickList()[+b.dataset.q].hit); posDrawCart(); });
  $('#posMisc').onclick = () => posMiscDialog();
  $('#posRep').onclick = () => posRepairDialog();
  posDrawCart();
  if (posPendingRep) { const id = posPendingRep; posPendingRep = ''; posRepairPull(id); }
  if (sh && !('ontouchstart' in window)) q.focus();
}
/* ---------- 帶入維修單 ---------- */
async function posRepairAdd(r) {
  if (posCart.items.some(it => it.rid === r.id)) { toast('這張維修單已經在購物車裡了'); return; }
  if (r.rep) { // 防呆：維修單沒登記零件，先補登記才能結帳
    const all = (pData && pData.parts) || posD.parts;
    const g = await rpPartsGate(r.rep, r.rep.items, r.rep.parts, r.rep.partsNone, all, '帶入結帳', pData ? pid => pQty(pid, pData.repairWh) : null);
    if (!g) return;
    if (g.add.length || g.none !== (r.rep.partsNone || '')) {
      try { await api('repairParts', { id: r.id, add: g.add.map(p => ({ pid: p.id, qty: 1 })), partsNone: g.none }); posRepairsStale([{ kind: 'rep' }]); pData = null; if (g.add.length) toast('已登記零件並扣庫存'); }
      catch (x) { if (x.auth) return start(); return toast(x.message); }
      if (posCart.items.some(it => it.rid === r.id)) return;
    }
  }
  r.lines.forEach((l, ri) => posCart.items.push({ kind: 'rep', rid: r.id, ri, dev: r.dev, name: l.name, qty: 1, price: l.price, disc: '', ...(r.pre ? { pre: 1, pm: r.payment } : {}) }));
  if (r.pre) posCart.pm = ''; // 已收款的維修單照它的付款方式
  const tel = String(r.phone || '').replace(/\D/g, '');
  if (!String(posCart.phone).trim() && tel.length >= 8) Object.assign(posCart, { phone: tel, member: String(r.customer || '').trim().slice(0, 30), phRep: r.id }); // 會員欄還沒填：帶維修單的客人
  posCartSave(); posDrawCart(); toast(`已帶入 ${r.customer} 的維修單`);
}
async function posRepairPull(id) {
  try { const r = (await api('posRepairs', {})).list.find(x => x.id === id); if (r) posRepairAdd(r); else toast('這張維修單沒有要收的款項，或已經入 POS 了'); }
  catch (x) { if (x.auth) return start(); toast(x.message); }
}
/** 挑選維修單：已付款、還沒入 POS 的在上面，未付款的在下面（待取件排前面） */
async function posRepairDialog() {
  const w = document.createElement('div'); w.className = 'ask-wrap';
  w.innerHTML = `<div class="ask-box pos-box" role="dialog" aria-modal="true" aria-label="帶入維修單" style="text-align:left"><b style="font-size:18px">帶入維修單</b><p class="small muted" style="margin:4px 0 10px">選一張帶進購物車，金額照維修單</p>
    <input class="input" id="prQ" placeholder="搜尋 姓名／電話／單號／機型" autocomplete="off"><div id="prL" style="max-height:52vh;overflow:auto;margin:10px 0"><div class="spinner"></div></div>
    <div class="ask-btns"><button type="button" class="btn btn-ghost" data-v="0">關閉</button></div></div>`;
  document.body.appendChild(w);
  w.onclick = e => { if (e.target === w || (e.target.dataset && e.target.dataset.v === '0')) w.remove(); };
  let list = null;
  const rank = { '待取件': 0, '無法維修': 1, '已取件': 2 }, col = { '待取件': '#34C759', '無法維修': '#8E8E93', '已取件': '#FF9500' };
  const draw = () => {
    if (!list) return;
    const q = $('#prQ', w).value, L = list.filter(r => !q.trim() || qHit([r.id, r.customer, r.phone, r.dev, r.serial].join(' '), q));
    const badge = r => r.pre ? pBadge('已付款' + (r.payment ? '・' + r.payment : ''), '#34C759') : pBadge(r.status === '已取件' ? '已取件未付款' : r.status, col[r.status] || '#0A84FF');
    const group = (t, l) => l.length ? `<div class="small" style="font-weight:700;margin:12px 4px 6px">${t}（${l.length}）</div><div class="pos-hits" style="position:static;margin:0">${l.map(r => `<button type="button" data-r="${esc(r.id)}"><span><b>${esc(r.customer)}・${esc(r.dev)}</b> ${badge(r)}<small class="num">${esc(r.id)}・${esc(r.phone)}${r.pre && r.pickupAt ? '・' + esc(r.pickupAt.slice(5, 16)) + ' 取件' : ''}</small><small>${esc(r.lines.map(l => l.name).join('、'))}</small></span><b class="num">$${pm(r.total)}</b></button>`).join('')}</div>` : '';
    $('#prL', w).innerHTML = L.length ? group('已付款、還沒入 POS', L.filter(r => r.pre).sort((x, y) => (y.pickupAt || '').localeCompare(x.pickupAt || ''))) + group('未付款', L.filter(r => !r.pre))
      : `<p class="small muted" style="text-align:center;padding:20px 0">${list.length ? '找不到符合的維修單' : '目前沒有要結帳的維修單'}</p>`;
    $$('[data-r]', w).forEach(b => b.onclick = () => { w.remove(); posRepairAdd(list.find(r => r.id === b.dataset.r)); });
  };
  $('#prQ', w).oninput = draw;
  try { list = (await api('posRepairs', {})).list.map((r, i) => ({ r, i })).sort((a, b) => (rank[a.r.status] ?? 3) - (rank[b.r.status] ?? 3) || a.i - b.i).map(x => x.r); draw(); }
  catch (x) { if (x.auth) { w.remove(); return start(); } $('#prL', w).innerHTML = `<p class="err">${esc(x.message)}</p>`; }
}
/** POS 收款、退貨、作廢後，維修單清單要重新抓 */
function posRepairsStale(items) {
  if (!items.some(it => it.kind === 'rep') || !(P('repair') || P('view_cost'))) return;
  repairs = []; if (typeof listStale !== 'undefined') listStale.repairs = 1;
  loadRepairs().catch(() => {});
}
async function posOpenRepair(rid) {
  location.hash = '#repair';
  try { if (!repairs.some(o => o.id === rid)) await loadRepairs(); } catch (x) { if (x.auth) return start(); return toast(x.message); }
  setTimeout(() => { const o = repairs.find(x => x.id === rid); if (o) repairDrawer(o); else toast('找不到這張維修單，請重新整理'); }, 80);
}
function posMiscDialog() {
  const w = document.createElement('div'); w.className = 'ask-wrap';
  w.innerHTML = `<div class="ask-box" style="text-align:left"><b style="font-size:17px">手動品項</b><p class="small muted" style="margin:4px 0 12px">不扣庫存（例：貼膜工資、服務費）</p>
    <label class="field"><span>品名</span><input class="input" id="pmN"></label><label class="field"><span>單價（NT$）</span><input class="input num" id="pmP" inputmode="numeric"></label><p class="err" id="pmE"></p>
    <div class="ask-btns"><button class="btn btn-ghost" data-v="0">取消</button><button class="btn btn-dark" data-v="1">加入</button></div></div>`;
  document.body.appendChild(w); $('#pmN', w).focus();
  w.onclick = e => {
    const v = e.target.dataset && e.target.dataset.v;
    if (e.target === w || v === '0') return w.remove();
    if (v !== '1') return;
    const name = $('#pmN', w).value.trim(), price = $('#pmP', w).value.trim();
    if (!name) return ($('#pmE', w).textContent = '請填寫品名');
    if (price === '' || !(numv(price) >= 0)) return ($('#pmE', w).textContent = '請填寫單價');
    posAdd({ kind: 'misc', name, price: numv(price) }); w.remove(); posDrawCart();
  };
}
function posDrawCart() {
  const el = $('#posCart'); if (!el) return;
  const c = posCart, gross = posGross(), total = posTotal(), pre0 = posPrePays(total, posD.settings.pays);
  const memberHit = c.phone && posD.members.find(m => m.phone === c.phone.replace(/\D/g, ''));
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">購物車 ${c.items.length ? `<span class="muted small">${c.items.reduce((t, it) => t + numv(it.qty), 0)} 件</span>` : ''}</h3>${c.items.length ? '<button class="link" id="posClr" type="button">清空</button>' : ''}</div>
    <div class="pos-lines">${c.items.length ? c.items.map((it, j) => {
      const p = it.kind === 'part' && posD.parts.find(x => x.id === it.pid), low = p && numv(it.qty) > p.qty;
      return `<div class="pos-line"><div class="pos-ln-name"><b>${it.kind === 'dev' ? '📱 ' : it.kind === 'rep' ? '🔧 ' : ''}${esc(it.name)}</b><small class="num">${esc(it.pid || it.sku || posRepSub(it) || '手動品項')}${it.pre ? '・已付款' + (it.pm ? '（' + esc(it.pm) + '）' : '') : ''}${it.serial ? '・' + esc(it.serial) : ''}${low ? ` <span style="color:#e5484d">・${esc(posWh)} 庫存只有 ${p.qty}</span>` : ''}</small></div>
        <div class="pos-ln-ctl">${it.kind === 'dev' || it.kind === 'rep' ? '<span class="pos-qty-fixed">1</span>' : `<span class="pos-step"><button type="button" data-dec="${j}">−</button><input class="num" data-qty="${j}" inputmode="numeric" value="${esc(it.qty)}"><button type="button" data-inc="${j}">＋</button></span>`}
          <label>單價<input class="input num" data-price="${j}" inputmode="numeric" value="${esc(it.price)}" ${it.kind === 'rep' ? 'readonly title="要改金額請到維修單修改"' : ''}></label>
          <label>折扣<input class="input num" data-disc="${j}" inputmode="numeric" value="${esc(it.disc)}" placeholder="0"></label>
          <b class="num pos-ln-amt">$${pm(posLineNet(it))}</b><button type="button" class="ph-del static" data-rm="${j}" aria-label="移除">✕</button></div></div>`;
    }).join('') : '<p class="muted" style="text-align:center;padding:28px 0">掃條碼或點左邊的品項加入</p>'}</div>
    <div class="pos-sum"><div><span>小計</span><b class="num">$${pm(gross)}</b></div>
      <div><span>整單折扣</span><input class="input num" id="posDisc" inputmode="numeric" value="${esc(c.discount)}" placeholder="0"></div>
      <div class="pos-total"><span>應收</span><b class="num">NT$ ${pm(total)}</b></div></div>
    <details class="pos-more" ${c.phone || c.taxId || c.carrier || c.note ? 'open' : ''}><summary>會員／統編／載具／備註</summary>
      <div class="grid2"><label class="field"><span>會員電話</span><input class="input num" id="posPh" inputmode="tel" value="${esc(c.phone)}" placeholder="09xxxxxxxx"></label>
        <label class="field"><span>會員姓名${memberHit ? '（已是會員）' : ''}</span><input class="input" id="posMem" value="${esc(memberHit ? memberHit.name : c.member)}" ${memberHit ? 'readonly' : ''} placeholder="新會員請填"></label></div>
      <div class="grid2"><label class="field"><span>統一編號</span><input class="input num" id="posTax" inputmode="numeric" maxlength="8" value="${esc(c.taxId)}"></label>
        <label class="field"><span>載具</span><input class="input" id="posCar" value="${esc(c.carrier)}" placeholder="/ABC1234"></label></div>
      <label class="field"><span>備註</span><input class="input" id="posNote" value="${esc(c.note)}"></label>
      <p class="small muted" style="margin:0">發票先只記錄統編、載具，還沒有串接電子發票。</p></details>
    <div class="pos-paypick"><span>付款方式${pre0.length > 1 ? '：' + pre0.map(p => esc(p.m) + ' $' + pm(p.amt)).join('＋') : ''}</span><div class="pos-methods">${posD.settings.pays.map(m => `<button type="button" data-cpm="${esc(m)}" class="${pre0.length === 1 && pre0[0].m === m ? 'on' : ''}">${esc(m)}</button>`).join('')}</div></div>
    <button class="btn btn-dark btn-block pos-pay" id="posPay" ${c.items.length && posD.shift && P('use_pos') ? '' : 'disabled'}>${!posD.shift ? '請先開班' : !P('use_pos') ? '沒有收銀權限' : `結帳　NT$ ${pm(total)}`}</button>`;
  const keep = () => { c.discount = $('#posDisc').value; c.phone = $('#posPh').value; if (!$('#posMem').readOnly) c.member = $('#posMem').value; c.taxId = $('#posTax').value; c.carrier = $('#posCar').value; c.note = $('#posNote').value; posCartSave(); };
  const redraw = () => { keep(); posDrawCart(); };
  if ($('#posClr')) $('#posClr').onclick = async () => { if (await ask('清空購物車？', '清空')) { posCartClear(); posDrawCart(); } };
  $$('[data-dec]', el).forEach(b => b.onclick = () => { const it = c.items[+b.dataset.dec]; it.qty = Math.max(1, numv(it.qty) - 1); redraw(); });
  $$('[data-inc]', el).forEach(b => b.onclick = () => { const it = c.items[+b.dataset.inc]; it.qty = numv(it.qty) + 1; redraw(); });
  $$('[data-rm]', el).forEach(b => b.onclick = () => { const it = c.items[+b.dataset.rm]; if (it.kind === 'rep') { const n = c.items.filter(x => x.rid === it.rid).length; c.items = c.items.filter(x => x.rid !== it.rid); if (c.phRep === it.rid) { c.phRep = ''; c.member = ''; $('#posPh').value = ''; $('#posMem').value = ''; } if (n > 1) toast('維修單整張移除了'); } else c.items.splice(+b.dataset.rm, 1); redraw(); });
  $$('[data-qty]', el).forEach(i => i.onchange = () => { c.items[+i.dataset.qty].qty = Math.max(1, Math.round(numv(i.value)) || 1); redraw(); });
  $$('[data-price]', el).forEach(i => i.onchange = () => { c.items[+i.dataset.price].price = i.value === '' ? '' : numv(i.value); redraw(); });
  $$('[data-disc]', el).forEach(i => i.onchange = () => { c.items[+i.dataset.disc].disc = i.value === '' ? '' : numv(i.value); redraw(); });
  $$('[data-cpm]', el).forEach(b => b.onclick = () => { c.pm = b.dataset.cpm; redraw(); });
  ['#posDisc'].forEach(k => { $(k).onchange = redraw; });
  $('#posPh').onchange = () => { c.phRep = ''; redraw(); }; // 自己改過電話：移除維修單時不清掉
  ['#posMem', '#posTax', '#posCar', '#posNote'].forEach(k => { $(k).oninput = keep; });
  $('#posPay').onclick = () => { keep(); posPayDialog(); };
}
/** 預設的付款方式：在購物車點過的用點的；維修單已經收過款的，照維修單填的付款方式；其他先當現金 */
function posPrePays(total, methods) {
  if (posCart.pm && methods.includes(posCart.pm)) return [{ m: posCart.pm, amt: total }];
  const by = {}; posCart.items.forEach(it => { const m = it.pre && methods.includes(it.pm) ? it.pm : '現金'; by[m] = (by[m] || 0) + posLineNet(it); });
  let cut = Object.values(by).reduce((t, v) => t + v, 0) - total; // 整單折扣：先從現金扣
  ['現金', ...Object.keys(by).filter(m => m !== '現金')].forEach(m => { const x = Math.min(cut, by[m] || 0); if (x > 0) { by[m] -= x; cut -= x; } });
  const l = Object.keys(by).filter(m => by[m] > 0).map(m => ({ m, amt: by[m] }));
  return l.length ? l : [{ m: '現金', amt: total }];
}
/** 結帳視窗：付款方式（可混合）、收現金找零 */
function posPayDialog() {
  const c = posCart, total = posTotal(), set = posD.settings;
  if (c.items.some(it => String(it.price).trim() === '')) return toast('有品項還沒填單價');
  if (c.taxId && !/^\d{8}$/.test(c.taxId)) return toast('統一編號要是 8 位數字');
  const pays = posPrePays(total, set.pays), pre = c.items.some(it => it.pre);
  let received = '';
  const reqId = 'pos' + Date.now() + Math.random().toString(36).slice(2, 8);
  const w = document.createElement('div'); w.className = 'ask-wrap';
  document.body.appendChild(w);
  const cashAmt = () => pays.filter(p => p.m === '現金').reduce((t, p) => t + numv(p.amt), 0);
  const draw = () => {
    const paid = pays.reduce((t, p) => t + numv(p.amt), 0), cash = cashAmt(), rec = received === '' ? cash : numv(received), change = rec - cash;
    w.innerHTML = `<div class="ask-box pos-box"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:18px">結帳</b><span>應收 <b class="num" style="font-size:24px">NT$ ${pm(total)}</b></span></div>
      <div class="pos-methods">${set.pays.map(m => `<button type="button" data-m="${esc(m)}" class="${pays.length === 1 && pays[0].m === m ? 'on' : ''}">${esc(m)}</button>`).join('')}</div>
      <p class="small muted" style="margin:4px 0 8px">${pre ? '維修單已經收過款，付款方式照維修單帶入，核對後按確認。' : '點付款方式切換；要混合付款按「＋ 再加一種」'}</p>
      ${pays.map((p, i) => `<div class="pos-payrow"><select class="input" data-pm="${i}">${set.pays.map(m => `<option ${m === p.m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <input class="input num" data-pa="${i}" inputmode="numeric" value="${esc(p.amt)}">${pays.length > 1 ? `<button type="button" class="ph-del static" data-pd="${i}">✕</button>` : ''}</div>`).join('')}
      <button type="button" class="link" id="ppAdd">＋ 再加一種付款方式</button>
      ${paid !== total ? `<p class="err" style="margin:6px 0">付款合計 NT$ ${pm(paid)}，${paid < total ? '還差' : '多了'} NT$ ${pm(Math.abs(total - paid))}</p>` : ''}
      ${cash ? `<div class="pos-cashin"><label class="field" style="margin:0"><span>收客人現金</span><input class="input num" id="ppRec" inputmode="numeric" value="${esc(received)}" placeholder="${cash}"></label>
        <div class="pos-notes">${[...new Set([cash, Math.ceil(cash / 100) * 100, Math.ceil(cash / 500) * 500, Math.ceil(cash / 1000) * 1000, Math.ceil(cash / 1000) * 1000 + 1000])].filter(v => v >= cash).slice(0, 5).map(v => `<button type="button" data-rec="${v}">${v === cash ? '剛好' : '$' + pm(v)}</button>`).join('')}</div>
        <div class="pos-change ${change < 0 ? 'bad' : ''}">找零 <b class="num">NT$ ${pm(Math.max(0, change))}</b>${change < 0 ? '　收的現金不夠' : ''}</div></div>` : ''}
      <p class="err" id="ppErr"></p>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-v="0">返回</button><button type="button" class="btn btn-dark" data-v="1" ${paid !== total || change < 0 ? 'disabled' : ''}>確認收款</button></div></div>`;
    $$('[data-m]', w).forEach(b => b.onclick = () => { if (pays.length === 1) { pays[0].m = b.dataset.m; pays[0].amt = total; } else { const left = total - pays.reduce((t, p) => t + numv(p.amt), 0); if (left > 0) pays.push({ m: b.dataset.m, amt: left }); } draw(); });
    $$('[data-pm]', w).forEach(s => s.onchange = () => { pays[+s.dataset.pm].m = s.value; draw(); });
    $$('[data-pa]', w).forEach(i => i.onchange = () => { pays[+i.dataset.pa].amt = numv(i.value); draw(); });
    $$('[data-pd]', w).forEach(b => b.onclick = () => { pays.splice(+b.dataset.pd, 1); draw(); });
    $('#ppAdd', w).onclick = () => { const left = total - pays.reduce((t, p) => t + numv(p.amt), 0); pays.push({ m: set.pays.find(m => !pays.some(p => p.m === m)) || set.pays[0], amt: Math.max(0, left) }); draw(); };
    if ($('#ppRec', w)) $('#ppRec', w).onchange = e => { received = e.target.value; draw(); };
    $$('[data-rec]', w).forEach(b => b.onclick = () => { received = b.dataset.rec; draw(); });
  };
  w.onclick = async e => {
    const v = e.target.dataset && e.target.dataset.v;
    if (v === '0' || e.target === w) return w.remove();
    if (v !== '1') return;
    const btn = e.target; btn.disabled = true; btn.textContent = '結帳中…';
    const low = c.items.filter(it => it.kind === 'part').map(it => ({ it, p: posD.parts.find(x => x.id === it.pid) })).filter(x => x.p && numv(x.it.qty) > x.p.qty);
    try {
      const r = await api('posSale', { requestId: reqId, wh: posWh, items: c.items.map(it => ({ kind: it.kind, pid: it.pid, sku: it.sku, rid: it.rid, ri: it.ri, pre: it.pre, name: it.name, qty: numv(it.qty), price: numv(it.price), disc: numv(it.disc) })),
        discount: numv(c.discount), pays: pays.filter(p => numv(p.amt)).map(p => ({ m: p.m, amt: numv(p.amt) })), received: received === '' ? cashAmt() : numv(received),
        phone: c.phone, member: c.member, taxId: c.taxId, carrier: c.carrier, note: c.note });
      w.remove(); posCartClear(); posRepairsStale(r.sale.items); await posLoad(); posCashierPage(); posReceiptDialog(r.sale, true);
      if (low.length) toast(`提醒：${low.map(x => x.p.name).join('、')} 庫存已不足，記得補貨`);
    } catch (x) { if (x.auth) return start(); $('#ppErr', w).textContent = x.message; btn.disabled = false; btn.textContent = '確認收款'; }
  };
  draw();
}
/** 收據列印設定：每台裝置各自記（有接出單機的那台才要自動印）。電腦預設自動印；iPad／手機預設不印 */
const posPrn = () => { let x = {}; try { x = JSON.parse(localStorage.getItem('posPrn') || '{}') || {}; } catch (e) {} return { auto: x.auto == null ? !isIOS() && !/Android/i.test(navigator.userAgent) : !!x.auto, w: x.w === 58 ? 58 : 80 }; };
const posPrnSet = x => { try { localStorage.setItem('posPrn', JSON.stringify({ ...posPrn(), ...x })); } catch (e) { toast('這台裝置沒辦法記住設定'); } };
function posReceiptDialog(o, sold) {
  const auto = sold && posPrn().auto;
  const w = document.createElement('div'); w.className = 'ask-wrap';
  w.innerHTML = `<div class="ask-box pos-box"><div style="font-size:42px;line-height:1">✅</div><b style="font-size:19px">${o.type === '退貨' ? '退貨完成' : '結帳完成'}</b>
    <p class="num" style="margin:4px 0 2px">${esc(o.id)}</p>
    <p style="font-size:22px;margin:6px 0"><b class="num">NT$ ${pm(Math.abs(o.total))}</b></p>
    ${o.change ? `<p class="pos-change" style="justify-content:center">找零 <b class="num">NT$ ${pm(o.change)}</b></p>` : ''}
    ${P('repair') ? [...new Set(o.items.filter(it => it.kind === 'rep' && !it.pre).map(it => it.rid))].map(rid => `<button class="btn btn-ghost btn-block" data-rp="${esc(rid)}" style="margin-bottom:10px">✍️ 回維修單 ${esc(rid)} 簽名取件</button>`).join('') : ''}
    ${sold ? `<label class="small muted" style="display:flex;gap:8px;align-items:center;justify-content:center;margin:0 0 12px;cursor:pointer"><input type="checkbox" id="rcAuto" ${auto ? 'checked' : ''}>結帳後自動列印收據（這台裝置）</label>` : ''}
    <div class="ask-btns"><button class="btn btn-ghost" data-v="p">🖨 ${auto ? '再印一張' : '列印收據'}</button><button class="btn btn-dark" data-v="0">完成</button></div></div>`;
  document.body.appendChild(w);
  w.onclick = e => { const v = e.target.dataset && e.target.dataset.v, rid = e.target.dataset && e.target.dataset.rp; if (rid) { w.remove(); return posOpenRepair(rid); } if (v === 'p') posPrint(o); else if (v === '0' || e.target === w) w.remove(); };
  if (sold) $('#rcAuto', w).onchange = e => { posPrnSet({ auto: e.target.checked }); toast(e.target.checked ? '下次結帳會自動列印' : '已關閉自動列印'); };
  if (auto) posPrint(o);
}
/** 出單機列印：照內容長度裁紙，一張印完（80mm 可印 72mm、58mm 可印 48mm） */
function posSlip(title, inner) {
  const w = posPrn().w, bw = w === 58 ? 48 : 72, m = (w - bw) / 2;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const doc = f.contentDocument;
  doc.open(); doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>html,body{margin:0;padding:0}body{width:${bw}mm;font-family:-apple-system,'PingFang TC','Noto Sans TC','Microsoft JhengHei',sans-serif;font-size:${w === 58 ? 11 : 12}px;color:#000;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}.c{text-align:center}hr{border:0;border-top:1px dashed #000;margin:6px 0}</style></head><body><div id="slip">${inner}</div></body></html>`); doc.close();
  setTimeout(() => {
    const h = Math.ceil(doc.getElementById('slip').getBoundingClientRect().height / 96 * 25.4) + 10; // 上下各留 4mm，再多 2mm 免得跳第二頁
    const st = doc.createElement('style'); st.textContent = `@page{size:${w}mm ${Math.max(h, w + 1)}mm;margin:4mm ${m}mm}`; doc.head.appendChild(st);
    f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000);
  }, 300);
}
/** 收據：80mm 感熱紙（一般印表機也可以印） */
function posPrint(o, cfg) {
  const set = cfg || (posD && posD.settings) || {};
  const row = (a, b, st = '') => `<tr><td style="${st}">${a}</td><td style="text-align:right;${st}">${b}</td></tr>`;
  posSlip(`收據 ${o.id}`, `
    <div class="c" style="font-size:15px;font-weight:800">${esc(set.header || '佛斯特先生 FirstFix')}</div>${set.phone ? `<div class="c">${esc(set.phone)}</div>` : ''}
    <div class="c" style="margin-top:4px;font-weight:700">${o.type === '退貨' ? '退貨單' : '銷售收據'}${o.status === '已作廢' ? '（已作廢）' : ''}</div><hr>
    <table>${row('單號', esc(o.id))}${row('時間', esc(o.at))}${row('門市', esc(o.wh))}${row('收銀員', esc(o.cashier))}${o.ref ? row('原銷售單', esc(o.ref)) : ''}${o.member || o.phone ? row('會員', esc((o.member || '') + ' ' + (o.phone ? '***' + o.phone.slice(-3) : ''))) : ''}${o.taxId ? row('統一編號', esc(o.taxId)) : ''}${o.carrier ? row('載具', esc(o.carrier)) : ''}</table><hr>
    <table>${o.items.map(it => `<tr><td colspan="2"><b>${esc(it.name)}</b>${it.serial ? `<br><span style="font-size:10px">IMEI ${esc(it.serial)}</span>` : ''}${it.kind === 'rep' ? `<br><span style="font-size:10px">${esc(posRepSub(it))}</span>` : ''}</td></tr>${row(`&nbsp;${it.qty} × ${pm(it.price)}${it.disc ? `（折 ${pm(it.disc)}）` : ''}`, pm(it.amount))}`).join('')}</table><hr>
    <table>${o.type === '銷售' ? row('小計', pm(o.subtotal)) + (o.discount ? row('整單折扣', '-' + pm(o.discount)) : '') : ''}${row(`<b>${o.type === '退貨' ? '退款' : '合計'}</b>`, `<b style="font-size:15px">NT$ ${pm(Math.abs(o.total))}</b>`)}
      ${o.pays.map(p => row(esc(p.m), pm(Math.abs(p.amt)))).join('')}${o.received ? row('收現金', pm(o.received)) + row('找零', pm(o.change)) : ''}</table><hr>
    ${o.note ? `<div>備註：${esc(o.note)}</div>` : ''}<div class="c" style="margin-top:6px">${esc(set.footer || '')}</div>
  `);
}

/* ---------- 當日雜支（從收銀機拿現金付的小額支出，日結現金會扣掉） ---------- */
function posCostForm(done) {
  const sh = posD.shift, w = document.createElement('div'), key = 'ct' + Date.now() + Math.random().toString(36).slice(2, 7);
  let cat = '', busy = false;
  w.className = 'ask-wrap';
  w.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true" aria-label="當日雜支" style="text-align:left;max-width:420px;width:100%"><p style="font-weight:700;margin:0 0 4px">當日雜支</p><p class="small muted" style="margin:0 0 12px">從收銀機拿現金付的支出，日結時會自動扣掉。</p>
    <div class="field"><span>項目</span><div style="display:flex;flex-wrap:wrap;gap:8px">${posD.settings.costs.map(c => `<button type="button" class="btn btn-ghost btn-sm" data-cc="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
    <label class="field"><span>金額（NT$）</span><input class="input num" id="ctAmt" inputmode="numeric" autocomplete="off"></label>
    <label class="field"><span id="ctNL">說明（選填）</span><input class="input" id="ctNote" maxlength="60" placeholder="例：買衛生紙、寄貨運費"></label>
    <p class="err" id="ctErr" style="margin:0 0 10px"></p><div class="ask-btns"><button type="button" class="btn btn-ghost" id="ctNo">取消</button><button type="button" class="btn btn-dark" id="ctOk">登記</button></div></div>`;
  document.body.appendChild(w);
  const err = m => { $('#ctErr', w).textContent = m; };
  $$('[data-cc]', w).forEach(b => b.onclick = () => { cat = b.dataset.cc; $$('[data-cc]', w).forEach(x => { x.className = 'btn btn-sm ' + (x === b ? 'btn-dark' : 'btn-ghost'); }); $('#ctNL', w).textContent = cat === '其他' ? '說明（必填）' : '說明（選填）'; err(''); $('#ctAmt', w).focus(); });
  $('#ctNo', w).onclick = () => { if (!busy) w.remove(); };
  $('#ctOk', w).onclick = async e => {
    const amt = numv($('#ctAmt', w).value), note = $('#ctNote', w).value.trim(), btn = e.currentTarget;
    if (!cat) return err('請選擇雜支項目');
    if (!(amt > 0)) return err('請填寫雜支金額');
    if (cat === '其他' && !note) return err('選「其他」請填寫說明');
    busy = btn.disabled = true; err('儲存中…');
    try { const r = await api('posCost', { id: sh.id, act: 'add', key, cat, amt, note }); posD.shift = r.shift; w.remove(); done(); }
    catch (x) { if (x.auth) { w.remove(); return start(); } busy = btn.disabled = false; err(x.message); }
  };
}
/* ---------- 開班／日結／交班紀錄 ---------- */
/** 現金拆開列：開班零用金、現金收款、雜支。加起來和系統金額不一樣就不拆（避免誤導） */
function posCashParts(sh) {
  const f = numv(sh.float), c = (sh.sum.pays || {})['現金'] || 0, x = sh.sum.cost || 0, t = (sh.sum.expected || {})['現金'] || 0;
  return f + c - x === t ? [['開班零用金', f], [c < 0 ? '現金退款' : '現金收款', c], ...(x ? [['當日雜支', -x]] : [])] : [];
}
/** 門市收購金（和收銀機現金分開）：上次日結剩餘、補入、取出、收購付出 */
const BUY_CASH = '收購金';
const posBuyParts = sh => (b => b ? [['收購金（上次日結剩餘）', b.start], ...(b.put ? [['補入', b.put]] : []), ...(b.out ? [['取出', -b.out]] : []), [`收購付出（${b.n} 筆）`, -b.paid]] : [])(sh.sum.buy);
const posAmt = v => (v < 0 ? '－$' : '$') + pm(Math.abs(v));
async function posShiftPage(refresh) {
  const sh = posD.shift, set = posD.settings;
  app.innerHTML = `${posTabs('pos/shift')}
    <div class="pos-top">${!SHOP ? `<select class="input" id="posWh" style="max-width:160px;border-radius:999px">${posD.whs.map(w => `<option ${w === posWh ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select>` : `<b>${esc(posWh)}</b>`}</div>
    <div id="shCur"></div><h3 style="margin:22px 4px 8px">交班紀錄 <span class="small muted" style="font-weight:400">點已日結的班可列印日結表</span></h3><div id="shHist"><div class="spinner"></div></div>`;
  if ($('#posWh')) $('#posWh').onchange = async e => { posWh = e.target.value; if (await posLoad()) posShiftPage(); };
  if (!sh) {
    $('#shCur').innerHTML = `<div class="card"><h3>開班</h3><p class="small muted" style="margin:0 0 10px">${esc(posWh)} 目前沒有營業中的班。</p>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><label class="field" style="margin:0;flex:1;min-width:160px"><span>零用金（NT$）</span><input class="input num" id="shFloat" inputmode="numeric" value="5000"></label>
      <label class="field" style="margin:0;flex:2;min-width:200px"><span>交接備註（選填）</span><input class="input" id="shNote"></label><button class="btn btn-dark" id="shOpen" ${P('use_pos') ? '' : 'disabled'}>開班</button></div><p class="err" id="shErr"></p></div>`;
    $('#shOpen').onclick = async e => {
      const btn = e.currentTarget; btn.disabled = true;
      try { await api('posShiftOpen', { wh: posWh, float: $('#shFloat').value, note: $('#shNote').value }); await posLoad(); toast('已開班'); posShiftPage(); }
      catch (x) { if (x.auth) return start(); $('#shErr').textContent = x.message; btn.disabled = false; }
    };
  } else {
    const methods = [...new Set([...set.pays, ...Object.keys(sh.sum.expected)])].filter(m => m === '現金' || m === BUY_CASH || sh.sum.expected[m]).sort((a, b) => (a === BUY_CASH) - (b === BUY_CASH));
    const costs = sh.costs || [];
    $('#shCur').innerHTML = `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">當日雜支 <span class="num" id="shCostSum">NT$ ${pm(sh.sum.cost || 0)}</span></h3><button class="btn btn-ghost btn-sm" id="shCost" ${P('use_pos') ? '' : 'disabled'}>＋ 登記雜支</button></div>
      ${costs.length ? `<table class="table sh-cost" style="margin-top:8px"><tbody>${costs.map(c => `<tr><td><b>${esc(c.cat)}</b><div class="sub">${esc([c.note, c.at.slice(5) + ' ' + c.by].filter(Boolean).join('・'))}</div></td><td class="num">$${pm(c.amt)}</td><td style="width:1%"><button type="button" class="ph-del static" data-cd="${esc(c.key)}" aria-label="刪除這筆雜支" ${P('use_pos') ? '' : 'disabled'}>✕</button></td></tr>`).join('')}</tbody></table>` : '<p class="small muted" style="margin:8px 0 0">這一班還沒有雜支。從收銀機拿現金買東西、付運費，都記在這裡。</p>'}</div>
    <div class="card"><div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px"><h3 style="margin:0">🟢 營業中 <span class="num">${esc(sh.id)}</span></h3><span class="small muted">${esc(sh.openBy)} ${esc(sh.openAt)} 開班・零用金 $${pm(sh.float)}</span></div>
      <p class="small muted" style="margin:6px 0 12px">本班 ${sh.sum.count} 筆銷售，各付款方式收款如下（不含開班零用金）：</p>${posPaysBar(sh.sum.net, sh.sum.pays || {}, true)}
      <p class="small muted" style="margin:14px 0 12px">請清點各付款方式（現金請連零用金一起點${sh.sum.buy ? '；收購金另外點' : ''}），系統會比對差額。</p>
      <table class="table sh-cnt"><thead><tr><th>付款方式</th><th class="num">系統金額</th><th class="num">清點金額</th><th class="num">差額</th></tr></thead><tbody>
      ${methods.map(m => `${m === '現金' || m === BUY_CASH ? (m === '現金' ? posCashParts(sh) : posBuyParts(sh)).map(([n, v]) => `<tr class="sh-p"><td>${n}</td><td class="num">${posAmt(v)}</td><td class="x"></td><td class="x"></td></tr>`).join('') : ''}<tr><td><b>${m === '現金' ? '現金合計' : m === BUY_CASH ? '收購金剩餘' : esc(m)}</b>${m === '現金' ? '<div class="sub">收銀機裡應該有的現金</div>' : m === BUY_CASH ? '<div class="sub">收購專用的現金，和收銀機分開點</div>' : ''}</td><td class="num" data-l="系統金額">${posAmt(sh.sum.expected[m] || 0)}</td><td class="num" data-l="清點金額"><input class="input num" data-cnt="${esc(m)}" inputmode="numeric" aria-label="${esc(m)}清點金額"></td><td class="num" data-l="差額" data-dif="${esc(m)}">—</td></tr>`).join('')}</tbody></table>
      <label class="field" style="margin-top:10px"><span>交班備註（選填）</span><input class="input" id="shNote" placeholder="例：交給晚班 Eddie、零用金留 5000"></label>
      <button class="btn btn-dark btn-block" id="shClose" ${P('use_pos') ? '' : 'disabled'}>日結／交班</button><p class="err" id="shErr"></p></div>`;
    $$('[data-cnt]').forEach(i => i.oninput = () => { const m = i.dataset.cnt, td = $(`[data-dif="${m}"]`); if (i.value === '') { td.textContent = '—'; td.style.color = ''; return; } const dv = numv(i.value) - (sh.sum.expected[m] || 0); td.textContent = (dv > 0 ? '+' : '') + pm(dv); td.style.color = dv ? '#e5484d' : '#1a7f37'; });
    // 登記或刪除雜支後重畫，已經填的清點金額和備註要留著
    const redraw = () => { const v = {}, n = $('#shNote').value; $$('[data-cnt]').forEach(i => { v[i.dataset.cnt] = i.value; }); posShiftPage(); $$('[data-cnt]').forEach(i => { i.value = v[i.dataset.cnt] || ''; if (i.value) i.oninput(); }); $('#shNote').value = n; };
    $('#shCost').onclick = () => posCostForm(() => { toast('已登記雜支'); redraw(); });
    $$('[data-cd]').forEach(b => b.onclick = async () => {
      const c = costs.find(x => x.key === b.dataset.cd);
      if (!(await ask(`刪除這筆雜支？\n\n${c.cat} NT$ ${pm(c.amt)}${c.note ? '\n' + c.note : ''}`, '刪除'))) return;
      b.disabled = true;
      try { const r = await api('posCost', { id: sh.id, act: 'del', key: c.key }); posD.shift = r.shift; toast('已刪除雜支'); redraw(); }
      catch (x) { if (x.auth) return start(); $('#shErr').textContent = x.message; b.disabled = false; }
    });
    $('#shClose').onclick = async e => {
      const counted = {}; let miss = '';
      $$('[data-cnt]').forEach(i => { if (i.value.trim() === '') miss = miss || i.dataset.cnt; counted[i.dataset.cnt] = i.value; });
      if (miss) return ($('#shErr').textContent = '請填寫「' + miss + '」清點金額');
      const diffs = Object.keys(counted).filter(m => numv(counted[m]) !== (sh.sum.expected[m] || 0));
      if (!(await ask(diffs.length ? `有差額：\n${diffs.map(m => `${m}：${numv(counted[m]) - (sh.sum.expected[m] || 0) > 0 ? '+' : ''}${pm(numv(counted[m]) - (sh.sum.expected[m] || 0))}`).join('\n')}\n\n確定日結？` : '帳款相符，確定日結？', '確定日結'))) return;
      const btn = e.target; btn.disabled = true;
      try { const r = await api('posShiftClose', { id: sh.id, counted, note: $('#shNote').value }); await posLoad(); toast('已日結，可在下方交班紀錄點該班列印日結表'); posShiftPage(); }
      catch (x) { if (x.auth) return start(); $('#shErr').textContent = x.message; btn.disabled = false; }
    };
  }
  try {
    const list = (await api('posShifts', { wh: posWh })).shifts;
    $('#shHist').innerHTML = list.length ? `<table class="table"><thead><tr><th>班別</th><th>開班</th><th>日結</th><th class="num">筆數</th><th class="num">淨額</th><th class="num">差額</th><th class="hide-m">備註</th></tr></thead><tbody>
      ${list.map(x => { const dt = x.diff ? Object.keys(x.diff).reduce((t, m) => t + x.diff[m], 0) : null;
        return `<tr data-sh="${esc(x.id)}"><td class="num">${esc(x.id)}<div class="sub">${esc(x.wh)}</div></td><td class="small">${esc(x.openAt)}<div class="sub">${esc(x.openBy)}・零用金 $${pm(x.float)}</div></td>
        <td class="small">${x.status === '營業中' ? pBadge('營業中', '#34C759') : `${esc(x.closeAt)}<div class="sub">${esc(x.closeBy)}</div>`}</td><td class="num">${x.sum.count}</td><td class="num">$${pm(x.sum.net)}${Object.keys(x.sum.pays || {}).filter(m => x.sum.pays[m]).map(m => `<div class="sub">${esc(m)} $${pm(x.sum.pays[m])}</div>`).join('')}${x.sum.cost ? `<div class="sub">雜支 $${pm(x.sum.cost)}</div>` : ''}${x.sum.buy ? `<div class="sub">收購 ${x.sum.buy.n} 筆 $${pm(x.sum.buy.paid)}</div>` : ''}</td>
        <td class="num" style="font-weight:700;color:${dt ? '#e5484d' : '#1a7f37'}">${dt == null ? '' : dt ? (dt > 0 ? '+' : '') + pm(dt) : '相符'}</td><td class="hide-m small">${esc(x.note || '')}</td></tr>`; }).join('')}</tbody></table>` : '<div class="card empty">還沒有交班紀錄</div>';
    $$('[data-sh]').forEach(tr => tr.onclick = () => { const x = list.find(y => y.id === tr.dataset.sh); if (x && x.status !== '營業中') posPrintShift(x); });
  } catch (x) { if (x.auth) return start(); $('#shHist').innerHTML = `<div class="card empty">${esc(x.message)}</div>`; }
}
function posPrintShift(x) {
  const ms = [...new Set([...Object.keys(x.sum.expected || {}), ...Object.keys(x.counted || {})])];
  const td = 'border:1px solid #999;padding:4px 6px';
  posSlip(`日結 ${x.id}`, `
    <div style="text-align:center;font-size:15px;font-weight:800">日結表</div><div style="text-align:center">${esc(x.wh)}・${esc(x.id)}</div>
    <p>開班：${esc(x.openAt)} ${esc(x.openBy)}<br>日結：${esc(x.closeAt)} ${esc(x.closeBy)}<br>開班零用金：${pm(x.float)}<br>銷售 ${x.sum.count} 筆</p>
    <p style="margin-bottom:4px"><b>收款總額 NT$ ${pm(x.sum.net)}</b></p><table style="margin-bottom:10px">${Object.keys(x.sum.pays || {}).map(m => `<tr><td style="${td}">${esc(m)}</td><td style="${td};text-align:right">${pm(x.sum.pays[m])}</td></tr>`).join('')}</table>${(l => l.length ? `<p style="margin-bottom:4px"><b>現金明細</b></p><table style="margin-bottom:10px">${[...l, ['現金合計', x.sum.expected['現金'] || 0]].map(([n, v], i) => `<tr><td style="${td}">${i === l.length ? `<b>${n}</b>` : n}</td><td style="${td};text-align:right">${i === l.length ? `<b>${pm(v)}</b>` : pm(v)}</td></tr>`).join('')}</table>` : '')(posCashParts(x))}${x.sum.buy ? `<p style="margin-bottom:4px"><b>收購金明細</b>（和收銀機現金分開）</p><table style="margin-bottom:10px">${posBuyParts(x).map(([n, v]) => `<tr><td style="${td}">${n}</td><td style="${td};text-align:right">${pm(v)}</td></tr>`).join('')}<tr><td style="${td}"><b>收購金剩餘</b></td><td style="${td};text-align:right"><b>${pm(x.sum.buy.end)}</b></td></tr></table>` : ''}<p style="margin-bottom:4px"><b>清點</b>（現金含開班零用金）</p>
    <table><tr><th style="${td}">方式</th><th style="${td}">系統</th><th style="${td}">清點</th><th style="${td}">差額</th></tr>${ms.map(m => `<tr><td style="${td}">${esc(m)}</td><td style="${td};text-align:right">${pm((x.sum.expected || {})[m] || 0)}</td><td style="${td};text-align:right">${pm((x.counted || {})[m] || 0)}</td><td style="${td};text-align:right">${pm((x.diff || {})[m] || 0)}</td></tr>`).join('')}</table>
    ${(x.costs || []).length ? `<p style="margin-bottom:4px"><b>當日雜支 NT$ ${pm(x.sum.cost)}</b>（系統現金已扣除）</p><table>${x.costs.map(c => `<tr><td style="${td}">${esc(c.cat)}${c.note ? '：' + esc(c.note) : ''}</td><td style="${td};text-align:right;white-space:nowrap">${pm(c.amt)}</td></tr>`).join('')}</table>` : ''}
    ${x.note ? `<p>備註：${esc(x.note)}</p>` : ''}<div style="margin-top:30px;border-bottom:1px solid #000;height:30px"></div><div>日結人員簽名</div>`);
}

/* ---------- 銷售查詢 ---------- */
async function posSalesPage(refresh) {
  const q = posSalesQ;
  if (!q.from && !q.to) { q.from = localDay(); q.to = localDay(); }
  app.innerHTML = `${posTabs('pos/sales')}
    <div class="card" style="margin-top:18px"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;align-items:end">
      <label class="field" style="margin:0"><span>從</span><input class="input" type="date" id="sqFrom" value="${esc(q.from)}"></label>
      <label class="field" style="margin:0"><span>到</span><input class="input" type="date" id="sqTo" value="${esc(q.to)}"></label>
      <label class="field" style="margin:0"><span>門市</span><select class="input" id="sqWh"><option value="">全部</option>${['總倉', '永和門市'].map(w => `<option ${w === q.wh ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
      <label class="field" style="margin:0"><span>收銀員</span><input class="input" id="sqCa" value="${esc(q.cashier)}" placeholder="全部"></label>
      <label class="field" style="margin:0;grid-column:span 2"><span>搜尋</span><input class="input" id="sqQ" value="${esc(q.q)}" placeholder="單號、會員電話／姓名、品名、統編"></label>
      <div style="display:flex;gap:8px"><button class="btn btn-dark btn-sm" id="sqGo">查詢</button><button class="btn btn-ghost btn-sm" id="sqCsv">⬇ CSV</button></div></div></div>
    <div id="sqOut"><div class="spinner"></div></div>`;
  const run = async () => {
    Object.assign(q, { from: $('#sqFrom').value, to: $('#sqTo').value, wh: $('#sqWh').value, cashier: $('#sqCa').value.trim(), q: $('#sqQ').value.trim() });
    $('#sqOut').innerHTML = '<div class="spinner"></div>';
    try { const r = await api('posSales', q); posSalesList = r.sales; if (!posD) posD = { settings: (await api('posData', {})).settings }; }
    catch (e) { if (e.auth) return start(); $('#sqOut').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
    draw();
  };
  const draw = () => {
    const L = posSalesList, live = L.filter(o => o.status !== '已作廢'), sales = live.filter(o => o.type === '銷售'), rets = live.filter(o => o.type === '退貨');
    const amt = sales.reduce((t, o) => t + o.total, 0), ret = rets.reduce((t, o) => t - o.total, 0), cost = live.reduce((t, o) => t + (o.cost || 0), 0), prof = P('view_profit') && live.every(o => o.cost !== null);
    const by = {}; live.forEach(o => o.pays.forEach(p => { by[p.m] = (by[p.m] || 0) + p.amt; }));
    $('#sqOut').innerHTML = `<div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="stat" style="--c:#0A84FF"><div class="n">${sales.length}</div><div class="l">銷售筆數</div></div>
      <div class="stat" style="--c:#34C759"><div class="n">$${pm(amt)}</div><div class="l">銷售金額</div></div>
      <div class="stat" style="--c:#FF9500"><div class="n">$${pm(ret)}</div><div class="l">退貨 ${rets.length} 筆</div></div>
      <div class="stat" style="--c:#1d1d1f"><div class="n">$${pm(amt - ret)}</div><div class="l">淨額</div></div>
      ${prof && !SHOP ? `<div class="stat" style="--c:#5E5CE6"><div class="n">$${pm(amt - ret - cost)}</div><div class="l">毛利</div></div>` : ''}</div>${live.length ? posPaysBar(amt - ret, by) : ''}
      ${L.length ? `<table class="table"><thead><tr><th>單號</th><th>時間</th><th class="hide-m">品項</th><th class="hide-m">會員</th><th class="num">金額</th><th>付款</th><th>狀態</th></tr></thead><tbody>
      ${L.map(o => `<tr data-s="${esc(o.id)}" style="${o.status === '已作廢' ? 'opacity:.5' : ''}"><td class="num"><b>${esc(o.id)}</b>${o.type === '退貨' ? `<div class="sub">退 ${esc(o.ref)}</div>` : ''}</td><td class="small">${esc(o.at)}<div class="sub">${esc(o.wh)}・${esc(o.cashier)}</div></td>
        <td class="hide-m small">${esc(o.items.map(it => it.name + (it.qty > 1 ? '×' + it.qty : '')).join('、')).slice(0, 80)}</td><td class="hide-m small">${esc(o.member || '')}${o.phone ? `<div class="sub num">${esc(o.phone)}</div>` : ''}</td>
        <td class="num" style="font-weight:700;color:${o.total < 0 ? '#e5484d' : ''}">$${pm(o.total)}</td><td class="small">${o.pays.length > 1 ? o.pays.map(p => `<div>${esc(p.m)} $${pm(p.amt)}</div>`).join('') : esc(o.pays.map(p => p.m).join(''))}</td><td>${pBadge(o.type === '退貨' && o.status === '已完成' ? '退貨' : o.status, o.type === '退貨' && o.status === '已完成' ? '#FF2D55' : POS_STATUS_COLOR[o.status])}</td></tr>`).join('')}</tbody></table>` : '<div class="card empty">沒有符合的銷售</div>'}`;
    $$('[data-s]').forEach(tr => tr.onclick = () => posSaleDrawer(L.find(o => o.id === tr.dataset.s)));
  };
  $('#sqGo').onclick = run;
  $('#sqQ').onkeydown = e => { if (e.key === 'Enter') run(); };
  $('#sqCsv').onclick = () => { if (!posSalesList) return; const c = P('view_profit') && !SHOP;
    csvDownload(`POS銷售明細_${q.from}_${q.to}.csv`, ['單號', '類別', '時間', '門市', '收銀員', '狀態', '會員', '電話', '品項', '編號', '數量', '單價', '折扣', '金額', ...(c ? ['成本'] : []), '付款', '統編', '載具', '原單'],
      [].concat(...posSalesList.map(o => o.items.map(it => [o.id, o.type, o.at, o.wh, o.cashier, o.status, o.member, o.phone, it.name, it.pid || it.sku || it.rid || '', it.qty, it.price, it.disc, it.amount, ...(c ? [it.cost == null ? '' : it.cost * it.qty * (o.type === '退貨' ? -1 : 1)] : []), o.pays.map(p => p.m + ' ' + p.amt).join('、'), o.taxId, o.carrier, o.ref])))); };
  if (posSalesList && !refresh) draw(); else run();
}
function posSaleDrawer(o) {
  if (!o) return;
  const d = $('#drawer'); d.classList.add('wide');
  const canRet = o.type === '銷售' && (o.status === '已完成' || o.status === '部分退貨') && P('use_pos');
  const canVoid = o.status === '已完成' && (P('manage_pos') || P('use_pos'));
  d.innerHTML = `<div class="d-head"><b class="num">${esc(o.id)}</b>${pBadge(o.type === '退貨' && o.status === '已完成' ? '退貨單' : o.status, o.type === '退貨' ? '#FF2D55' : POS_STATUS_COLOR[o.status])}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card"><div class="pos-kv">
      <div><span>時間</span><b>${esc(o.at)}</b></div><div><span>門市</span><b>${esc(o.wh)}</b></div><div><span>收銀員</span><b>${esc(o.cashier)}</b></div><div><span>班別</span><b class="num">${esc(o.shift)}</b></div>
      ${o.ref ? `<div><span>原銷售單</span><b class="num">${esc(o.ref)}</b></div>` : ''}${o.member || o.phone ? `<div><span>會員</span><b>${esc(o.member || '')} <span class="num">${esc(o.phone)}</span></b></div>` : ''}
      ${o.taxId ? `<div><span>統一編號</span><b class="num">${esc(o.taxId)}</b></div>` : ''}${o.carrier ? `<div><span>載具</span><b>${esc(o.carrier)}</b></div>` : ''}${o.note ? `<div><span>${o.type === '退貨' ? '退貨原因' : '備註'}</span><b>${esc(o.note)}</b></div>` : ''}
      ${o.voidAt ? `<div><span>作廢</span><b>${esc(o.voidAt)} ${esc(o.voidBy)}：${esc(o.voidReason)}</b></div>` : ''}</div></div>
      <div class="card"><h3>品項</h3><table class="table"><thead><tr><th>品名</th><th class="num">數量</th><th class="num">單價</th><th class="num">折扣</th><th class="num">金額</th>${posProfitOk(o) ? '<th class="num">成本</th>' : ''}</tr></thead><tbody>
        ${o.items.map(it => `<tr><td>${it.kind === 'dev' ? '📱 ' : it.kind === 'rep' ? '🔧 ' : ''}${esc(it.name)}<div class="sub num">${esc(it.pid || it.sku || posRepSub(it) || '手動品項')}${it.serial ? '・' + esc(it.serial) : ''}${it.ret ? `・<span style="color:#e5484d">已退 ${it.ret}</span>` : ''}</div></td><td class="num">${it.qty}</td><td class="num">${pm(it.price)}</td><td class="num">${it.disc ? pm(it.disc) : ''}</td><td class="num">${pm(it.amount)}</td>${posProfitOk(o) ? `<td class="num">${pm(it.cost * it.qty)}</td>` : ''}</tr>`).join('')}</tbody></table>
        <div class="pos-sum" style="margin-top:8px">${o.discount ? `<div><span>整單折扣</span><b class="num">-$${pm(o.discount)}</b></div>` : ''}<div class="pos-total"><span>${o.type === '退貨' ? '退款' : '合計'}</span><b class="num">NT$ ${pm(Math.abs(o.total))}</b></div>
        ${o.pays.map(p => `<div><span>${esc(p.m)}</span><b class="num">$${pm(Math.abs(p.amt))}</b></div>`).join('')}${o.received ? `<div><span>收現金／找零</span><b class="num">$${pm(o.received)}／$${pm(o.change)}</b></div>` : ''}
        ${posProfitOk(o) && o.type === '銷售' ? `<div><span>毛利</span><b class="num">$${pm(o.total - o.cost)}</b></div>` : ''}</div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-ghost" id="sdPrint">🖨 列印收據</button>${canRet ? '<button class="btn btn-dark" id="sdRet">↩︎ 退貨</button>' : ''}${canVoid ? '<button class="btn btn-ghost" id="sdVoid" style="color:#e5484d">作廢</button>' : ''}</div>
    </div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  $('#sdPrint', d).onclick = () => posPrint(o);
  if ($('#sdRet', d)) $('#sdRet', d).onclick = () => posReturnDrawer(o);
  if ($('#sdVoid', d)) $('#sdVoid', d).onclick = async () => {
    const reason = await askReason(`作廢${o.type}單 ${o.id}？\n整張會回沖：零件回庫存、二手機改回${o.type === '退貨' ? '已售出' : '在庫'}${o.items.some(it => it.kind === 'rep') ? `，維修單改回「${o.type === '退貨' ? '已付款' : o.items.some(it => it.pre) ? '還沒入 POS' : '未付款'}」` : ''}。`, '確定作廢');
    if (!reason) return;
    try { const r = await api('posVoid', { id: o.id, reason }); toast('已作廢'); posD = null; posRepairsStale(o.items); posAfterChange(r.sale); }
    catch (x) { if (x.auth) return start(); toast(x.message); }
  };
}
const posProfitOk = o => P('view_profit') && !SHOP && o.cost !== null;
async function posAfterChange(sale) {
  if (location.hash === '#pos/sales') { try { posSalesList = (await api('posSales', posSalesQ)).sales; } catch (e) {} posSalesPage(); const n = posSalesList.find(x => x.id === sale.id); if (n) posSaleDrawer(n); }
  else closeDrawer();
}
function posReturnDrawer(o) {
  const d = $('#drawer'), pick = o.items.map(() => 0);
  const firstPay = (o.pays.slice().sort((a, b) => b.amt - a.amt)[0] || {}).m || '現金'; // 預設退回原本付最多的方式
  let method = firstPay, reasonKeep = '', partsBack = true;
  const keep = () => { const r = $('#rtR', d); if (r) reasonKeep = r.value; };
  const repAll = i => { const r = o.items[i]; if (r.kind === 'rep') o.items.forEach((x, j) => { if (x.rid === r.rid) pick[j] = pick[i]; }); }; // 維修單整張一起退
  const est = () => o.items.reduce((t, it, i) => { const left = it.qty - (it.ret || 0); const q = pick[i]; if (!q) return t; return t + (q === left ? it.amount - (it.retAmt || 0) : Math.round(it.amount * q / it.qty)); }, 0);
  const draw = () => {
    const refund = est();
    d.innerHTML = `<div class="d-head"><b>退貨　<span class="num">${esc(o.id)}</span></b><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card"><h3>選擇要退的品項</h3>
      ${o.items.map((it, i) => { const left = it.qty - (it.ret || 0); return `<div class="pos-line"><div class="pos-ln-name"><b>${esc(it.name)}</b><small>${it.kind === 'rep' ? esc(posRepSub(it)) + '（整張一起退）・' : ''}買 ${it.qty}${it.ret ? `、已退 ${it.ret}` : ''}・金額 $${pm(it.amount)}</small></div>
        <div class="pos-ln-ctl">${left ? `<span class="pos-step"><button type="button" data-dec="${i}">−</button><input class="num" value="${pick[i]}" readonly><button type="button" data-inc="${i}">＋</button></span><small class="muted">最多 ${left}</small>` : '<span class="muted small">已全部退完</span>'}</div></div>`; }).join('')}
      <div class="pos-sum"><div class="pos-total"><span>退款</span><b class="num">NT$ ${pm(refund)}</b></div></div>
      <label class="field"><span>退款方式</span><select class="input" id="rtM">${posD && posD.settings ? posD.settings.pays.map(m => `<option ${m === method ? 'selected' : ''}>${esc(m)}</option>`).join('') : `<option>${esc(method)}</option>`}</select></label>
      <label class="field"><span>退貨原因（必填）</span><input class="input" id="rtR" placeholder="例：尺寸不合、商品瑕疵" value="${esc(reasonKeep)}"></label>
      ${o.items.some((it, i) => it.kind === 'rep' && pick[i]) ? `<label style="display:flex;gap:8px;align-items:flex-start;margin:0 0 14px;cursor:pointer"><input type="checkbox" id="rtPB" ${partsBack ? 'checked' : ''} style="margin-top:4px"><span>維修用的零件加回庫存<small class="muted" style="display:block">零件已損壞、或還裝在客人手機上，請取消勾選</small></span></label>` : ''}
      <button class="btn btn-dark btn-block" id="rtGo" ${refund || pick.some(Boolean) ? '' : 'disabled'}>確認退貨（零件回庫存、二手機改回在庫）</button><p class="err" id="rtE"></p></div></div>`;
    $('.d-close', d).onclick = () => posSaleDrawer(o);
    $$('[data-dec]', d).forEach(b => b.onclick = () => { const i = +b.dataset.dec; pick[i] = Math.max(0, pick[i] - 1); repAll(i); keep(); draw(); });
    $$('[data-inc]', d).forEach(b => b.onclick = () => { const i = +b.dataset.inc, it = o.items[i]; pick[i] = Math.min(it.qty - (it.ret || 0), pick[i] + 1); repAll(i); keep(); draw(); });
    $('#rtM', d).onchange = e => { method = e.target.value; };
    if ($('#rtPB', d)) $('#rtPB', d).onchange = e => { partsBack = e.target.checked; };
    $('#rtGo', d).onclick = async e => {
      const reason = $('#rtR', d).value.trim(); if (!reason) return ($('#rtE', d).textContent = '請填寫退貨原因');
      const btn = e.target; btn.disabled = true;
      try {
        const r = await api('posReturn', { id: o.id, lines: pick.map((q, i) => ({ i, qty: q })).filter(l => l.qty), refund: refund ? [{ m: method, amt: refund }] : [], reason, partsBack });
        posRepairsStale(r.sale.items);
        const pb = r.partsBack || [], hasRep = r.sale.items.some(it => it.kind === 'rep');
        toast('退貨完成' + (pb.length ? `，已加回${pb[0].wh}庫存：${pb.map(x => x.name + '×' + x.qty).join('、')}` : hasRep && partsBack ? '（這張維修單沒有扣過庫存的零件）' : '')); posD = null; pData = null; posReceiptDialog(r.sale); posAfterChange(r.orig);
      } catch (x) { if (x.auth) return start(); $('#rtE', d).textContent = x.message; btn.disabled = false; }
    };
  };
  draw();
  if (!posD || !posD.settings) api('posData', {}).then(r => { posD = r; posWh = r.wh; draw(); }).catch(() => {});
}

/* ---------- 補貨單 ---------- */
async function posRestockPage(refresh) {
  app.innerHTML = `${posTabs('pos/restock')}<div class="spinner"></div>`;
  try { posRestockData = (await api('posRestockList')).list; } catch (e) { if (e.auth) return start(); app.innerHTML = posTabs('pos/restock') + `<div class="card gate empty">${esc(e.message)}</div>`; return; }
  const all = posRestockData, filt = { '未到貨': x => x.status === '待處理' || x.status === '調撥在途', '待處理': x => x.status === '待處理', '調撥在途': x => x.status === '調撥在途', '已到貨': x => x.status === '已到貨', '全部': () => true };
  const L = all.filter(filt[posRestockFilter] || filt['全部']);
  app.innerHTML = `${posTabs('pos/restock')}
    <div class="toolbar" style="margin-top:18px">${Object.keys(filt).map(k => `<button class="chip-btn ${k === posRestockFilter ? 'on' : ''}" data-f="${k}">${k}${k === '未到貨' ? ` ${all.filter(filt[k]).length}` : ''}</button>`).join('')}
      <span style="flex:1"></span>${canPosView() || P('edit_parts') ? '<button class="btn btn-dark btn-sm" id="rqNew">＋ 新增補貨單</button>' : ''}</div>
    <p class="small muted" style="margin:6px 4px 10px">門市開補貨單 → 總部轉成調撥單（總倉撥到門市）→ 門市到「零件 › 進貨／調撥／盤點」驗收入帳。</p>
    ${L.length ? `<table class="table"><thead><tr><th>單號</th><th>門市</th><th>品項</th><th>狀態</th><th class="hide-m">申請</th><th class="hide-m">調撥單</th></tr></thead><tbody>
      ${L.map(x => `<tr data-rq="${esc(x.id)}"><td class="num"><b>${esc(x.id)}</b><div class="sub">${esc(x.date)}</div></td><td>${esc(x.wh)}</td><td class="small">${esc(x.items.map(it => it.name + '×' + it.qty).join('、')).slice(0, 90)}</td>
        <td>${pBadge(x.status, RQ_STATUS_COLOR[x.status])}</td><td class="hide-m small">${esc(x.by)}</td><td class="hide-m num small">${esc(x.transfer || '')}${x.recvAt ? `<div class="sub">${esc(x.recvAt)} 驗收</div>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="card empty">沒有補貨單</div>'}`;
  $$('[data-f]').forEach(b => b.onclick = () => { posRestockFilter = b.dataset.f; posRestockPage(); });
  $$('[data-rq]').forEach(tr => tr.onclick = () => posRestockDrawer(all.find(x => x.id === tr.dataset.rq)));
  if ($('#rqNew')) $('#rqNew').onclick = () => posRestockForm();
}
async function posPartsList() {
  if (canPosView()) { if (!posD) await posLoad(); return posD ? posD.parts : []; }
  const r = await partsForRepair(); return r ? r.parts.filter(p => !p.disabled) : [];
}
async function posRestockForm() {
  const d = $('#drawer'); d.classList.add('wide');
  d.innerHTML = '<div class="d-head"><b>新增補貨單</b><button class="d-close">✕</button></div><div class="d-body"><div class="spinner"></div></div>';
  d.classList.add('show'); $('#scrim').classList.add('show'); $('.d-close', d).onclick = closeDrawer;
  const parts = await posPartsList();
  const st = { wh: '永和門市', items: [], note: '' };
  const label = p => `${p.id}　${p.name}`;
  const draw = () => {
    d.innerHTML = `<div class="d-head"><b>新增補貨單</b><button class="d-close">✕</button></div><div class="d-body"><div class="card">
      <label class="field"><span>補貨門市</span><select class="input" id="rqWh">${['永和門市'].map(w => `<option ${w === st.wh ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
      <button class="btn btn-ghost btn-block" id="rqAuto">⚡ 依安全存量自動帶入</button>
      <div style="display:flex;gap:8px;margin-top:10px"><input class="input" id="rqAdd" list="rqlist" placeholder="輸入編號／品名或掃條碼" style="flex:1"><button class="btn btn-ghost btn-sm" id="rqAddB" type="button">加入</button></div>
      <datalist id="rqlist">${parts.map(p => `<option value="${esc(label(p))}">`).join('')}</datalist>
      <div style="margin-top:8px">${st.items.length ? st.items.map((it, j) => `<div class="pos-line"><div class="pos-ln-name"><b>${esc(it.name)}</b><small class="num">${esc(it.pid)}${it.info ? '・' + esc(it.info) : ''}</small></div>
        <div class="pos-ln-ctl"><label>數量<input class="input num" data-rqq="${j}" inputmode="numeric" value="${esc(it.qty)}"></label><button type="button" class="ph-del static" data-rqd="${j}">✕</button></div></div>`).join('') : '<p class="small muted">還沒有品項</p>'}</div>
      <label class="field"><span>備註</span><input class="input" id="rqNote" value="${esc(st.note)}"></label>
      <button class="btn btn-dark btn-block" id="rqSave">送出補貨單</button><p class="err" id="rqE"></p></div></div>`;
    $('.d-close', d).onclick = closeDrawer;
    const keep = () => { st.note = $('#rqNote', d).value; };
    $('#rqAuto', d).onclick = async e => {
      keep(); e.target.disabled = true;
      try { const r = await api('posRestockSuggest', { wh: st.wh }); if (!r.list.length) toast('都在安全存量以上，不用補'); r.list.forEach(x => { const ex = st.items.find(it => it.pid === x.pid); const info = `現有 ${x.have}／安全 ${x.safe}${x.transit ? '／在途 ' + x.transit : ''}${x.pending ? '／已申請 ' + x.pending : ''}・總倉 ${x.hq}`; if (ex) Object.assign(ex, { qty: x.qty, info }); else st.items.push({ pid: x.pid, name: x.name, qty: x.qty, info }); }); draw(); }
      catch (x) { if (x.auth) return start(); toast(x.message); e.target.disabled = false; }
    };
    const add = () => { const v = $('#rqAdd', d).value.trim(), code = v.split(/[\s　]/)[0].toUpperCase(); const p = parts.find(x => x.id === code || (x.barcode && x.barcode === v)); $('#rqAdd', d).value = '';
      if (!p) { if (v) toast('找不到這個零件'); return; } keep(); const ex = st.items.find(it => it.pid === p.id); if (ex) ex.qty = numv(ex.qty) + 1; else st.items.push({ pid: p.id, name: p.name, qty: 1 }); draw(); };
    $('#rqAdd', d).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $('#rqAdd', d).onchange = () => { const v = $('#rqAdd', d).value; if (parts.some(x => label(x) === v)) add(); };
    $('#rqAddB', d).onclick = add;
    $$('[data-rqq]', d).forEach(i => i.oninput = () => { st.items[+i.dataset.rqq].qty = i.value; });
    $$('[data-rqd]', d).forEach(b => b.onclick = () => { keep(); st.items.splice(+b.dataset.rqd, 1); draw(); });
    $('#rqSave', d).onclick = async e => {
      keep(); if (!st.items.length) return ($('#rqE', d).textContent = '請加入要補貨的零件');
      const btn = e.target; btn.disabled = true;
      try { const r = await api('posRestockSave', { wh: st.wh, note: st.note, items: st.items.map(it => ({ pid: it.pid, qty: numv(it.qty) })) }); toast('已送出補貨單 ' + r.item.id); closeDrawer(); posRestockFilter = '未到貨'; posRestockPage(); }
      catch (x) { if (x.auth) return start(); $('#rqE', d).textContent = x.message; btn.disabled = false; }
    };
  };
  draw();
}
function posRestockDrawer(x) {
  if (!x) return;
  const d = $('#drawer'); d.classList.add('wide');
  const canConv = x.status === '待處理' && P('edit_parts');
  d.innerHTML = `<div class="d-head"><b class="num">${esc(x.id)}</b>${pBadge(x.status, RQ_STATUS_COLOR[x.status])}<button class="d-close">✕</button></div><div class="d-body"><div class="card"><div class="pos-kv">
    <div><span>補貨門市</span><b>${esc(x.wh)}</b></div><div><span>申請</span><b>${esc(x.createdAt)} ${esc(x.by)}</b></div>${x.transfer ? `<div><span>調撥單</span><b class="num">${esc(x.transfer)}</b></div>` : ''}${x.doneAt ? `<div><span>處理</span><b>${esc(x.doneAt)} ${esc(x.doneBy)}</b></div>` : ''}${x.recvAt ? `<div><span>驗收</span><b>${esc(x.recvAt)}</b></div>` : ''}${x.note ? `<div><span>備註</span><b style="white-space:pre-line">${esc(x.note)}</b></div>` : ''}</div></div>
    <div class="card"><h3>品項</h3>${x.items.map(it => `<div class="pos-line"><div class="pos-ln-name"><b>${esc(it.name)}</b><small class="num">${esc(it.pid)}</small></div><div class="pos-ln-ctl">申請 ${it.qty}${canConv ? `<span style="color:${(it.hq || 0) < it.qty ? '#e5484d' : ''}">・總倉 ${it.hq || 0}</span><label>撥出<input class="input num" data-cq="${esc(it.pid)}" inputmode="numeric" value="${Math.max(0, Math.min(it.qty, it.hq || 0))}"></label>` : ''}</div></div>`).join('')}
    ${canConv ? '<p class="small muted" style="margin:8px 0 0">撥出數量預設為申請數量和總倉庫存較少的那個；填 0 的不撥。</p><button class="btn btn-dark btn-block" id="rqConv" style="margin-top:12px">轉成調撥單（總倉 → 門市，總倉立即扣）</button>' : ''}
    ${x.status === '待處理' ? '<button class="btn btn-ghost btn-block" id="rqCancel" style="margin-top:8px;color:#e5484d">取消補貨單</button>' : ''}<p class="err" id="rqE"></p></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show'); $('.d-close', d).onclick = closeDrawer;
  if ($('#rqConv', d)) $('#rqConv', d).onclick = async e => {
    const qty = {}; $$('[data-cq]', d).forEach(i => { qty[i.dataset.cq] = i.value; });
    const btn = e.target; btn.disabled = true;
    try { const r = await api('posRestockConvert', { id: x.id, qty }); toast('已建立調撥單 ' + r.doc.id); pData = null; closeDrawer(); posRestockPage(); }
    catch (er) { if (er.auth) return start(); $('#rqE', d).textContent = er.message; btn.disabled = false; }
  };
  if ($('#rqCancel', d)) $('#rqCancel', d).onclick = async () => {
    const reason = await askReason(`取消補貨單 ${x.id}？`, '確定取消'); if (!reason) return;
    try { await api('posRestockCancel', { id: x.id, reason }); toast('已取消'); closeDrawer(); posRestockPage(); } catch (er) { if (er.auth) return start(); toast(er.message); }
  };
}

/* ---------- 會員 ---------- */
async function posMembersPage() {
  app.innerHTML = `${posTabs('pos/members')}<div class="spinner"></div>`;
  let list;
  try { list = (await api('posMembers')).members; } catch (e) { if (e.auth) return start(); app.innerHTML = posTabs('pos/members') + `<div class="card gate empty">${esc(e.message)}</div>`; return; }
  const draw = () => {
    const L = list.filter(m => !posMemQ || qHit([m.phone, m.name, m.note].join(' '), posMemQ));
    $('#memOut').innerHTML = L.length ? `<table class="table"><thead><tr><th>電話</th><th>姓名</th><th class="num">消費次數</th><th class="num">消費金額</th><th class="hide-m">最近消費</th><th class="hide-m">備註</th></tr></thead><tbody>
      ${L.map(m => `<tr data-m="${esc(m.phone)}"><td class="num">${esc(m.phone)}</td><td>${esc(m.name || '')}</td><td class="num">${m.n}</td><td class="num">$${pm(m.amt)}</td><td class="hide-m small">${esc(m.last || '')}</td><td class="hide-m small">${esc(m.note || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="card empty">沒有會員</div>';
    $$('[data-m]').forEach(tr => tr.onclick = () => posMemberDrawer(list.find(m => m.phone === tr.dataset.m)));
  };
  app.innerHTML = `${posTabs('pos/members')}<div class="toolbar" style="margin-top:18px"><input class="input" id="memQ" placeholder="搜尋電話／姓名" value="${esc(posMemQ)}"><span class="small muted">${list.length} 位會員・結帳時填電話會自動建檔</span></div><div id="memOut"></div>`;
  $('#memQ').oninput = e => { posMemQ = e.target.value; draw(); };
  draw();
}
async function posMemberDrawer(m) {
  const d = $('#drawer'); d.classList.add('wide');
  d.innerHTML = `<div class="d-head"><b class="num">${esc(m.phone)}</b><button class="d-close">✕</button></div><div class="d-body"><div class="card">
    <div class="grid2"><label class="field"><span>姓名</span><input class="input" id="mN" value="${esc(m.name || '')}"></label><label class="field"><span>備註</span><input class="input" id="mT" value="${esc(m.note || '')}"></label></div>
    <button class="btn btn-dark btn-sm" id="mSave">儲存</button><span class="err" id="mE"></span></div><div class="card"><h3>會員訂單</h3><div id="mOrd"><div class="spinner"></div></div></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show'); $('.d-close', d).onclick = closeDrawer;
  $('#mSave', d).onclick = async () => { try { await api('posMemberSave', { phone: m.phone, name: $('#mN', d).value, note: $('#mT', d).value }); toast('已儲存'); closeDrawer(); posMembersPage(); } catch (x) { if (x.auth) return start(); $('#mE', d).textContent = x.message; } };
  try {
    const L = (await api('posSales', { phone: m.phone })).sales;
    $('#mOrd', d).innerHTML = L.length ? `<table class="table"><tbody>${L.map(o => `<tr data-s="${esc(o.id)}" style="${o.status === '已作廢' ? 'opacity:.5' : ''}"><td class="num">${esc(o.id)}<div class="sub">${esc(o.at)}</div></td><td class="small">${esc(o.items.map(it => it.name).join('、')).slice(0, 60)}</td><td class="num">$${pm(o.total)}</td><td>${pBadge(o.status, POS_STATUS_COLOR[o.status])}</td></tr>`).join('')}</tbody></table>` : '<p class="small muted">還沒有消費紀錄</p>';
    $$('[data-s]', d).forEach(tr => tr.onclick = () => posSaleDrawer(L.find(o => o.id === tr.dataset.s)));
  } catch (x) { $('#mOrd', d).textContent = x.message; }
}

/* ---------- 銷售分析 ---------- */
function posRange(preset) {
  const d = new Date(), f = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  if (preset === 'today') return [f(d), f(d)];
  if (preset === 'week') { const a = new Date(d); a.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [f(a), f(d)]; }
  if (preset === 'month') return [f(new Date(d.getFullYear(), d.getMonth(), 1)), f(d)];
  if (preset === 'last') return [f(new Date(d.getFullYear(), d.getMonth() - 1, 1)), f(new Date(d.getFullYear(), d.getMonth(), 0))];
  if (preset === 'd30') { const a = new Date(d); a.setDate(d.getDate() - 29); return [f(a), f(d)]; }
  return [posRepQ.from, posRepQ.to];
}
async function posReportPage(refresh) {
  const q = posRepQ;
  if (q.preset !== 'custom') [q.from, q.to] = posRange(q.preset);
  app.innerHTML = `${posTabs('pos/report')}
    <div class="toolbar" style="margin-top:18px">${[['today', '今天'], ['week', '本週'], ['month', '本月'], ['last', '上個月'], ['d30', '近 30 天'], ['custom', '自訂']].map(([k, l]) => `<button class="chip-btn ${q.preset === k ? 'on' : ''}" data-pr="${k}">${l}</button>`).join('')}
      <input class="input" type="date" id="rpF" value="${esc(q.from)}" style="max-width:160px"><input class="input" type="date" id="rpT" value="${esc(q.to)}" style="max-width:160px">
      <select class="input" id="rpW" style="max-width:140px;border-radius:999px"><option value="">全部門市</option>${['總倉', '永和門市'].map(w => `<option ${w === q.wh ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
    <div id="rpOut"><div class="spinner"></div></div>`;
  $$('[data-pr]').forEach(b => b.onclick = () => { q.preset = b.dataset.pr; posReportPage(true); });
  const custom = () => { q.preset = 'custom'; q.from = $('#rpF').value; q.to = $('#rpT').value; posReportPage(true); };
  $('#rpF').onchange = custom; $('#rpT').onchange = custom;
  $('#rpW').onchange = e => { q.wh = e.target.value; posReportPage(true); };
  if (!posRepData || refresh || posRepData.key !== q.from + q.to + q.wh) {
    try { const r = await api('posSales', { from: q.from, to: q.to, wh: q.wh, withParts: true }); posRepData = { key: q.from + q.to + q.wh, ...r }; }
    catch (e) { if (e.auth) return start(); $('#rpOut').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
  }
  posReportDraw();
}
function posReportDraw() {
  const R = posRepData, live = R.sales.filter(o => o.status !== '已作廢'), sales = live.filter(o => o.type === '銷售'), rets = live.filter(o => o.type === '退貨');
  const prof = P('view_profit') && live.every(o => o.cost !== null);
  const sum = (L, f) => L.reduce((t, x) => t + f(x), 0);
  const gross = sum(sales, o => o.total), retAmt = -sum(rets, o => o.total), net = gross - retAmt, cost = sum(live, o => o.cost || 0), gp = net - cost;
  const lines = [].concat(...live.map(o => o.items.map(it => ({ o, it, sign: o.type === '退貨' ? -1 : 1 }))));
  const group = (keyF, labelF) => { const m = {}; lines.forEach(({ o, it, sign }) => { const k = keyF(o, it); if (k == null) return; const x = m[k] = m[k] || { k, label: labelF ? labelF(o, it) : k, qty: 0, amt: 0, cost: 0, n: new Set() }; x.qty += sign * it.qty; x.amt += it.amount; x.cost += sign * (it.cost || 0) * it.qty; x.n.add(o.id); }); return Object.values(m).map(x => ({ ...x, n: x.n.size })).sort((a, b) => b.amt - a.amt); };
  const byItem = group((o, it) => it.kind === 'dev' ? 'dev:' + it.sku : it.kind === 'part' ? it.pid : it.kind === 'rep' ? 'rep:' + it.name : 'misc:' + it.name, (o, it) => (it.kind === 'dev' ? '📱 ' : '') + it.name);
  const partCat = {}; (R.parts || []).forEach(p => { partCat[p.id] = p.category || '未分類'; });
  const byCat = group((o, it) => it.kind === 'dev' ? '二手機' : it.kind === 'rep' ? '維修' : it.kind === 'misc' ? '手動品項' : (partCat[it.pid] || '零件'));
  const byWh = group(o => o.wh), byCashier = group(o => o.cashier), byDay = group(o => o.date).sort((a, b) => a.k < b.k ? -1 : 1);
  const bands = [[0, 499, '$0–499'], [500, 999, '$500–999'], [1000, 2999, '$1,000–2,999'], [3000, 9999, '$3,000–9,999'], [10000, 1e12, '$10,000 以上']];
  const byBand = group((o, it) => { const u = it.qty ? it.amount / it.qty / (o.type === '退貨' ? -1 : 1) : 0; const b = bands.find(x => u >= x[0] && u <= x[1]); return b ? b[2] : null; }).sort((a, b) => bands.findIndex(x => x[2] === a.k) - bands.findIndex(x => x[2] === b.k));
  const pays = {}; live.forEach(o => o.pays.forEach(p => { pays[p.m] = pays[p.m] || { amt: 0, n: 0 }; pays[p.m].amt += p.amt; pays[p.m].n++; }));
  const soldIds = new Set(lines.filter(x => x.it.kind === 'part').map(x => x.it.pid));
  const slow = (R.parts || []).map(p => ({ p, st: Object.values(p.stock || {}).reduce((t, v) => t + v, 0) })).filter(x => x.st > 0 && !soldIds.has(x.p.id)).sort((a, b) => b.st * (b.p.cost || 0) - a.st * (a.p.cost || 0));
  const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 + '%' : '—';
  const maxDay = Math.max(1, ...byDay.map(x => x.amt));
  const tbl = (title, rows, first = '項目', csvName) => `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">${title}</h3>${csvName ? `<button class="btn btn-ghost btn-sm" data-csv="${csvName}">⬇ CSV</button>` : ''}</div>
    ${rows.length ? `<table class="table" style="margin-top:8px"><thead><tr><th>${first}</th><th class="num">數量</th><th class="num">筆數</th><th class="num">金額</th><th class="num">占比</th>${prof ? '<th class="num">毛利</th><th class="num">毛利率</th>' : ''}</tr></thead><tbody>
      ${rows.map(x => `<tr><td>${esc(x.label)}</td><td class="num">${x.qty}</td><td class="num">${x.n}</td><td class="num">$${pm(x.amt)}</td><td class="num">${pct(x.amt, net)}</td>${prof ? `<td class="num">$${pm(x.amt - x.cost)}</td><td class="num">${pct(x.amt - x.cost, x.amt)}</td>` : ''}</tr>`).join('')}</tbody></table>` : '<p class="small muted">沒有資料</p>'}</div>`;
  $('#rpOut').innerHTML = `<div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
    <div class="stat" style="--c:#1d1d1f"><div class="n">$${pm(net)}</div><div class="l">淨銷售額</div></div>
    <div class="stat" style="--c:#0A84FF"><div class="n">${sales.length}</div><div class="l">銷售筆數</div></div>
    <div class="stat" style="--c:#34C759"><div class="n">$${pm(sales.length ? Math.round(gross / sales.length) : 0)}</div><div class="l">客單價</div></div>
    <div class="stat" style="--c:#FF9500"><div class="n">$${pm(retAmt)}</div><div class="l">退貨 ${rets.length} 筆</div></div>
    ${prof ? `<div class="stat" style="--c:#5E5CE6"><div class="n">$${pm(gp)}</div><div class="l">毛利（${pct(gp, net)}）</div></div>` : ''}</div>
    ${R.truncated ? '<p class="err">資料太多，只算最近 5000 筆，請縮小期間</p>' : ''}
    <div class="card"><h3>每日銷售</h3>${byDay.length ? byDay.map(x => `<div class="pos-bar"><span class="num">${esc(x.k.slice(5))}</span><i style="width:${Math.max(2, x.amt / maxDay * 100)}%"></i><b class="num">$${pm(x.amt)}</b><small>${x.n} 筆${prof ? '・毛利 $' + pm(x.amt - x.cost) : ''}</small></div>`).join('') : '<p class="small muted">沒有資料</p>'}</div>
    ${tbl('商品銷售排行', byItem.slice(0, 50), '商品', 'rank')}
    <div class="pos-2col">${tbl('類別', byCat, '類別')}${tbl('價格帶（單價）', byBand, '價格帶')}</div>
    <div class="pos-2col">${tbl('門市', byWh, '門市')}${tbl('收銀員', byCashier, '收銀員')}</div>
    <div class="card"><h3>付款方式</h3><table class="table"><thead><tr><th>付款方式</th><th class="num">筆數</th><th class="num">金額</th><th class="num">占比</th></tr></thead><tbody>
      ${Object.keys(pays).sort((a, b) => pays[b].amt - pays[a].amt).map(m => `<tr><td>${esc(m)}</td><td class="num">${pays[m].n}</td><td class="num">$${pm(pays[m].amt)}</td><td class="num">${pct(pays[m].amt, net)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">沒有資料</td></tr>'}</tbody></table></div>
    <div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">滯銷零件（期間內沒賣出、還有庫存）</h3><button class="btn btn-ghost btn-sm" data-csv="slow">⬇ CSV</button></div>
      ${slow.length ? `<table class="table" style="margin-top:8px"><thead><tr><th>零件</th><th>類別</th><th class="num">庫存</th><th class="num">售價</th>${prof ? '<th class="num">庫存成本</th>' : ''}</tr></thead><tbody>${slow.slice(0, 100).map(x => `<tr><td><b class="num">${esc(x.p.id)}</b><div class="sub">${esc(x.p.name)}</div></td><td>${esc(x.p.category || '')}</td><td class="num">${x.st}</td><td class="num">$${pm(x.p.price)}</td>${prof ? `<td class="num">$${pm(x.st * (x.p.cost || 0))}</td>` : ''}</tr>`).join('')}</tbody></table>${slow.length > 100 ? '<p class="small muted">只列前 100 項，完整請匯出 CSV</p>' : ''}` : '<p class="small muted">沒有滯銷零件</p>'}</div>`;
  $$('[data-csv]').forEach(b => b.onclick = () => {
    const tag = `${posRepQ.from}_${posRepQ.to}`;
    if (b.dataset.csv === 'rank') csvDownload(`POS商品排行_${tag}.csv`, ['商品', '數量', '筆數', '金額', ...(prof ? ['毛利'] : [])], byItem.map(x => [x.label.replace('📱 ', ''), x.qty, x.n, x.amt, ...(prof ? [x.amt - x.cost] : [])]));
    else csvDownload(`POS滯銷零件_${tag}.csv`, ['編號', '品名', '類別', '庫存', '售價', ...(prof ? ['庫存成本'] : [])], slow.map(x => [x.p.id, x.p.name, x.p.category, x.st, x.p.price, ...(prof ? [x.st * (x.p.cost || 0)] : [])]));
  });
}

/* ---------- 收銀設定 ---------- */
function posSettingsPage() {
  const s0 = posD.settings, st = { pays: s0.pays.slice(), costs: s0.costs.slice(), quick: s0.quick.map(q => ({ ...q })), header: s0.header, footer: s0.footer, phone: s0.phone };
  const label = p => `${p.id}　${p.name}`;
  const draw = () => {
    app.innerHTML = `${posTabs('pos/settings')}
    <div class="card" style="margin-top:18px"><h3>付款方式</h3><div class="pos-paychips">${st.pays.map((m, i) => `<span class="pos-chip">${esc(m)}${m === '現金' ? '' : `<button type="button" data-pr="${i}">✕</button>`}</span>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:8px"><input class="input" id="psPay" placeholder="新增付款方式，例：Apple Pay" style="max-width:260px"><button class="btn btn-ghost btn-sm" id="psPayAdd">新增</button></div></div>
    <div class="card"><h3>當日雜支項目</h3><div class="pos-paychips">${st.costs.map((m, i) => `<span class="pos-chip">${esc(m)}${m === '其他' ? '' : `<button type="button" data-cr="${i}">✕</button>`}</span>`).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:8px"><input class="input" id="psCost" maxlength="16" placeholder="新增雜支項目，例：飲用水" style="max-width:260px"><button class="btn btn-ghost btn-sm" id="psCostAdd">新增</button></div></div>
    <div class="card"><h3>快捷按鈕（收銀畫面的常賣品項）</h3>
      ${st.quick.length ? st.quick.map((q, i) => { const p = q.kind === 'part' && posD.parts.find(x => x.id === q.pid); return `<div class="pos-line"><div class="pos-ln-name"><b>${esc(q.kind === 'part' ? (p ? p.name : q.pid + '（找不到）') : q.name)}</b><small>${q.kind === 'part' ? esc(q.pid) + (p ? '・$' + pm(p.price) : '') : '手動品項・$' + pm(q.price)}</small></div>
        <div class="pos-ln-ctl"><label>按鈕文字<input class="input" data-ql="${i}" value="${esc(q.label || '')}" placeholder="預設用品名" style="width:130px"></label><button type="button" class="btn btn-ghost btn-sm" data-qu="${i}" ${i ? '' : 'disabled'}>↑</button><button type="button" class="ph-del static" data-qd="${i}">✕</button></div></div>`; }).join('') : '<p class="small muted">還沒有快捷按鈕</p>'}
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><input class="input" id="psQP" list="psql" placeholder="加零件：輸入編號／品名" style="flex:2;min-width:200px"><datalist id="psql">${posD.parts.map(p => `<option value="${esc(label(p))}">`).join('')}</datalist><button class="btn btn-ghost btn-sm" id="psQPAdd">加入零件</button></div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><input class="input" id="psQN" placeholder="或手動品項名稱，例：貼膜工資" style="flex:2;min-width:180px"><input class="input num" id="psQPr" inputmode="numeric" placeholder="價格" style="width:110px"><button class="btn btn-ghost btn-sm" id="psQNAdd">加入手動品項</button></div></div>
    <div class="card"><h3>收據</h3><label class="field"><span>抬頭</span><input class="input" id="psH" value="${esc(st.header)}"></label><label class="field"><span>電話／地址（選填）</span><input class="input" id="psPh" value="${esc(st.phone)}"></label>
      <label class="field"><span>收據底部文字</span><textarea class="input" id="psF" rows="2">${esc(st.footer)}</textarea></label></div>
    <div class="card"><h3>收據列印（只影響這台裝置）</h3>
      <label style="display:flex;gap:8px;align-items:center;margin-bottom:12px;cursor:pointer"><input type="checkbox" id="psAuto" ${posPrn().auto ? 'checked' : ''}>結帳後自動列印收據</label>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span>紙張寬度</span><select class="input" id="psW" style="width:auto"><option value="80" ${posPrn().w === 80 ? 'selected' : ''}>80mm</option><option value="58" ${posPrn().w === 58 ? 'selected' : ''}>58mm</option></select><button type="button" class="btn btn-ghost btn-sm" id="psTest">🖨 測試列印</button></div></div>
    <button class="btn btn-dark btn-block" id="psSave">儲存設定</button><p class="err" id="psE"></p>`;
    const keep = () => { st.header = $('#psH').value; st.phone = $('#psPh').value; st.footer = $('#psF').value; $$('[data-ql]').forEach(i => { st.quick[+i.dataset.ql].label = i.value; }); };
    $('#psAuto').onchange = e => { posPrnSet({ auto: e.target.checked }); toast(e.target.checked ? '這台裝置結帳後會自動列印' : '已關閉自動列印'); };
    $('#psW').onchange = e => { posPrnSet({ w: +e.target.value }); toast('已改成 ' + e.target.value + 'mm'); };
    $('#psTest').onclick = () => { keep(); posPrint({ id: '測試列印', type: '銷售', at: new Date().toLocaleString('zh-TW', { hour12: false }), wh: posWh, cashier: '測試', items: [{ name: '測試品項（不是真的銷售）', qty: 1, price: 100, amount: 100 }], subtotal: 100, total: 100, pays: [{ m: '現金', amt: 100 }], received: 100, change: 0 }, st); };
    $$('[data-pr]').forEach(b => b.onclick = () => { keep(); st.pays.splice(+b.dataset.pr, 1); draw(); });
    $$('[data-cr]').forEach(b => b.onclick = () => { keep(); st.costs.splice(+b.dataset.cr, 1); draw(); });
    $('#psCostAdd').onclick = () => { keep(); const v = $('#psCost').value.trim(); if (v && !st.costs.includes(v)) st.costs.splice(Math.max(0, st.costs.indexOf('其他')), 0, v); draw(); };
    $('#psPayAdd').onclick = () => { keep(); const v = $('#psPay').value.trim(); if (v && !st.pays.includes(v)) st.pays.push(v); draw(); };
    $$('[data-qd]').forEach(b => b.onclick = () => { keep(); st.quick.splice(+b.dataset.qd, 1); draw(); });
    $$('[data-qu]').forEach(b => b.onclick = () => { keep(); const i = +b.dataset.qu; [st.quick[i - 1], st.quick[i]] = [st.quick[i], st.quick[i - 1]]; draw(); });
    $('#psQPAdd').onclick = () => { keep(); const v = $('#psQP').value.trim(), code = v.split(/[\s　]/)[0].toUpperCase(), p = posD.parts.find(x => x.id === code || x.barcode === v); if (!p) return toast('找不到這個零件'); st.quick.push({ kind: 'part', pid: p.id, label: '' }); draw(); };
    $('#psQNAdd').onclick = () => { keep(); const n = $('#psQN').value.trim(); if (!n) return toast('請填寫品名'); st.quick.push({ kind: 'misc', name: n, price: numv($('#psQPr').value), label: '' }); draw(); };
    $('#psSave').onclick = async e => {
      keep(); const btn = e.target; btn.disabled = true;
      try { const r = await api('posSettingsSave', { settings: st }); posD.settings = r.settings; toast('已儲存'); posSettingsPage(); }
      catch (x) { if (x.auth) return start(); $('#psE').textContent = x.message; btn.disabled = false; }
    };
  };
  draw();
}

/* ---------- 預覽（?mock=1）用的假後端 ---------- */
const mockPos = (() => { let s = null; try { s = JSON.parse(localStorage.getItem('mockPos') || 'null'); } catch (e) {} return s || { sales: [], shifts: [], members: [], restock: [], settings: null, seq: 0 }; })();
function mockPosApi(action, d, need) {
  const M = mockPos, P2 = (s, p) => s.perms.includes(p), now = () => { const x = new Date(); return localDay() + ' ' + String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
  const COSTS = ['茶水餐飲', '文具用品', '清潔用品', '運費郵資', '停車交通', '包材耗材', '其他'], set = () => M.settings ? { costs: COSTS, ...M.settings } : { costs: COSTS, pays: ['現金', '刷卡', '轉帳', 'LINE Pay', '街口支付'], quick: [], header: '佛斯特先生 FirstFix 永和店', footer: '感謝您的光臨！商品如有問題，請保留收據於 7 日內辦理退換貨。', phone: '' };
  const id = pre => pre + localDay().slice(2).replace(/-/g, '') + String(++M.seq).padStart(3, '0');
  const canSee = s => P2(s, 'use_pos') || P2(s, 'manage_pos');
  const stock = () => { const st = {}; mockParts.moves.forEach(m => { const p = st[m.pid] = st[m.pid] || {}; p[m.wh] = (p[m.wh] || 0) + m.qty; }); return st; };
  const move = (s, list) => list.forEach(m => mockParts.moves.push({ at: now(), date: localDay(), by: s.name, ...m }));
  const openSh = wh => M.shifts.find(x => x.wh === wh && x.status === '營業中');
  const sumOf = sh => { const by = {}; let n = 0, net = 0; M.sales.filter(o => o.shift === sh.id && o.status !== '已作廢').forEach(o => { if (o.type === '銷售') n++; net += o.total; o.pays.forEach(p => { by[p.m] = (by[p.m] || 0) + p.amt; }); }); const ex = { ...by }; const cost = (sh.costs || []).reduce((t, x) => t + x.amt, 0); ex['現金'] = (ex['現金'] || 0) + sh.float - cost; let buy = sh.buy || null;
    if (sh.status === '營業中' && sh.wh === '永和門市' && mockCash.length) { const st = mockCash.reduce((m, x) => x.at < m ? x.at : m, mockCash[0].at), en = mockCash.map(x => ({ at: x.at, t: x.type, a: x.amount })).concat(mockIntakes.filter(o => !o.deletedAt && o.payment === '現金' && o.createdAt >= st.slice(0, 16)).map(o => ({ at: o.createdAt, t: '收購', a: Number(o.total) || 0 })));
      const last = M.shifts.filter(x => x.wh === sh.wh && x.id !== sh.id && x.closeAt && x.closeAt <= sh.openAt).reduce((m, x) => x.closeAt > m ? x.closeAt : m, '').slice(0, 16), now2 = en.filter(x => last ? x.at.slice(0, 16) > last : x.at.slice(0, 16) >= sh.openAt.slice(0, 16)), sm = t => now2.filter(x => x.t === t).reduce((a, x) => a + x.a, 0), end = en.reduce((a, x) => a + (x.t === '補入' ? x.a : -x.a), 0), put = sm('補入'), out = sm('取出'), paid = sm('收購'); buy = { start: end - put + out + paid, put, out, paid, n: now2.filter(x => x.t === '收購').length, end }; ex[BUY_CASH] = end; }
    return { count: n, net, cost, buy, pays: by, expected: sh.status === '營業中' ? ex : sh.expected }; };
  const shOut = sh => ({ ...sh, sum: sumOf(sh) });
  const cst = s => P2(s, 'view_cost') || P2(s, 'view_profit');
  const out = (o, s) => { const c = JSON.parse(JSON.stringify(o)); if (!cst(s)) { c.cost = null; c.items.forEach(it => { it.cost = null; }); } return c; };
  const devBack = (s, items) => items.filter(it => it.kind === 'dev').forEach(it => { const r = mockStock.find(x => x.sku === it.sku); if (r) Object.assign(r, { status: '在庫', saleDate: '', channel: '', salePrice: '', saleBy: '', posRef: '' }); });
  const fail = m => { throw new Error(m); };
  const repLines = o => { const q = o.items.reduce((t, x) => t + numv(x.amount), 0), f = o.inspect ? numv(o.inspectFee) : 0; if (o.status === '已取件' && rpPaid(o) === '已付款') { const g = numv(o.fee); if (!g) return []; if (g !== q) return [{ name: q ? '維修費用：' + o.items.map(x => x.name).join('、') : g === f ? '檢測費' : '維修費用', price: g }]; } return o.status === '無法維修' || !q ? (f ? [{ name: '檢測費', price: f }] : []) : o.status === '已取件' && o.fee && o.fee !== q ? [{ name: '維修費用：' + o.items.map(x => x.name).join('、'), price: o.fee }] : o.items.map(x => ({ name: x.name, price: numv(x.amount) })); };
  const repMark = (s, items, sale, back, partsBack, added) => [...new Set(items.filter(it => it.kind === 'rep').map(it => it.rid))].forEach(rid => { const o = mockRepairs.find(x => x.id === rid); if (!o || (back && o.posRef !== sale.id)) return; const amt = items.filter(it => it.rid === rid).reduce((t, it) => t + Math.abs(it.amount), 0);
    if (back === 'void' && items.some(it => it.rid === rid && it.pre)) o.posRef = ''; else if (back) { Object.assign(o, { paid: '未付款', posRef: '' }); if (o.status !== '已取件') Object.assign(o, { fee: null, payment: '' }); } else Object.assign(o, { paid: '已付款', posRef: sale.id, fee: amt, payment: sale.pays.map(p => p.m).join('＋') }); o.history.unshift(`${now()}｜${back ? 'POS 已退款／作廢，改回未付款' : 'POS 收款 NT$ ' + pm(amt)}（${sale.id}）｜${s.name}`);
    if (back && partsBack) { const n = mockParts.moves.length; mockPartsRepair(s, { ...o, parts: [] }); mockParts.moves.slice(n).forEach(m => { m.note = 'POS 退貨，加回'; added.push({ name: m.name, qty: m.qty, wh: m.wh }); }); } else if (!back) mockPartsRepair(s, o); });
  try {
    switch (action) {
      case 'posData': { const s = need(); if (!canSee(s)) fail('您沒有這項權限'); const wh = d.wh || '永和門市', st = stock(), sh = openSh(wh);
        return { ok: true, wh, whs: ['總倉', '永和門市'], settings: set(), canManage: P2(s, 'manage_pos'), canCost: cst(s), canRestock: P2(s, 'edit_parts'),
          parts: mockParts.parts.filter(p => !p.disabled).map(p => ({ id: p.id, name: p.name, unit: p.unit, category: p.category, price: p.price, barcode: p.barcode, cost: cst(s) ? p.cost : null, qty: (st[p.id] || {})[wh] || 0 })),
          devs: mockStock.filter(r => r.status === '在庫').map(r => ({ sku: r.sku, category: r.category, model: r.model, capacity: r.capacity, color: r.color, serial: r.serial, wh: r.warehouse || '', cash: Number(r.suggestCash) || 0, card: Number(r.suggestCard) || 0, cost: cst(s) ? (Number(r.cost) || 0) + (Number(r.prepCost) || 0) : null })),
          members: M.members.map(m => ({ phone: m.phone, name: m.name })), shift: sh ? shOut(sh) : null, today: [] }; }
      case 'posShiftOpen': { const s = need('use_pos'); if (openSh(d.wh)) fail(d.wh + ' 已經有營業中的班，請先日結'); const sh = { id: id('SH'), wh: d.wh, date: localDay(), openAt: now(), openBy: s.name, float: numv(d.float), closeAt: '', closeBy: '', status: '營業中', counted: null, diff: null, note: d.note || '' }; M.shifts.push(sh); return { ok: true, shift: shOut(sh) }; }
      case 'posShiftClose': { const s = need('use_pos'), sh = M.shifts.find(x => x.id === d.id); if (sh.status !== '營業中') fail('這個班已經日結了'); const sm = sumOf(sh), counted = {}, diff = {};
        Object.keys({ ...sm.expected, ...d.counted }).forEach(m => { if (d.counted[m] == null || d.counted[m] === '') fail('請填寫「' + m + '」清點金額'); counted[m] = numv(d.counted[m]); diff[m] = counted[m] - (sm.expected[m] || 0); });
        Object.assign(sh, { status: '已日結', closeAt: now(), closeBy: s.name, expected: sm.expected, buy: sm.buy, counted, diff, note: [sh.note, d.note].filter(Boolean).join('\n') }); return { ok: true, shift: shOut(sh) }; }
      case 'posRepairs': need(); return { ok: true, list: mockRepairs.filter(o => !o.deletedAt && o.status !== '已取消' && (rpPaid(o) === '未付款' || rpToEnter(o))).map(o => { const lines = repLines(o); return { pre: rpPaid(o) === '已付款', payment: o.payment || '', pickupAt: o.pickupAt || '', id: o.id, status: o.status, customer: o.customer, phone: o.phone, dev: rpDev(o), serial: o.serial, lines, total: lines.reduce((t, x) => t + x.price, 0), rep: { id: o.id, status: o.status, model: o.model, color: o.color, items: o.items.map(x => ({ name: x.name })), parts: (o.parts || []).map(p => ({ pid: p.pid, name: p.name, qty: p.qty })), partsNone: o.partsNone || '' } }; }).filter(x => x.total > 0).reverse() };
      case 'posCost': { const s = need('use_pos'), sh = M.shifts.find(x => x.id === d.id); if (sh.status !== '營業中') fail('這個班已經日結了，不能再改雜支'); sh.costs = sh.costs || []; if (d.act === 'del') sh.costs = sh.costs.filter(x => x.key !== d.key); else sh.costs.push({ key: d.key, at: now(), by: s.name, cat: d.cat, amt: numv(d.amt), note: d.note }); return { ok: true, shift: shOut(sh) }; }
      case 'posShifts': need(); return { ok: true, shifts: M.shifts.filter(x => !d.wh || x.wh === d.wh).slice().reverse().map(shOut) };
      case 'posSale': {
        const s = need('use_pos'), sh = openSh(d.wh) || fail(d.wh + ' 還沒開班，請先開班再結帳'); const conf = set();
        const items = d.items.map(r => { if (r.kind === 'dev') { const it = mockStock.find(x => x.sku === r.sku); if (!it || it.status !== '在庫') fail('這台不能結帳'); return { kind: 'dev', sku: r.sku, name: [it.model, it.capacity, it.color].filter(Boolean).join(' '), serial: it.serial, qty: 1, price: r.price, disc: Math.min(r.disc || 0, r.price), cost: (Number(it.cost) || 0) + (Number(it.prepCost) || 0) }; }
          if (r.kind === 'part') { const p = mockParts.parts.find(x => x.id === r.pid); return { kind: 'part', pid: p.id, name: p.name, unit: p.unit, qty: r.qty, price: r.price, disc: r.disc || 0, cost: p.cost || 0 }; }
          if (r.kind === 'rep') { const o = mockRepairs.find(x => x.id === r.rid); if (rpPaid(o) === '已付款' && (o.posRef || !r.pre)) fail(`維修單 ${r.rid} 已經付款了，請從購物車移除`); const l = repLines(o)[r.ri]; if (!l || l.price !== r.price || l.name !== r.name) fail(`維修單 ${r.rid} 的內容已更改，請從購物車移除後重新帶入`); return { kind: 'rep', rid: r.rid, ri: r.ri, pre: r.pre, dev: rpDev(o), name: l.name, qty: 1, price: l.price, disc: r.disc || 0, cost: 0 }; }
          return { kind: 'misc', name: r.name, qty: r.qty, price: r.price, disc: r.disc || 0, cost: 0 }; });
        const gross = items.reduce((t, it) => t + it.qty * it.price - it.disc, 0), disc = Math.min(d.discount || 0, gross); let left = disc;
        items.forEach((it, i) => { const net = it.qty * it.price - it.disc; const cut = i === items.length - 1 ? left : (gross ? Math.min(left, Math.round(disc * net / gross)) : 0); left -= cut; it.amount = net - cut; });
        const total = gross - disc, paid = d.pays.reduce((t, p) => t + p.amt, 0); if (paid !== total) fail(`付款合計 NT$ ${pm(paid)}，和應收 NT$ ${pm(total)} 不一樣`);
        d.pays.forEach(p => { if (!conf.pays.includes(p.m)) fail('付款方式「' + p.m + '」不在清單裡'); });
        if (d.taxId && !/^\d{8}$/.test(d.taxId)) fail('統一編號要是 8 位數字');
        const cash = d.pays.filter(p => p.m === '現金').reduce((t, p) => t + p.amt, 0), rec = cash ? Math.max(d.received || cash, cash) : 0, phone = String(d.phone || '').replace(/\D/g, '');
        let member = ''; if (phone) { const m = M.members.find(x => x.phone === phone); if (m) { member = m.name; m.lastAt = now(); } else { M.members.push({ phone, name: d.member || '', note: '', createdAt: now(), lastAt: now() }); member = d.member || ''; } }
        const o = { id: id('SA'), type: '銷售', date: localDay(), at: now(), wh: d.wh, status: '已完成', cashier: s.name, shift: sh.id, phone, member, subtotal: gross, discount: disc, total, received: rec, change: rec - cash, taxId: d.taxId || '', carrier: String(d.carrier || '').toUpperCase(), note: d.note || '', ref: '', voidAt: '', voidBy: '', voidReason: '', items, pays: d.pays, cost: items.reduce((t, it) => t + it.qty * it.cost, 0) };
        repMark(s, items, o); M.sales.push(o); move(s, items.filter(it => it.kind === 'part').map(it => ({ pid: it.pid, name: it.name, wh: d.wh, qty: -it.qty, kind: 'POS銷售', ref: o.id, cost: it.cost, note: member || phone })));
        items.filter(it => it.kind === 'dev').forEach(it => { const r = mockStock.find(x => x.sku === it.sku); Object.assign(r, { status: '已售出', saleDate: o.date, channel: '門市銷售', salePrice: it.amount, saleBy: s.name, posRef: o.id }); });
        return { ok: true, sale: out(o, s) };
      }
      case 'posReturn': {
        const s = need('use_pos'), orig = M.sales.find(x => x.id === d.id); if (!d.reason) fail('請填寫退貨原因'); const sh = openSh(orig.wh) || fail(orig.wh + ' 還沒開班，請先開班再退貨');
        const back = d.lines.map(l => { const it = orig.items[l.i], left = it.qty - (it.ret || 0); if (l.qty > left) fail(`${it.name}：最多只能再退 ${left}`); const amt = l.qty === left ? it.amount - (it.retAmt || 0) : Math.round(it.amount * l.qty / it.qty); it.ret = (it.ret || 0) + l.qty; it.retAmt = (it.retAmt || 0) + amt; const b = { ...it, qty: l.qty, amount: -amt, disc: 0, line: l.i }; delete b.ret; delete b.retAmt; return b; });
        const refund = back.reduce((t, it) => t - it.amount, 0); if (d.refund.reduce((t, p) => t + p.amt, 0) !== refund) fail(`退款合計要等於 NT$ ${pm(refund)}`);
        const o = { id: id('SR'), type: '退貨', date: localDay(), at: now(), wh: orig.wh, status: '已完成', cashier: s.name, shift: sh.id, phone: orig.phone, member: orig.member, subtotal: -refund, discount: 0, total: -refund, received: 0, change: 0, taxId: orig.taxId, carrier: orig.carrier, note: d.reason, ref: orig.id, voidAt: '', voidBy: '', voidReason: '', items: back, pays: d.refund.map(p => ({ m: p.m, amt: -p.amt })), cost: -back.reduce((t, it) => t + it.qty * it.cost, 0) };
        M.sales.push(o); orig.status = orig.items.every(it => (it.ret || 0) >= it.qty) ? '已退貨' : '部分退貨';
        move(s, back.filter(it => it.kind === 'part').map(it => ({ pid: it.pid, name: it.name, wh: orig.wh, qty: it.qty, kind: 'POS退貨', ref: o.id, cost: it.cost, note: '退貨 ' + orig.id }))); devBack(s, back);
        const added = []; repMark(s, back, orig, true, d.partsBack !== false, added); return { ok: true, sale: out(o, s), orig: out(orig, s), partsBack: added };
      }
      case 'posVoid': {
        const s = need(), o = M.sales.find(x => x.id === d.id); if (!d.reason) fail('請填寫作廢原因'); if (o.status === '已作廢') fail('這張單已經作廢了');
        if (o.type === '銷售' && o.status !== '已完成') fail('這張單已經有退貨，不能作廢；請改用退貨');
        const op = openSh(o.wh); if (!P2(s, 'manage_pos') && !(op && op.id === o.shift)) fail('只能作廢目前營業中班別的單；其他請找有「POS 後台」權限的人');
        const sign = o.type === '退貨' ? -1 : 1;
        if (o.type === '退貨') { const orig = M.sales.find(x => x.id === o.ref); o.items.forEach(it => { const x = orig.items[it.line]; x.ret -= it.qty; x.retAmt += it.amount; }); orig.status = orig.items.some(x => x.ret) ? '部分退貨' : '已完成'; o.items.filter(it => it.kind === 'dev').forEach(it => { const r = mockStock.find(x => x.sku === it.sku); if (r) Object.assign(r, { status: '已售出', posRef: o.ref, salePrice: -it.amount }); }); }
        else { devBack(s, o.items); repMark(s, o.items, o, 'void'); }
        if (o.type === '退貨') repMark(s, o.items, M.sales.find(x => x.id === o.ref));
        move(s, o.items.filter(it => it.kind === 'part').map(it => ({ pid: it.pid, name: it.name, wh: o.wh, qty: sign * it.qty, kind: 'POS作廢', ref: o.id, cost: it.cost, note: d.reason })));
        Object.assign(o, { status: '已作廢', voidAt: now(), voidBy: s.name, voidReason: d.reason }); return { ok: true, sale: out(o, s) };
      }
      case 'posSales': { const s = need(); const q = String(d.q || '').toLowerCase();
        const L = M.sales.filter(o => (!d.from || o.date >= d.from) && (!d.to || o.date <= d.to) && (!d.wh || o.wh === d.wh) && (!d.cashier || o.cashier === d.cashier) && (!d.phone || o.phone === d.phone) && (!q || [o.id, o.ref, o.phone, o.member, o.items.map(it => it.name).join(' '), o.taxId].join(' ').toLowerCase().includes(q)));
        const r = { ok: true, sales: L.slice().reverse().map(o => out(o, s)) };
        if (d.withParts) { const st = stock(); r.parts = mockParts.parts.filter(p => !p.disabled).map(p => ({ id: p.id, name: p.name, category: p.category, price: p.price, cost: cst(s) ? p.cost : null, stock: st[p.id] || {} })); }
        return r; }
      case 'posMembers': need(); return { ok: true, members: M.members.map(m => { const L = M.sales.filter(o => o.phone === m.phone && o.status !== '已作廢'); return { ...m, n: L.filter(o => o.type === '銷售').length, amt: L.reduce((t, o) => t + o.total, 0), last: L.length ? L[L.length - 1].at : '' }; }).reverse() };
      case 'posMemberSave': { need(); const m = M.members.find(x => x.phone === d.phone); Object.assign(m, { name: d.name, note: d.note }); return mockPosApi('posMembers', {}, need); }
      case 'posRestockList': { need(); const st0 = stock(); return { ok: true, list: M.restock.slice().reverse().map(r => { const t = r.transfer && mockParts.docs.find(x => x.id === r.transfer); return { ...r, items: r.items.map(it => r.status === '待處理' ? { ...it, hq: (st0[it.pid] || {})['總倉'] || 0 } : it), status: r.status === '已轉調撥' && t ? (t.status === '已驗收' ? '已到貨' : t.status === '已作廢' ? '調撥已作廢' : '調撥在途') : r.status, recvAt: t ? t.recvAt : '' }; }) }; }
      case 'posRestockSuggest': { need(); const st = stock(), wh = d.wh || '永和門市', tr = {}; mockParts.docs.filter(o => o.type === '調撥' && o.status === '在途' && o.wh === wh).forEach(o => o.items.forEach(it => { tr[it.pid] = (tr[it.pid] || 0) + it.qty; }));
        const pend = {}; M.restock.filter(r => r.wh === wh && r.status === '待處理').forEach(r => r.items.forEach(it => { pend[it.pid] = (pend[it.pid] || 0) + it.qty; }));
        return { ok: true, wh, list: mockParts.parts.filter(p => !p.disabled && (p.safety || {})[wh]).map(p => { const have = (st[p.id] || {})[wh] || 0, safe = p.safety[wh]; return { pid: p.id, name: p.name, unit: p.unit, safe, have, transit: tr[p.id] || 0, pending: pend[p.id] || 0, qty: safe - have - (tr[p.id] || 0) - (pend[p.id] || 0), hq: (st[p.id] || {})['總倉'] || 0 }; }).filter(x => x.qty > 0) }; }
      case 'posRestockSave': { const s = need(); if (!d.items.length) fail('請加入要補貨的零件'); const r = { id: id('RQ'), date: localDay(), wh: d.wh, status: '待處理', by: s.name, createdAt: now(), note: d.note || '', transfer: '', doneAt: '', doneBy: '', items: d.items.map(it => { const p = mockParts.parts.find(x => x.id === it.pid); return { pid: p.id, name: p.name, unit: p.unit, qty: it.qty }; }) }; M.restock.push(r); return { ok: true, item: r }; }
      case 'posRestockConvert': { const s = need('edit_parts'), r = M.restock.find(x => x.id === d.id); if (r.status !== '待處理') fail('這張補貨單已經是「' + r.status + '」');
        const items = r.items.map(it => ({ pid: it.pid, qty: d.qty && d.qty[it.pid] != null && d.qty[it.pid] !== '' ? numv(d.qty[it.pid]) : it.qty })).filter(it => it.qty > 0);
        const doc = mockPartsApi('partsDocSave', { doc: { type: '調撥', from: '總倉', wh: r.wh, note: '補貨單 ' + r.id, date: localDay(), items } }, need).doc;
        Object.assign(r, { status: '已轉調撥', transfer: doc.id, doneAt: now(), doneBy: s.name }); return { ok: true, item: r, doc }; }
      case 'posRestockCancel': { const s = need(), r = M.restock.find(x => x.id === d.id); if (!d.reason) fail('請填寫取消原因'); Object.assign(r, { status: '已取消', doneAt: now(), doneBy: s.name, note: [r.note, '取消：' + d.reason].filter(Boolean).join('\n') }); return { ok: true, item: r }; }
      case 'posSettingsSave': { need('manage_pos'); const x = d.settings, pays = [...new Set(x.pays.filter(Boolean))]; if (!pays.includes('現金')) pays.unshift('現金'); M.settings = { pays, costs: x.costs, quick: x.quick, header: x.header, footer: x.footer, phone: x.phone }; return { ok: true, settings: M.settings }; }
    }
  } finally { try { localStorage.setItem('mockPos', JSON.stringify(M)); } catch (e) {} mockPartsSave(); if (typeof mockPersist === 'function') mockPersist(); }
}
