/* =====================================================================
 * 門市收購單、庫存、匯款（後台）
 * 依賴 admin.html 的 app、me、P()、pagesNav()、closeDrawer()、start()，與 shared.js 的工具函式
 * ===================================================================== */
const COMPANY = CFG.COMPANY || '丰格科技有限公司';
const IN_CATS = {
  '手機': [...IPHONE_MODELS].reverse().concat(['iPhone SE（第 3 代）', 'iPhone SE（第 2 代）']),
  '平板': IPAD_MODELS.filter(m => m !== '其他 iPad'),
  '筆電': MAC_MODELS,
  '其他 3C': ['Apple Watch S6', 'Apple Watch S7', 'Apple Watch S8', 'Apple Watch S9', 'Apple Watch S10', 'Apple Watch S11', 'Apple Watch S12', 'Apple Watch SE2', 'Apple Watch SE3', 'Apple Watch Ultra', 'Apple Watch Ultra 2', 'Apple Watch Ultra 3',
    'AirPods 3', 'AirPods 4', 'AirPods 5', 'AirPods Pro', 'AirPods Pro 2', 'AirPods Pro 3', 'AirPods Max', 'AirPods Max（1 代）', 'AirPods Max（2 代）', 'Apple Pencil', '巧控鍵盤', 'HomePod mini', 'HomePod',
    'Apple TV 4K（1 代）', 'Apple TV 4K（2 代）', 'Apple TV 4K（3 代）Wi-Fi', 'Apple TV 4K（3 代）Wi-Fi + 乙太網路'],
  '其他商品': [],
};
const IN_CAPS = ['32GB', '64GB', '128GB', '256GB', '512GB', '1TB', '2TB'];
/* 平板網路版本：存在容量後面，跟估價表一樣寫成「128GB Wi-Fi」「128GB LTE」 */
const IN_NETS = [['Wi-Fi', 'Wi-Fi'], ['LTE', 'LTE（行動網路）']];
const splitNet = c => { const m = (c || '').match(/[\s\/]*(?:\b(Wi-?Fi|LTE)|行動網路)\s*$/i); return { gb: m ? c.slice(0, m.index) : (c || ''), net: m ? (/^w/i.test(m[1] || '') ? 'Wi-Fi' : 'LTE') : '' }; }; // 舊資料的「256GB/LTE」「256GB WiFi」也認得
const joinNet = (gb, net) => [gb, net].filter(Boolean).join(' ');
/** 平板規格：容量、網路版本都用點選，畫進 box；手動入庫、修改收購單、庫存資料卡、維修單共用。沒動就不改原本的文字 */
function tabBox(box, it, uid, onSet) {
  if (!box || it.category !== '平板') return;
  const v = splitNet(it.capacity), gb = v.gb.trim(), man = (it._m || {}).tabgb || (gb && !IN_CAPS.includes(gb));
  const chip = (k, val, text, on) => `<label class="chip"><input type="radio" name="tab_${k}${uid}" data-tab="${k}" value="${esc(val)}" ${on ? 'checked' : ''}><span>${esc(text)}</span></label>`;
  box.innerHTML = `<div class="field"><span>容量</span><div class="chips">${IN_CAPS.map(c => chip('gb', c, c, !man && gb === c)).join('')}${chip('gb', IN_OTHER, '其他', man)}</div>
      ${man ? `<input class="input" data-tabt value="${esc(gb)}" maxlength="20" placeholder="例：16GB" aria-label="容量" style="margin-top:8px">` : ''}</div>
    <div class="field" data-netf><span>網路版本${String(uid).startsWith('mn') ? ' *' : ''}</span><div class="chips">${IN_NETS.map(([n, l]) => chip('net', n, l, v.net === n)).join('')}</div></div>`;
  const set = (k, val) => { const x = splitNet(it.capacity); x[k] = val; it.capacity = joinNet(x.gb.trim(), x.net); if (onSet) onSet(); };
  $$('[data-tab]', box).forEach(r => r.onchange = () => {
    const k = r.dataset.tab, other = r.value === IN_OTHER;
    if (k === 'net') return set('net', r.value);
    it._m = it._m || {}; it._m.tabgb = other; set('gb', other ? '' : r.value); tabBox(box, it, uid, onSet);
    $(other ? '[data-tabt]' : '[data-tab="gb"]:checked', box)?.focus({ preventScroll: true });
  });
  const t = $('[data-tabt]', box);
  if (t) { t.oninput = () => set('gb', t.value.trim()); t.onblur = () => { const g = t.value.trim(); if (g) { t.value = /^\d+$/.test(g) ? g + 'GB' : capFix(g); set('gb', t.value); } }; }
}
const IN_COLORS = ['黑色', '白色', '銀色', '灰色', '金色', '藍色', '綠色', '粉紅色', '紫色', '紅色', '原色鈦金屬', '沙漠色鈦金屬'];
const IN_NOTES = [ // 門市收購「狀況／配件」的預選：會印在收購單的狀況欄、帶進庫存備註，用短詞、不要含「、」
  ['整體', ['功能正常', '外觀近全新', '輕微使用痕跡', '明顯刮傷']],
  ['外觀', ['螢幕刮傷', '螢幕破裂', '邊框刮傷', '邊框凹傷', '背蓋刮傷', '背蓋破裂', '鏡頭玻璃破裂']],
  ['電池', ['電池正常', '電池需更換', '電池膨脹']],
  ['功能', ['螢幕顯示異常', '觸控異常', 'Face ID 異常', '相機異常', '喇叭異常', '麥克風異常', '按鍵異常', '無法充電', '訊號異常', '進水痕跡', '無法開機']],
  ['維修', ['非原廠螢幕', '非原廠電池', '維修過']],
  ['配件', ['附原盒', '附充電線', '附充電器', '無配件']],
];
const noteList = v => String(v || '').split('、').map(x => x.trim()).filter(Boolean);
const IN_BANKS = ['004 臺灣銀行', '005 臺灣土地銀行', '006 合作金庫', '007 第一銀行', '008 華南銀行', '009 彰化銀行', '012 台北富邦', '013 國泰世華',
  '017 兆豐銀行', '700 中華郵政', '803 聯邦銀行', '805 遠東銀行', '806 元大銀行', '807 永豐銀行', '808 玉山銀行', '809 凱基銀行', '812 台新銀行',
  '822 中國信託', '823 將來銀行', '824 LINE Bank'];
const IN_PERIODS = ['收購當日', '收購後 1 個工作天內', '收購後 3 個工作天內', '收購後 7 個工作天內', '指定日期'];
const SALE_CHANNELS = ['門市銷售', '蝦皮銷售'];
const SALE_STAFF = ['Nikki', 'Eddie']; // 門市銷售的銷售人員
const SALE_BONUS = 200; // 門市獎金：個人銷售二手產品每台 NT$200
/** 門市獎金：依銷售人員統計（只算有選銷售人員的門市銷售） */
const bonusHTML = sales => {
  const by = {}; sales.forEach(r => { if (r.saleBy) by[r.saleBy] = (by[r.saleBy] || 0) + 1; });
  const names = [...new Set([...SALE_STAFF, ...Object.keys(by)])];
  return `<div class="card" style="margin-bottom:10px"><b>🎁 門市獎金</b><span class="small muted">（個人銷售二手產品每台 NT$ ${SALE_BONUS}）</span>
    <div style="display:flex;gap:8px 20px;flex-wrap:wrap;margin-top:8px">${names.map(n => `<span>${esc(n)}：${by[n] || 0} 台・<b class="num">NT$ ${((by[n] || 0) * SALE_BONUS).toLocaleString('en-US')}</b></span>`).join('')}</div></div>`;
};
const chBy = r => (r.channel || '') + (r.saleBy ? `（${r.saleBy}）` : ''); // 門市銷售（Nikki）
const IN_TERMS = [
  ['交易與付款', '雙方以本單所列商品、收購金額及付款方式為本次買賣內容。出售人依約交付商品，門市依約支付價款；付款是否完成，以實際收款或轉帳紀錄為準。'],
  ['商品來源與處分權', '出售人確認對商品有合法處分權，並據實告知所知的遺失、遭竊、租賃、分期未繳清、所有權保留或第三人權利等情形。如有隱瞞，出售人應負法律責任並返還價款。'],
  ['商品點交與瑕疵', '門市記錄點交時可檢查的外觀、功能及配件。出售人應據實說明所知的故障、泡水、維修、更換零件或其他瑕疵。'],
  ['裝置帳號與資料', '出售人於交付前自行備份資料、登出 Apple ID 並關閉「尋找」。若無法解除，雙方應記錄狀態與處理方式。門市於交易完成後清除裝置資料。'],
  ['個人資料', `${COMPANY}依個人資料保護法，僅於本次收購交易、查核與法令要求範圍內蒐集、處理及利用出售人資料，並妥善保管。`],
  ['電子簽署', '雙方核對本單及條款後，同意以電子方式簽署並各自留存，效力與紙本簽名相同。'],
];
const IN_NOTICE = [
  ['蒐集者', `${COMPANY}（${CFG.SHOP_NAME}）`],
  ['蒐集目的', '核對出售人身分與本次收購交易、二手商品交易查核，以及依法配合主管機關查詢。'],
  ['資料類別', '證件影像（可能包含姓名、證號、出生日期、照片）。照片會加上「僅限收購使用」浮水印。'],
  ['利用期間與方式', '保存於本公司雲端硬碟，僅授權人員可查閱；於法令規定的保存期間屆滿後刪除。'],
  ['您的權利', '您可依個資法第 3 條請求查詢、閱覽、製給複本、補充更正、停止利用或刪除，請洽門市或客服。'],
];

const isStoreRoute = page => ['intake', 'intake/new', 'repair', 'repair/new', 'stock', 'stock/price', 'remit', 'prices', 'report', 'audit'].includes(page);
function storeRoute(page) {
  $('#refresh').hidden = page === 'intake/new';
  if (page === 'intake/new' && P('create_intake')) return intakeForm();
  if (page === 'repair/new' && P('repair')) return repairForm();
  if (page === 'repair' && (P('repair') || P('view_cost'))) { $('#refresh').onclick = () => repairPage(true); return repairPage(); }
  if (page === 'intake' && canStoreView()) { $('#refresh').onclick = () => intakePage(true); return intakePage(); }
  if ((page === 'stock' || page === 'stock/price') && canStoreView()) { // 建議售價是獨立分頁（在「報表」旁邊）
    stView = page === 'stock/price' ? 'price' : stView === 'price' ? 'list' : stView;
    $('#refresh').onclick = () => stockPage(true); return stockPage();
  }
  if (page === 'prices' && (P('edit_prices') || P('edit_stock'))) { $('#refresh').onclick = () => pricesPage(true); return pricesPage(); }
  if (page === 'remit' && P('edit_payment')) { $('#refresh').onclick = () => remitPage(true); return remitPage(); }
  if (page === 'report' && showCost()) { $('#refresh').onclick = () => reportPage(true); return reportPage(); }
  if (page === 'audit' && canAudit() && !SHOP) { $('#refresh').onclick = () => auditPage(true); return auditPage(); }
  location.hash = '';
}
/** 成本、毛利：只在完整後台顯示（門市工作台不顯示） */
const showCost = () => P('view_cost') && !SHOP;
/** 總成本＝收購成本＋整理費用（毛利、在庫成本都用這個） */
const costOf = r => (Number(r.cost) || 0) + (Number(r.prepCost) || 0);
/** 毛利：另外需要「查看毛利」權限 */
const showProfit = () => showCost() && P('view_profit');
/** 庫存頁的成本：管理員或有「查看毛利」權限才顯示（店長預設看不到） */
const stockCost = () => showCost() && (isBoss() || P('manage_users') || P('view_profit'));
const canStoreView = () => ['create_intake', 'edit_stock', 'edit_payment', 'view_cost'].some(P);
const canAudit = () => ['manage_users', 'edit_intake', 'delete_intake', 'edit_repair', 'delete_repair', 'edit_order', 'delete_order', 'hr_manage', 'hr_roster', 'hr_staff', 'hr_settings', 'payroll'].some(P);
const localDay = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }; // 台灣本地日期（不用 UTC）
const nt = v => v == null ? '🔒' : 'NT$ ' + Number(v || 0).toLocaleString('en-US');

/* ============================== 收購單列表 ============================== */
let intakes = [], inQuery = '';
let intakesP = null;
function loadIntakes() {
  return intakesP || (intakesP = api('intakeList', listFreshArg('intakeList')).then(r => { intakes = r.intakes; delete listStale.intakes; listSaveSoon(); }).finally(() => { intakesP = null; }));
}
let stockP = null;
function loadStock() {
  return stockP || (stockP = api('stockList', listFreshArg('stockList')).then(res => { stockCache = res.items; if (res.cardFee != null) stFee = res.cardFee; delete listStale.stock; listSaveSoon(); return res; }).finally(() => { stockP = null; }));
}
/* ---------- 背景讀取：先顯示手上的資料，後台慢慢抓最新的（後台每趟固定要 2 秒左右） ---------- */
const bgReq = {}, dataAt = {}; // dataAt：各種資料上次更新的時間
const curPage = () => location.hash.slice(1);
const dataOld = (k, ms = 60000) => Date.now() - (dataAt[k] || 0) > ms;
/** 同一種資料同時只抓一次；抓的途中有人存檔就重抓，免得拿舊資料蓋掉剛存的 */
function bgFetch(key, action, data = {}) {
  return bgReq[key] || (bgReq[key] = (async () => {
    for (let i = 0; ; i++) { const w = apiWrites, r = await api(action, data); if (w === apiWrites || i >= 2) return r; }
  })().finally(() => { delete bgReq[key]; }));
}
const inputDirty = el => el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked
  : el.tagName === 'SELECT' ? el.selectedIndex !== Math.max(0, [...el.options].findIndex(o => o.defaultSelected)) : el.value !== el.defaultValue;
/** 現在換資料、重畫會不會打斷人：開著資料卡、對話框，或正在填東西就不行 */
function canRedraw() {
  if (!me || $('#drawer').classList.contains('show') || document.querySelector('.ask-wrap, .ask-box, .lightbox')) return false;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && (a.value || 'ontouchstart' in window)) return false;
  return ![...app.querySelectorAll('input,textarea,select')].some(inputDirty);
}
function redrawKeep(fn) {
  const y = scrollY, id = document.activeElement && document.activeElement.id;
  fn(); scrollTo(0, y);
  if (id && document.getElementById(id)) document.getElementById(id).focus();
}
/** 背景更新：抓到後如果人還在同一頁、沒在操作，就換成最新的 */
function bgRefresh(key, action, data, apply, redraw) {
  const page = curPage();
  bgFetch(key, action, data).then(r => { if (curPage() !== page || !canRedraw()) return; apply(r); redrawKeep(redraw); }, e => { if (e.auth) start(); });
}
/** 宅配訂單 */
function loadOrders() {
  return bgFetch('orders', 'adminList').then(r => { orders = r.orders; dataAt.orders = Date.now(); delete listStale.orders; listSaveSoon(); return orders; });
}
/** 匯款、報表要準：宅配訂單超過 1 分鐘就重抓 */
const freshOrders = () => !dataAt.orders || listStale.orders || dataOld('orders') ? loadOrders() : Promise.resolve(orders);
/** 存在裝置上的宅配清單只留列表要用的欄位（不存身分證、銀行帳號、地址、檢測報告） */
const orderLite = o => ({ id: o.id, name: o.name, phone: o.phone, createdAt: o.createdAt, updatedAt: o.updatedAt, status: o.status, quote: o.quote, tracking: o.tracking, itemsText: o.itemsText,
  items: (o.items || []).map(({ category, model, year, name, capacity }) => ({ category, model, year, name, capacity })) });
const applySale = r => { stSaleTbl = r; dataAt.sale = Date.now(); };

/* ---------- 記住上次的清單（存在這台裝置）：打開系統馬上顯示，背景再抓最新的 ---------- */
const listStale = {}; // 目前畫面上是「上次存的」舊資料的清單：intakes／repairs／stock
const LIST_DB = 'ffLists', LIST_MAX_AGE = 3 * 86400000;
/** 按了右上角「🔄 重新整理」：這次開啟的第一輪清單要後台讀最新（不用後台暫存） */
const listFresh = (() => { try { const v = sessionStorage.getItem('ffFresh') === '1'; sessionStorage.removeItem('ffFresh'); return v ? new Set(['intakeList', 'stockList', 'repairList', 'partsData', 'posData']) : new Set(); } catch (e) { return new Set(); } })();
const listFreshArg = a => listFresh.delete(a) ? { fresh: 1 } : {};
const listUser = () => (me && !VIEW_AS && typeof meSig === 'function') ? (MOCK ? 'mock|' : 'u|') + (me.userId || '') + '|' + meSig(me) : '';
function listDb() {
  return listDb.p || (listDb.p = new Promise((ok, no) => {
    const r = indexedDB.open(LIST_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }));
}
function listIdb(mode, fn) {
  return listDb().then(db => new Promise((ok, no) => {
    const tx = db.transaction('k', mode), st = tx.objectStore('k'), r = fn(st);
    tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error);
  }));
}
/** 開啟時把上次的清單放回來（最多等 0.4 秒，讀不到就照舊從後台抓） */
async function listHydrate() {
  const k = listUser(); if (!k || !window.indexedDB) return;
  try {
    const v = await Promise.race([listIdb('readonly', st => st.get(k)), new Promise(r => setTimeout(r, 400))]);
    if (!v || !(Date.now() - v.at < LIST_MAX_AGE)) return;
    if (v.intakes && !intakes.length && canStoreView()) { intakes = v.intakes; listStale.intakes = 1; }
    if (v.orders && !orders.length && !SHOP) { orders = v.orders; listStale.orders = 1; }
    if (v.repairs && !repairs.length && (P('repair') || P('view_cost'))) { repairs = v.repairs; listStale.repairs = 1; }
    if (v.stock && !stockCache && canStoreView()) { stockCache = v.stock; if (v.cardFee != null) stFee = v.cardFee; listStale.stock = 1; }
  } catch (e) {}
}
let listSaveT = null;
function listSaveSoon() {
  clearTimeout(listSaveT);
  listSaveT = setTimeout(() => {
    const k = listUser(); if (!k || !window.indexedDB) return;
    const v = { at: Date.now(), orders: orders.length && !SHOP ? orders.map(orderLite) : null, intakes: intakes.length ? intakes : null, repairs: repairs.length ? repairs : null, stock: stockCache || null, cardFee: stFee };
    listIdb('readwrite', st => { st.clear(); return st.put(v, k); }).catch(() => {}); // 只留目前登入的人的資料
  }, 800);
}
function listClear() { try { listDb.p = null; indexedDB.deleteDatabase(LIST_DB); } catch (e) {} }
/** 背景抓到最新的：正在看那一頁、而且沒在操作，就重新顯示 */
const LIST_PAGES = { intakes: ['intake', 'remit'], repairs: ['repair'], stock: ['stock', 'stock/price'] };
function listRerender(k) {
  const page = location.hash.slice(1);
  if (!LIST_PAGES[k].includes(page) || !me) return;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'button') return; // 正在打字：不打斷，下次進來就是新的
  if ($('#drawer') && $('#drawer').classList.contains('show')) return;
  if (document.querySelector('.ask-wrap, .ask-box')) return;
  if (k === 'stock' && typeof stSel !== 'undefined' && stSel && stSel.size) return;
  const y = scrollY; route(); scrollTo(0, y);
}
function listPill(on) {
  let p = $('#listPill');
  if (!on) { if (p) p.remove(); return; }
  if (p) return;
  p = document.createElement('div'); p.id = 'listPill'; p.textContent = '⟳ 更新資料中…';
  p.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);left:50%;transform:translateX(-50%);z-index:60;background:rgba(28,28,30,.82);color:#fff;font-size:12px;padding:4px 12px;border-radius:999px;pointer-events:none';
  document.body.appendChild(p);
}
/** 登入後在背景先把常用資料載好（上次存的舊資料也在這裡更新），切到收購單、維修、庫存時就不用等 */
function prefetch() {
  const q = [];
  if (canStoreView() && (!intakes.length || listStale.intakes)) q.push(['intakes', loadIntakes]);
  if ((P('repair') || P('view_cost')) && (!repairs.length || listStale.repairs)) q.push(['repairs', loadRepairs]);
  if (canStoreView() && (listStale.stock || (!SHOP && !stockCache))) q.push(['stock', loadStock]);
  const stale = q.filter(([k]) => listStale[k]).map(([k]) => k);
  if (stale.length) listPill(true);
  setTimeout(() => Promise.all(q.map(([k, f]) => f().then(() => { if (stale.includes(k)) listRerender(k); }, () => {})))
    .finally(() => { listPill(false); prefetchMore(); }), stale.length ? 0 : 300);
}
/** 常用清單好了以後，再把比較慢的頁面（POS、零件、維修價目…）先載好；一次最多兩個，不跟正在用的搶 */
function prefetchMore() {
  const q = [
    [P('repair') && !repairPricesLoaded, ensureRepairPrices],
    [!hrGet('hrMe', hrMonthNow()), () => hrFetch('hrMe', hrMonthNow())],
    [canPosView() && !posD, () => posFetch().then(r => { if (!posD) posApply(r); })],
    [canPartsView() && !pData, partsForRepair],
    [canStoreView() && !stockCache, loadStock],
    [!SHOP && !dataAt.orders, loadOrders],
    [P('web_order') && !SHOP && !webLoaded, loadWeb],
    [canStoreView() && !stSaleTbl, () => bgFetch('sale', 'saleTable').then(r => { if (!stSaleTbl) applySale(r); })],
    [!SHOP && P('hr_manage') && P('hr_roster') && !hrGet('hrAttendance', hrMonthNow()), () => hrFetch('hrAttendance', hrMonthNow())],
  ].filter(x => x[0]).map(x => x[1]);
  const lane = async () => { while (q.length && me) { try { await q.shift()(); } catch (e) {} } };
  lane(); lane();
}
async function intakePage(refresh) {
  if (refresh || !intakes.length) {
    app.innerHTML = pagesNav('intake') + '<div class="spinner"></div>';
    try { await loadIntakes(); } catch (e) { if (e.auth) return start(); app.innerHTML = pagesNav('intake') + `<div class="card empty">${esc(e.message)}</div>`; return; }
    if (refresh) toast('已更新');
  }
  const today = localDay();
  const todays = intakes.filter(o => o.createdAt.slice(0, 10) === today);
  app.innerHTML = `${pagesNav('intake')}
    ${SHOP && P('create_intake') ? '<a class="shop-cta" href="#intake/new"><div><b>＋ 新增收購單</b><small>客人在現場：填商品 → 核對證件 → 雙方簽名 → 列印收購聯</small></div><span class="go">→</span></a>' : ''}
    <div class="toolbar" style="align-items:center">
      <input class="input" id="inQ" placeholder="搜尋 手機號碼／單號／出售人／型號／IMEI" value="${esc(inQuery)}">
      ${P('create_intake') && !SHOP ? '<a class="btn btn-dark" href="#intake/new" style="white-space:nowrap">＋ 新增收購單</a>' : ''}
    </div>
    <div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="stat" style="--c:#0A84FF"><div class="n num">${todays.length}</div><div class="l">今日收購單</div></div>
      ${P('view_cost') ? `<div class="stat" style="--c:#30D158"><div class="n num">${nt(todays.reduce((t, o) => t + (o.total || 0), 0))}</div><div class="l">今日收購金額</div></div>` : ''}
      <div class="stat" style="--c:#FF9F0A"><div class="n num">${intakes.filter(o => o.remit === '待匯款').length}</div><div class="l">待匯款</div></div>
      ${canCash() ? '<div class="stat" id="cashBox" style="--c:#8e8e93;grid-column:span 2"><div class="n num" style="font-size:22px;color:var(--muted)">…</div><div class="l">💵 門市收購現金（剩餘）</div></div>' : ''}
    </div>
    <div id="inTbl"></div>`;
  $('#inQ').oninput = e => { inQuery = e.target.value; drawIntakeTable(); };
  drawIntakeTable();
  if (canCash()) cashCard(refresh);
}

/* ---------- 門市收購現金：剩餘現金（現金收購自動扣）；有「門市收購現金」權限的人可補入／取出 ---------- */
let cashData = null, cashAt = 0; // cashAt：上次更新餘額的時間
const canCash = () => P('create_intake') || P('edit_cash');
/** 門市工作台、完整後台：每一頁上方都顯示剩餘現金（只顯示；補入／取出在完整後台的「門市收購」頁） */
const cashStripInner = () => cashData && cashData.started && cashData.balance != null
  ? `💵 門市收購現金剩餘 <b class="num" style="white-space:nowrap;color:${cashData.balance < 0 ? 'var(--red,#e5484d)' : cashData.balance < 10000 ? '#b25e00' : 'inherit'}">${nt(cashData.balance)}</b>${SHOP ? '' : `<a class="small" href="#intake" style="margin-left:auto;white-space:nowrap">${cashData.canEdit ? '補入／明細' : '明細'} →</a>`}` : '';
function cashStripHTML() {
  if (!canCash()) return '';
  if (!cashData || Date.now() - cashAt > 60000) { cashAt = Date.now(); setTimeout(() => loadCash(true).then(updateCashStrip).catch(() => {}), 0); } // 超過 1 分鐘就在背景更新，別台平板收的也看得到
  const inner = cashStripInner();
  return `<div class="card" id="cashStrip" style="display:${inner ? 'flex' : 'none'};align-items:center;gap:8px;padding:10px 16px;margin:0 0 12px;font-size:15px">${inner}</div>`;
}
function updateCashStrip() {
  const el = $('#cashStrip'); if (!el) return;
  const inner = cashStripInner();
  el.style.display = inner ? 'flex' : 'none';
  if (inner) el.innerHTML = inner;
}
async function loadCash(force) {
  if (!cashData || force) cashData = await api('cashInfo');
  return cashData;
}
async function cashCard(force) {
  const box = $('#cashBox'); if (!box) return;
  try { await loadCash(force); } catch (e) { if (e.auth) return start(); box.innerHTML = `<div class="l err">${esc(e.message)}</div>`; return; }
  if (!$('#cashBox')) return;
  const c = cashData, low = c.started && c.balance != null && c.balance < 10000;
  const col = !c.started ? 'var(--muted)' : c.balance < 0 ? 'var(--red,#e5484d)' : low ? '#b25e00' : 'inherit';
  $('#cashBox').style.setProperty('--c', !c.started ? '#8e8e93' : c.balance < 0 ? '#e5484d' : low ? '#FF9F0A' : '#34C759');
  $('#cashBox').innerHTML = `<div class="n num" style="color:${col}${c.started ? '' : ';font-size:18px'}">${c.started ? nt(c.balance) : '尚未設定'}</div>
    <div class="l">💵 門市收購現金（剩餘）${c.started && c.balance < 0 ? '・請補入現金' : ''}</div>
    ${SHOP ? '' : `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
      ${c.canEdit ? '<button class="btn btn-dark btn-sm" data-cash="補入">＋ 補入</button><button class="btn btn-ghost btn-sm" data-cash="取出">－ 取出</button>' : ''}
      ${c.started ? '<button class="btn btn-ghost btn-sm" id="cashLog">明細</button>' : ''}</div>`}`;
  updateCashStrip();
  $$('[data-cash]').forEach(b => b.onclick = () => cashAdjustDialog(b.dataset.cash));
  if ($('#cashLog')) $('#cashLog').onclick = cashLogDrawer;
}
function cashAdjustDialog(type) {
  const d = $('#drawer'); d.classList.remove('wide');
  d.innerHTML = `<div class="d-head"><b>${type === '補入' ? '＋ 補入現金' : '－ 取出現金'}</b><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card">
      ${cashData && cashData.started ? `<p class="small muted" style="margin:0 0 10px">目前剩餘 <b>${nt(cashData.balance)}</b></p>` : ''}
      <label class="field"><span>金額（NT$）*</span><input class="input num" id="cashAmt" inputmode="numeric" placeholder="例：50000"></label>
      <label class="field"><span>${type === '取出' ? '原因 *' : '備註'}</span><input class="input" id="cashNote" placeholder="${type === '取出' ? '例：繳回公司、找零' : '例：今日備用金'}"></label>
      <p class="err" id="cashErr"></p>
      <button class="btn btn-dark btn-block" id="cashDo">確認${type}</button></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  setTimeout(() => $('#cashAmt').focus(), 50);
  $('#cashDo').onclick = async () => {
    const btn = $('#cashDo'), amount = numv($('#cashAmt').value), note = $('#cashNote').value.trim(), perr = m => { $('#cashErr').textContent = m; };
    if (!(amount > 0)) return perr('請填寫金額');
    if (type === '取出' && !note) return perr('取出現金請填寫原因');
    if (!(await ask(`${type}現金 NT$ ${money(amount)}？${note ? '\n' + note : ''}`, '確定' + type))) return;
    btn.disabled = true;
    try { cashData = await api('cashAdjust', { type, amount, note }); closeDrawer(); toast(`已${type}現金 NT$ ${money(amount)}，剩餘 ${nt(cashData.balance)}`); cashCard(); }
    catch (x) { if (x.auth) return start(); perr(x.message); btn.disabled = false; }
  };
}
function cashLogDrawer() {
  const d = $('#drawer'), c = cashData; d.classList.remove('wide');
  d.innerHTML = `<div class="d-head"><b>門市收購現金明細</b><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body"><div class="card"><div class="price-row"><span>目前剩餘</span><b class="num">${nt(c.balance)}</b></div>
      <p class="small muted" style="margin:6px 0 0">從 ${esc(String(c.started).slice(0, 16))} 開始記錄</p></div>
      <div class="card"><table class="table"><thead><tr><th>時間</th><th>項目</th><th style="text-align:right">金額</th></tr></thead><tbody>
      ${c.entries.map(x => `<tr><td class="sub" style="white-space:nowrap">${esc(x.at.slice(5, 16))}</td><td><b>${esc(x.type)}</b>${x.note ? ` <span class="sub">${esc(x.note)}</span>` : ''}<div class="sub">${esc(x.by)}</div></td>
        <td class="num" style="text-align:right;white-space:nowrap;color:${x.amount < 0 ? 'var(--red,#e5484d)' : '#2f7a46'}">${x.amount < 0 ? '－' : '＋'}${money(Math.abs(x.amount))}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
}
function drawIntakeTable() {
  const q = inQuery.trim().toLowerCase(), qp = q.replace(/\D/g, '');
  const isPhone = /^0\d{3,9}$/.test(q.replace(/[\s-]/g, '')); // 輸入的是手機號碼（可以只打前幾碼）
  const list = intakes.filter(o => !q || qHit([o.id, o.seller, o.staff, ...o.items.map(it => it.model + ' ' + it.serial)].join(' '), q)
    || (qp.length >= 3 && String(o.phone || '').replace(/\D/g, '').includes(qp)));
  $('#inTbl').innerHTML = list.length ? `<table class="table"><thead><tr><th>單號</th><th>出售人</th><th>商品</th><th class="hide-m">金額</th><th>付款</th><th class="hide-m">經手</th></tr></thead><tbody>
    ${list.map(o => `<tr data-in="${esc(o.id)}"><td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.createdAt)}</div></td>
      <td>${o.trade ? '<span class="pill" style="margin-right:4px">同行</span>' : ''}${esc(o.seller)}<div class="sub num">${esc(o.phone)}</div></td>
      <td>${esc(o.items[0]?.model || '')}${o.items.length > 1 ? ` <span class="sub">+${o.items.length - 1}</span>` : ''}</td>
      <td class="num hide-m">${nt(o.total)}</td>
      <td>${o.payment === '轉帳' ? `<span class="pill ${o.remit === '已匯款' ? '' : 'warn'}">${esc(o.remit)}</span>` : '<span class="pill off">現金</span>'}</td>
      <td class="sub hide-m">${esc(o.staff)}</td></tr>`).join('')}
    </tbody></table>` : `<div class="card empty">${intakes.length ? '沒有符合的收購單' : '還沒有門市收購單'}${isPhone && P('create_intake') ? `<br><br><button class="btn btn-dark" id="inNewPhone">＋ 用 ${esc(q)} 新增收購單</button>` : ''}</div>`;
  if (list.length && isPhone && P('create_intake')) $('#inTbl').insertAdjacentHTML('beforeend', `<p style="margin:8px 4px;text-align:center"><button class="link" id="inNewPhone">＋ 用 ${esc(q)} 再新增一張收購單</button></p>`);
  if ($('#inNewPhone')) $('#inNewPhone').onclick = () => { inPrefill = { phone: q.replace(/[\s-]/g, ''), seller: (list[0] || {}).seller || '' }; location.hash = '#intake/new'; };
  $$('[data-in]').forEach(tr => tr.onclick = () => intakeDrawer(intakes.find(o => o.id === tr.dataset.in)));
}

/* ---------- 收購單明細（抽屜） ---------- */
function intakeDrawer(o) {
  const NOPE = '<span class="no-perm">🔒 無權限查看</span>';
  const d = $('#drawer');
  d.innerHTML = `
    <div class="d-head"><b class="num">${esc(o.id)}</b>${o.payment === '轉帳' ? `<span class="pill ${o.remit === '已匯款' ? '' : 'warn'}">${esc(o.remit)}</span>` : '<span class="pill off">現金</span>'}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card"><div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-dark btn-sm" data-rc="shop">列印門市存聯</button>
        <button class="btn btn-ghost btn-sm" data-rc="customer">列印客戶聯</button>
        ${P('create_intake') && o.email ? '<button class="btn btn-ghost btn-sm" data-imail>✉️ 重寄收購單</button>' : ''}
        ${editBarHTML(P('edit_intake'), P('delete_intake'))}</div>
        ${o.masked.cost ? '<p class="small muted" style="margin:8px 0 0">您沒有查看金額的權限，收購聯上的金額會隱藏</p>' : ''}</div>
      <div class="card"><h3>交易</h3><dl class="kv">
        <dt>建立時間</dt><dd>${esc(o.createdAt)}</dd><dt>經手人</dt><dd>${esc(o.staff)}</dd>
        <dt>出售人</dt><dd>${esc(o.seller)}</dd><dt>電話</dt><dd class="num">${esc(o.phone || '未填')}${o.masked.phone ? ' <span class="no-perm">🔒</span>' : ''}</dd>
        <dt>電子信箱</dt><dd>${esc(o.email || '未填')}${o.masked.email ? ' <span class="no-perm">🔒</span>' : ''}</dd>
        <dt>付款</dt><dd>${esc(o.payment)}</dd>
        ${o.payment === '轉帳' ? `<dt>收款帳戶</dt><dd class="num">${esc(o.bank)}<br>${esc(o.account)}${o.masked.account ? ' <span class="no-perm">🔒</span>' : ''}</dd><dt>匯款期限</dt><dd>${esc(o.period)}${o.payDate ? ' ' + esc(o.payDate) : ''}</dd>` : ''}
        ${o.remitAt ? `<dt>已匯款</dt><dd>${esc(o.remitAt)}・${esc(o.remitBy)}${o.remitTail ? `<br><span class="small muted">匯出帳號末五碼 ${esc(o.remitTail)}</span>` : ''}</dd>` : ''}
        <dt>合計</dt><dd class="num"><b>${nt(o.total)}</b></dd></dl></div>
      <div class="card"><h3>商品（${o.items.length}）</h3>
        ${o.items.map((it, i) => `<div style="padding:10px 0;border-top:${i ? '1px solid var(--line)' : '0'}">
          <b>${i + 1}. ${esc(itemName(it))}</b> <span class="num" style="float:right">${nt(it.price)}</span>
          <div class="small muted">${esc(it.category)}${it.serial ? '・' + esc(it.serial) : ''}${it.notes ? '・' + esc(it.notes) : ''}</div>
          <div class="ph-grid" style="margin-top:8px">${it.photos.map(p => `<div class="ph"><img data-photo="${esc(p)}" alt="商品照片"></div>`).join('')}</div></div>`).join('')}</div>
      ${intakeEvalHTML(o) ? `<div class="card">${intakeEvalHTML(o)}</div>` : ''}
      ${o.trade ? '<div class="card"><h3>證件與簽名</h3><p class="small" style="margin:0"><span class="pill">同行收購</span> 免核對證件、免出售人簽名</p></div>' : `<div class="card"><h3>證件與簽名</h3>
        <p class="small" style="margin:0 0 8px">${o.verified ? '✓ 門市已核對證件' : ''}${o.noticeAt ? `・出售人已確認個資告知（${esc(fmtTime(o.noticeAt))}）` : ''}</p>
        ${o.masked.id ? `<p>${NOPE}　<span class="small muted">已附 ${o.masked.id} 張證件照</span></p>` : o.idPhotos.length ? `<div class="ph-grid">${o.idPhotos.map(p => `<div class="ph"><img data-photo="${esc(p)}" alt="證件"></div>`).join('')}</div>` : '<p class="small muted">未附證件照片</p>'}
        <div class="grid2" style="margin-top:10px"><div><div class="small muted">出售人簽名</div><img class="sig-img" data-photo="${esc(o.sellerSign)}" alt="出售人簽名"></div>
          <div><div class="small muted">經手人</div>${o.staffSign ? `<img class="sig-img" data-photo="${esc(o.staffSign)}" alt="經手人簽名">` : `<p style="margin:6px 0 0">${esc(o.staff)}</p>`}</div></div></div>`}
      ${P('create_intake') ? mailBox(o) : ''}
      ${P('edit_payment') && o.payment === '轉帳' ? remitBox(o) : ''}
      ${editLogHTML(o)}
    </div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  $$('[data-rc]', d).forEach(b => b.onclick = () => showReceipt(o, b.dataset.rc));
  loadPhotos(d);
  bindRemit(d, o, () => intakeDrawer(intakes.find(x => x.id === o.id)));
  if ($('[data-edit]', d)) $('[data-edit]', d).onclick = () => intakeEdit(o);
  if ($('[data-del]', d)) $('[data-del]', d).onclick = async () => {
    const reason = await askReason(`刪除收購單 ${o.id}（${o.seller}）？\n\n庫存中的商品會一併移除，並留下刪除紀錄。`, '確定刪除');
    if (!reason) return;
    try {
      await api('intakeDelete', { id: o.id, reason }); cashData = null;
      intakes = intakes.filter(x => x.id !== o.id); stockCache = null; rpData = null; // 統計、報表、庫存都重新計算
      closeDrawer(); toast('已刪除收購單 ' + o.id);
      if (location.hash === '#intake') intakePage(); else if (location.hash === '#remit' && $('#rmTbl')) drawRemitTable();
    } catch (e) { if (e.auth) return start(); toast(e.message); }
  };
  const im = $('[data-imail]', d);
  if (im) im.onclick = async () => {
    if (!confirm(`重寄收購單（客戶聯）${o.id} 給 ${o.email}？`)) return;
    im.disabled = true; im.textContent = '寄送中…';
    try {
      const r = await api('intakeMail', { id: o.id, email: '' });
      const i = intakes.findIndex(x => x.id === o.id); if (i >= 0) intakes[i] = r.intake;
      toast('已重寄收購單'); intakeDrawer(r.intake);
    } catch (e) { if (e.auth) return start(); toast(e.message); im.disabled = false; im.textContent = '✉️ 重寄收購單'; }
  };
  const ms = $('#mailSend', d);
  if (ms) ms.onclick = async () => {
    const email = $('#mailTo', d).value.trim();
    if (email && !IN_EMAIL_RE.test(email)) return toast('電子信箱格式不正確');
    if (!email && !o.email) return toast('請填寫客人的電子信箱');
    ms.disabled = true; ms.textContent = '寄送中…';
    try {
      const r = await api('intakeMail', { id: o.id, email });
      const i = intakes.findIndex(x => x.id === o.id); if (i >= 0) intakes[i] = r.intake;
      toast('已寄出收購單'); intakeDrawer(r.intake);
    } catch (e) { if (e.auth) return start(); toast(e.message); ms.disabled = false; ms.textContent = '寄送'; }
  };
}
/* ---------- 修改／刪除與修改紀錄（收購單、維修單共用） ---------- */
function editBarHTML(canEdit, canDel) {
  if (!canEdit && !canDel) return '';
  return `<div class="edit-bar">${canEdit ? '<button class="btn btn-ghost btn-sm" data-edit>✏️ 修改</button>' : ''}${canDel ? '<button class="btn btn-danger btn-sm" data-del>🗑 刪除</button>' : ''}</div>`;
}
function editLogHTML(o) {
  const l = o.edits || [];
  if (!l.length) return '';
  return `<div class="card"><h3>操作紀錄（${l.length}）</h3><ul class="edit-log">${l.map(x => `<li>
    <div class="small"><b>${esc(x.action)}</b>・${esc(x.at)}・${esc(x.by)}</div>${x.lines.map(t => `<div>${esc(t)}</div>`).join('')}
    ${x.reason ? `<div class="small muted">原因：${esc(x.reason)}</div>` : ''}</li>`).join('')}</ul></div>`;
}
/** 刪除前填原因（必填），取消回傳 null */
function askReason(message, okText) {
  return new Promise(res => {
    const w = document.createElement('div');
    w.className = 'ask-wrap';
    w.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true"><p>${esc(message).replace(/\n/g, '<br>')}</p>
      <textarea class="input" rows="3" placeholder="刪除原因（必填），例：重複建單、客人取消交易"></textarea><p class="err" style="margin:6px 0 10px;text-align:left"></p>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-v="0">返回</button><button type="button" class="btn btn-dark" data-v="1" style="background:var(--red, #e5484d)">${esc(okText)}</button></div></div>`;
    const ta = w.querySelector('textarea');
    w.onclick = e => {
      const v = e.target.dataset && e.target.dataset.v;
      if (e.target === w || v === '0') { w.remove(); res(null); }
      else if (v === '1') { if (!ta.value.trim()) { w.querySelector('.err').textContent = '請填寫刪除原因'; ta.focus(); return; } w.remove(); res(ta.value.trim()); }
    };
    document.body.appendChild(w); ta.focus();
  });
}
/** 收購單修改（在抽屜裡編輯） */
function intakeEdit(o) {
  const d = $('#drawer'), cost = P('view_cost') && !o.masked.cost;
  const inp = (label, attr, val, extra = '') => `<label class="field"><span>${label}</span><input class="input" ${attr} value="${esc(val == null ? '' : val)}" ${extra}></label>`;
  $('.d-body', d).innerHTML = `
    <div class="card"><h3>✏️ 修改收購單</h3><p class="small muted" style="margin:-4px 0 12px">照片、證件與簽名不能修改。儲存後會留下操作紀錄（經手人、時間、改了什麼）。</p>
      ${inp('出售人姓名 *', 'data-ef="seller"', o.seller)}
      <div class="grid2">${o.masked.phone ? '' : inp('聯絡電話', 'data-ef="phone" inputmode="tel"', o.phone)}${o.masked.email ? '' : inp('電子信箱', 'data-ef="email" type="email" autocapitalize="off"', o.email)}</div>
      <div class="field"><span>付款方式</span>${o.remit === '已匯款' ? `<p style="margin:4px 0 0">${esc(o.payment)}<span class="small muted">（已匯款，不能修改）</span></p>` : chips('efpay', ['現金', '轉帳'], o.payment)}</div>
      <div id="efBank" ${o.payment === '轉帳' ? '' : 'hidden'}>
        <div class="grid2">${inp('收款銀行', 'data-ef="bank"', o.bank)}${o.masked.account ? '' : inp('收款帳號', 'data-ef="account" inputmode="numeric"', o.account)}</div>
        <div class="grid2"><label class="field"><span>匯款期限</span><select class="input" data-ef="period">${opts(IN_PERIODS, o.period)}</select></label>${inp('指定日期', 'data-ef="payDate" type="date"', o.payDate)}</div></div></div>
    ${o.items.map((it, i) => `<div class="card"><h3>商品 ${i + 1}</h3>
      ${inp('品名／型號 *', `data-ei="${i}" data-k="model"`, it.model)}
      <div class="grid2"><div data-efcap="${i}">${inp('容量／規格', `data-ei="${i}" data-k="capacity"`, it.capacity)}</div>${inp('顏色', `data-ei="${i}" data-k="color"`, it.color)}</div>
      <div data-efmac="${i}"></div>
      ${inp('IMEI／序號', `data-ei="${i}" data-k="serial"`, it.serial)}
      ${inp('狀況說明', `data-ei="${i}" data-k="notes"`, it.notes)}
      ${cost ? inp('收購金額（NT$）', `data-ei="${i}" data-k="price" inputmode="numeric"`, it.price) : ''}</div>`).join('')}
    <div class="card"><label class="field"><span>修改原因（選填）</span><textarea class="input" id="efReason" rows="2" placeholder="例：IMEI 打錯、客人更正電話"></textarea></label>
      <div style="display:flex;gap:8px"><button class="btn btn-ghost" id="efCancel" style="flex:1">取消</button><button class="btn btn-dark" id="efSave" style="flex:2">儲存修改</button></div>
      <p class="err" id="efErr"></p></div>`;
  $('.d-body', d).scrollTop = 0;
  o.items.forEach((it, i) => macEdit({ box: $(`[data-efmac="${i}"]`, d), capWrap: $(`[data-efcap="${i}"]`, d), capIn: $(`[data-ei="${i}"][data-k=capacity]`, d), modelIn: $(`[data-ei="${i}"][data-k=model]`, d), category: it.category, uid: 'ei' + i, net: true }));
  $$('input[name=efpay]', d).forEach(r => r.onchange = () => { $('#efBank', d).hidden = r.value !== '轉帳'; });
  $('#efCancel', d).onclick = () => intakeDrawer(o);
  $('#efSave', d).onclick = async e => {
    const btn = e.currentTarget, fields = {}, items = o.items.map(() => ({}));
    $$('[data-ef]', d).forEach(el => { fields[el.dataset.ef] = el.value.trim(); });
    const pay = $('input[name=efpay]:checked', d); if (pay) fields.payment = pay.value;
    $$('[data-ei]', d).forEach(el => { items[+el.dataset.ei][el.dataset.k] = el.value.trim(); });
    btn.disabled = true; btn.textContent = '儲存中…';
    try {
      const r = await api('intakeEdit', { id: o.id, fields, items, reason: $('#efReason', d).value.trim() }); cashData = null;
      pdfCacheClear(o.id);
      const i = intakes.findIndex(x => x.id === o.id); if (i >= 0) intakes[i] = r.intake;
      stockCache = null; rpData = null; toast('已儲存修改');
      if (location.hash === '#intake') intakePage(); // 金額改了：上方今日統計一起更新
      intakeDrawer(r.intake);
    } catch (x) { if (x.auth) return start(); $('#efErr', d).textContent = x.message; btn.disabled = false; btn.textContent = '儲存修改'; }
  };
}

/* ---------- 操作紀錄總表（完整後台・系統設定） ---------- */
let auditLogs = null, auQuery = '', auKind = '';
async function auditPage(refresh) {
  if (refresh || !auditLogs) {
    app.innerHTML = pagesNav('audit') + '<div class="spinner"></div>';
    try { auditLogs = (await api('auditList')).logs; } catch (e) { if (e.auth) return start(); app.innerHTML = pagesNav('audit') + `<div class="card empty">${esc(e.message)}</div>`; return; }
    if (refresh) toast('已更新');
  }
  app.innerHTML = `${pagesNav('audit')}
    <div class="toolbar" style="align-items:center"><input class="input" id="auQ" placeholder="搜尋 單號／經手人／內容" value="${esc(auQuery)}">
      <select class="input" id="auK" style="max-width:140px">${opts(['收購單', '維修單', '庫存', '宅配訂單', '員工帳號', '估價表', ...(P('book') ? ['內部記帳'] : [])], auKind, '全部類別')}</select></div>
    <p class="small muted" style="margin:0 0 10px">後台每一次操作（建立、修改、刪除、匯款、進度、取件、列印、登入…）都會記錄時間與經手人，也存在試算表「操作紀錄」分頁。紀錄無法從後台修改或刪除。</p>
    <div id="auTbl"></div>`;
  $('#auQ').oninput = e => { auQuery = e.target.value; drawAudit(); };
  $('#auK').onchange = e => { auKind = e.target.value; drawAudit(); };
  drawAudit();
}
function drawAudit() {
  const q = auQuery.trim().toLowerCase();
  const list = auditLogs.filter(x => (!auKind || x.kind === auKind) && (!q || qHit([x.ref, x.by, x.action, x.reason, ...x.lines].join(' '), q)));
  $('#auTbl').innerHTML = list.length ? `<table class="table"><thead><tr><th>時間</th><th>單號</th><th>動作</th><th>內容</th><th class="hide-m">經手人</th></tr></thead><tbody>
    ${list.map(x => `<tr class="${x.action === '刪除' ? 'au-del' : ''}"><td class="sub num" style="white-space:nowrap">${esc(x.at)}</td>
      <td><b class="num">${esc(x.ref)}</b><div class="sub">${esc(x.kind)}</div></td>
      <td><span class="pill ${x.action === '刪除' || x.action === '登入失敗' ? 'warn' : x.action === '修改' ? '' : 'off'}">${esc(x.action)}</span></td>
      <td class="small">${x.lines.map(t => `<div>${esc(t)}</div>`).join('')}${x.reason ? `<div class="sub">原因：${esc(x.reason)}</div>` : ''}<div class="sub show-m">${esc(x.by)}</div></td>
      <td class="sub hide-m">${esc(x.by)}</td></tr>`).join('')}</tbody></table>`
    : `<div class="card empty">${auditLogs.length ? '沒有符合的紀錄' : '還沒有任何操作紀錄'}</div>`;
}

/** 寄送紀錄（第一行是最新的） */
const mailLines = o => String(o.mailLog || '').split('\n').filter(Boolean);
function mailNote(o) {
  const l = mailLines(o).filter(x => !x.includes('匯款通知'))[0]; // 這裡只講收購單那封信
  if (!l) return '';
  const ok = l.includes('已寄送') || l.includes('排程寄送');
  return `<p class="small" style="margin:4px 0 0;color:${ok ? 'var(--ok, #1a7f37)' : 'var(--danger, #c9372c)'}">${l.includes('排程寄送') ? '✉️ 收購單約 1 分鐘內會自動寄到 ' + esc(o.email) : ok ? '✉️ 收購單已寄到 ' + esc(o.email) : '⚠️ 收購單寄送失敗，可到收購單明細重新寄送'}</p>`;
}
function mailBox(o) {
  const log = mailLines(o);
  return `<div class="card"><h3>寄送收購單給客人</h3>
    <div style="display:flex;gap:8px"><input class="input" id="mailTo" type="email" inputmode="email" autocapitalize="off" spellcheck="false" style="flex:1"
      value="${o.masked.email ? '' : esc(o.email)}" placeholder="${o.masked.email ? '留空＝寄到原本的信箱' : '客人的電子信箱'}">
      <button class="btn btn-dark btn-sm" id="mailSend">${log.length ? '重新寄送' : '寄送'}</button></div>
    <p class="small muted" style="margin:8px 0 0">寄出客戶聯（PDF 附件）。電話、帳號只顯示末碼，不含證件照片。</p>
    ${log.length ? `<ul class="small muted" style="margin:8px 0 0;padding-left:18px">${log.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div>`;
}
const fmtTime = iso => { const t = new Date(iso); return isNaN(t) ? iso : t.toLocaleString('zh-TW', { hour12: false }); };

/* ---------- 匯款（抽屜內） ---------- */
function remitBox(o) {
  return `<div class="card"><h3>匯款作業</h3>
    ${o.account && !o.masked.account ? `<div class="uid" style="margin-top:0">${esc(o.bank)}　${esc(o.account)}　戶名：${esc(o.seller)}　<button class="copy" data-copy="${esc(o.account)}">複製帳號</button></div>` : ''}
    <div class="ph-grid">${o.proofs.map(p => `<div class="ph"><img data-photo="${esc(p)}" alt="匯款截圖"></div>`).join('')}
      ${o.proofs.length < 4 ? '<label class="ph-add">＋ 匯款截圖<input type="file" accept="image/*" hidden data-proof></label>' : ''}</div>
    ${o.remit === '已匯款' ? `<dl class="kv" style="margin-top:12px"><dt>匯款時間</dt><dd>${esc(o.remitAt)}</dd><dt>帳號末五碼</dt><dd class="num">${esc(o.remitTail || '—')}</dd></dl>` : `<div style="margin-top:12px">${payFieldsHTML('', '', 'rmAt', 'rmTail')}</div>`}
    <div style="display:flex;gap:8px;margin-top:12px;align-items:center">
      ${o.remit === '已匯款' ? '<button class="btn btn-ghost btn-sm" data-remit="待匯款">改回待匯款</button>' + (o.email ? '<button class="btn btn-ghost btn-sm" data-rmmail>✉️ 寄匯款通知</button>' : '') : `<button class="btn btn-dark" data-remit="已匯款">標記已匯款 ${nt(o.total)}</button>`}
      <span class="err" id="rmErr" style="margin:0"></span></div></div>`;
}
function bindRemit(root, o, redraw) {
  $$('[data-copy]', root).forEach(b => b.onclick = () => navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('已複製'), () => {}));
  const run = async (data, msg) => {
    $('#rmErr', root).textContent = '儲存中…';
    try {
      const r = await api('intakeRemit', { id: o.id, ...data });
      const i = intakes.findIndex(x => x.id === o.id); if (i >= 0) intakes[i] = r.intake; else intakes.push(r.intake);
      toast(msg); redraw();
      if (location.hash === '#remit') drawRemitTable(); else if (location.hash === '#intake') drawIntakeTable();
    } catch (e) { if (e.auth) return start(); $('#rmErr', root).textContent = e.message; }
  };
  $$('[data-remit]', root).forEach(b => b.onclick = async () => {
    if (b.dataset.remit !== '已匯款') return run({ status: b.dataset.remit }, '已改回待匯款');
    const at = $('#rmAt', root).value.replace('T', ' '), tail = $('#rmTail', root).value.replace(/\s/g, '');
    if (!at) { $('#rmErr', root).textContent = '請填寫匯款時間'; return; }
    if (!/^\d{5}$/.test(tail)) { $('#rmErr', root).textContent = '匯出帳號末五碼請填 5 位數字'; $('#rmTail', root).focus(); return; }
    if (!(await ask(`確定已匯款 ${nt(o.total)} 給 ${o.seller}？\n\n匯款時間：${at}\n匯出帳號末五碼：${tail}\n\n${o.email ? `會自動寄匯款通知到 ${o.email}` : '客人沒有留電子信箱，不會寄通知'}`, '已匯款'))) return;
    lastPayTail(tail);
    run({ status: '已匯款', remitAt: at, remitTail: tail }, o.email ? '已標記為已匯款，通知信約 1 分鐘內寄出' : '已標記為已匯款');
  });
  const rn = $('[data-rmmail]', root);
  if (rn) rn.onclick = async () => { if (await ask(`寄匯款通知信到 ${o.email}？`, '寄出')) run({ notify: true }, '通知信約 1 分鐘內寄出'); };
  const f = $('[data-proof]', root);
  if (f) f.onchange = async () => { if (!f.files[0]) return; try { run({ proof: await resizeImage(f.files[0], 1600, 0.8) }, '已上傳匯款截圖'); } catch (e) { toast(e.message); } };
}

/* ============================== 新增收購單（三步驟） ============================== */
let dr = null, drStep = 1, drBusy = false, drDone = null;
const IN_NEW = '全新未拆封', IN_USED = '二手';
const isNewItem = it => it.cond === IN_NEW;
/** 商品名稱（全新機加註） */
const itemName = it => [it.model, it.capacity, it.color].filter(Boolean).join(' ') + (isNewItem(it) ? '（全新未拆封）' : '');
const newItem = () => ({ category: '手機', cond: IN_USED, model: '', capacity: '', color: '', serial: '', base: '', price: '', notes: '', photos: [],
  grade: '', battery: '', checks: CHECK_ITEMS.map(c => ({ k: c.k, label: c.label, r: 'ok', note: '' })), deductions: [] });
/** 收購金額 = 基本收購價 − 扣減 */
const hintText = h => `${h[0] ? money(h[0]) : 0}～${money(h[1])}`; // 外觀扣款的參考範圍
const itemPrice = it => Math.max(0, numv(it.base) - (it.deductions || []).reduce((s, d) => s + numv(d.amount), 0));

/* ---------- 檢測說明的預選句子：按一下帶入、再按一下移除，也可以自己改字（客人會看到這些文字） ---------- */
const REPORT_PRESETS = [ // 宅配檢測報告「給客戶的檢測說明」
  ['整體', [['功能正常・近全新', '整體功能正常，外觀近全新。'], ['功能正常・輕微痕跡', '整體功能正常，外觀有輕微使用痕跡。'], ['功能正常・明顯刮傷', '整體功能正常，外觀有明顯刮傷。'], ['與預約相符', '實機狀況與預約時填寫的內容相符。'], ['與預約不同', '實機狀況與預約時填寫的內容不同，報價依實機檢測結果調整。']]],
  ['外觀', [['螢幕刮傷', '螢幕有刮傷。'], ['螢幕破裂', '螢幕玻璃破裂。'], ['邊框掉漆', '邊框有刮傷、掉漆。'], ['機身凹傷', '機身有碰撞凹傷。'], ['背蓋破裂', '背蓋玻璃破裂。']]],
  ['電池', [['電池正常', '電池健康度正常。'], ['電池偏低', '電池健康度低於估價標準。'], ['需送修', '電池顯示需要維修，建議更換。']]],
  ['功能', [['顯示異常', '螢幕顯示異常（亮點、烙印或色偏）。'], ['觸控異常', '螢幕觸控異常。'], ['Face ID 失效', 'Face ID／Touch ID 無法使用。'], ['相機異常', '相機功能異常。'], ['喇叭／麥克風', '喇叭或麥克風異常。'], ['充電異常', '充電／連接埠異常。'], ['進水痕跡', '機內有進水痕跡。'], ['無法開機', '裝置無法開機，其他功能無法檢測。']]],
  ['其他', [['非原廠螢幕', '螢幕為非原廠零件。'], ['非原廠電池', '電池為非原廠零件。'], ['維修過', '裝置有拆修紀錄。'], ['帳號未登出', '裝置尚未登出 Apple 帳號，請先關閉「尋找」功能。'], ['缺配件', '配件不齊全。']]],
];
const QUOTE_PRESETS = [ // 維修「檢測後報價」的檢測結果
  ['檢測發現', [['螢幕損壞', '螢幕總成損壞，需更換螢幕。'], ['觸控失效', '螢幕觸控失效，需更換螢幕。'], ['電池老化', '電池老化，建議更換電池。'], ['電池膨脹', '電池已膨脹，請勿繼續充電使用，需更換電池。'], ['充電孔損壞', '充電孔損壞，需更換充電排線。'], ['鏡頭損壞', '鏡頭損壞，需更換鏡頭。'], ['喇叭／聽筒', '喇叭或聽筒異常，需更換零件。'], ['麥克風異常', '麥克風異常，需更換零件。'], ['背蓋破裂', '背蓋玻璃破裂，需更換背蓋。'], ['Face ID 異常', 'Face ID／Touch ID 功能異常。']]],
  ['主機板', [['充電 IC', '主機板充電 IC 損壞，需進行主機板維修。'], ['主機板短路', '主機板短路，需進行主機板維修。'], ['進水氧化', '機內有進水痕跡，零件已氧化。']]],
  ['補充說明', [['其他正常', '其他功能檢測正常。'], ['先備份', '維修前請先備份資料。'], ['資料風險', '維修過程可能造成資料遺失，無法保證資料保留。'], ['未知零件', '更換零件後，系統可能顯示「未知零件」訊息，屬正常現象。'], ['進水風險', '進水機維修後，仍可能陸續出現其他故障。'], ['需調貨', '所需零件需要調貨，到貨後會再通知您。']]],
];
/** 放在 [data-presets] 裡、同一區要有一個 textarea */
const presetHTML = (groups, text) => groups.map(([g, list]) => `<div class="ps-row"><b>${esc(g)}</b><div class="chips small-chips">${list.map(([l, t]) => `<button type="button" class="chip-btn${String(text || '').includes(t) ? ' on' : ''}" data-ps="${esc(t)}" title="${esc(t)}">${esc(l)}</button>`).join('')}</div></div>`).join('');
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-ps]'); if (!b) return;
  const ta = $('textarea', b.closest('[data-presets]')), t = b.dataset.ps, cur = ta.value;
  let v;
  if (cur.includes(t)) v = cur.replace(t, '').replace(/\n{2,}/g, '\n').replace(/^\n+/, '');
  else {
    const head = cur.replace(/[ \t]+$/, '');
    v = head + (head && !/[。！？；，、：\n.!?]$/.test(head) ? '。' : '') + t;
    if (ta.maxLength > 0 && v.length > ta.maxLength) return toast(`最多 ${ta.maxLength} 個字，請先刪掉一些內容`);
  }
  ta.value = v; ta.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('input', e => { // 自己改字時，按鈕的選取狀態跟著更新
  const box = e.target.matches && e.target.matches('[data-presets] textarea') && e.target.closest('[data-presets]');
  if (box) $$('[data-ps]', box).forEach(b => b.classList.toggle('on', e.target.value.includes(b.dataset.ps)));
});

/** 表單裡的「檢測評估」區塊（同宅配檢測報告） */
function evalBlock(it, i) {
  const bad = it.checks.filter(c => c.r === 'bad').length, na = it.checks.filter(c => c.r === 'na').length;
  const fresh = isNewItem(it);
  return `<div class="eval-box">
    <div class="eval-h">${fresh ? '全新機（未拆封）・估價' : '檢測評估'}</div>
    ${fresh ? '<p class="small muted" style="margin:0 0 8px">全新未拆封不需外觀、電池與功能檢測；請確認外盒、封膜完整，未開通。拆封或外封膜破損請改選「二手機」或加扣款。</p>' : `<div class="grid2">
      <div class="field"><span>外觀等級</span><div class="chips">${['A', 'B', 'C', 'D'].map(g => `<label class="chip"><input type="radio" name="g${i}" data-grade value="${g}" ${it.grade === g ? 'checked' : ''}><span>${g} ${GRADE_TEXT[g]}</span></label>`).join('')}</div></div>
      <div class="field"><label><span>電池健康度（%）</span><input class="input num" data-f="battery" inputmode="numeric" maxlength="3" value="${esc(it.battery)}" placeholder="例：86" aria-label="電池健康度"></label><div data-bathint></div>
        ${hasCycles(it.model) ? `<label><span>電池循環次數</span><input class="input num" data-f="cycles" inputmode="numeric" maxlength="4" value="${esc(it.cycles || '')}" placeholder="例：412" aria-label="電池循環次數"></label>` : ''}</div>
    </div>
    <details class="ck-wrap" data-ckwrap ${it._open !== false ? 'open' : ''}><summary><b>功能檢測 ${it.checks.length} 項</b><span data-cksum class="tag ${bad ? 'bad' : 'ok'}">${bad ? bad + ' 項異常' : '全部正常'}${na ? `・${na} 項未檢測` : ''}</span></summary>
      <div style="text-align:right"><button type="button" class="link" data-allok style="font-size:13px">全部設為正常</button></div>
      ${it.checks.map((c, j) => `<div class="ck-row ${c.r}">
        <div class="ck-lbl">${esc(c.label)}</div>
        <div class="seg">${['ok', 'bad', 'na'].map(r => `<button type="button" class="${c.r === r ? 'on' : ''}" data-ck="${j}" data-r="${r}">${RES[r][0]}</button>`).join('')}</div>
        <input class="input ck-note" data-cknote="${j}" value="${esc(c.note)}" placeholder="${c.k === 'water' ? '例：泡水指示貼片正常（白色）' : '說明（選填）'}">
      </div>`).join('')}
    </details>`}
    <div class="field" style="margin-top:12px"><span>估價</span>
      <div class="price-row"><span>基本收購價 *</span><input class="input num" data-f="base" inputmode="numeric" value="${esc(it.base)}" placeholder="例：13800"></div>
      ${it.deductions.map((d, j) => { const manual = d._other || (d.reason && !DEDUCT_SUGGEST.includes(d.reason)); return `<div class="price-row minus"><div class="ded-reason">
          <select class="input" data-drs="${j}"><option value="" ${!d.reason && !manual ? 'selected' : ''}>選擇扣減原因</option>
            ${DEDUCT_SUGGEST.map(s => `<option ${!manual && d.reason === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            <option value="${IN_OTHER}" ${manual ? 'selected' : ''}>其他（手動輸入）</option></select>
          <input class="input" data-dr="${j}" value="${esc(manual ? d.reason : '')}" placeholder="輸入扣減原因" ${manual ? '' : 'hidden'}></div>
        <input class="input num" data-da="${j}" inputmode="numeric" value="${esc(d.amount)}" placeholder="${d._hint ? hintText(d._hint) : '金額'}"><button type="button" class="ph-del static" data-deld="${j}" aria-label="刪除">✕</button></div>`; }).join('')}
      <button type="button" class="link" data-addd>＋ 新增扣減項目</button>
      <div class="price-row sub"><span>收購金額</span><b class="num" data-sub>NT$ ${money(itemPrice(it))}</b></div>
    </div></div>`;
}

/* ---------- 電池低於標準：輸入的電池健康度低於估價表的型號標準時，提醒並可一鍵加入扣款 ---------- */
const BAT_LOW = '電池低於標準';
let batTableP = null;
function batStdOf(it) {
  if (!inEst) { if (!batTableP) { batTableP = api('priceTable').then(r => { inEst = inEst || r; }).catch(() => {}); batTableP.then(() => { batTableP.done = true; }); } return null; }
  const rows = inEst.rows.filter(r => r.model === it.model && r.price > 0);
  const row = rows.find(r => r.capacity === it.capacity) || rows[0];
  return row ? batteryReq(row, inEst.rules) : null;
}
function batHint(it, card) {
  const box = $('[data-bathint]', card);
  if (!box) return;
  const bat = Number(it.battery), std = isNewItem(it) || !it.model || !it.battery ? null : batStdOf(it);
  if (std == null && !inEst && batTableP && !batTableP.done && it.battery) batTableP.then(() => { if (inEst && document.body.contains(card)) batHint(it, card); }); // 估價表載入後再檢查一次（只等一次）
  const has = it.deductions.some(d => d.reason === BAT_LOW || /^電池/.test(d.reason || ''));
  if (!std || !(bat > 0) || bat >= std) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="bat-low">🔋 電池 ${bat}% 低於此型號標準 ${std}%${has ? '<span>✓ 已加入扣款</span>' : '<button type="button" class="btn btn-sm" data-batadd>＋ 加入「電池低於標準」扣款</button>'}</div>`;
  const b = $('[data-batadd]', box);
  if (b) b.onclick = () => {
    const off = batteryOff(it.model);
    it.deductions.push({ reason: BAT_LOW, amount: off != null ? String(off) : '' });
    it.price = String(itemPrice(it));
    drawForm();
    if (off != null) return toast(`已加入「電池低於標準」扣 NT$ ${money(off)}`);
    $(`[data-i="${card.dataset.i}"] [data-da="${it.deductions.length - 1}"]`)?.focus({ preventScroll: true });
    toast('已加入「電池低於標準」，請填扣款金額');
  };
}

/** 收購單上的檢測評估報告（抽屜、列印、模擬共用）。compact：列印用 */
function intakeEvalHTML(o, compact) {
  const items = o.items.filter(it => (Array.isArray(it.checks) && it.checks.length) || isNewItem(it));
  if (!items.length) return '';
  return `<div class="in-eval${compact ? ' compact' : ''}"><h3 style="margin:${compact ? '14px 0 6px' : '0 0 8px'}">檢測評估報告</h3>
    ${items.map(it => {
      const bad = it.checks.filter(c => c.r === 'bad').length;
      const n = o.items.indexOf(it) + 1;
      return `<div class="rep-item">
        <div class="rep-title">${o.items.length > 1 ? n + '. ' : ''}${esc([it.model, it.capacity, it.color].filter(Boolean).join(' '))}</div>
        <div class="rep-sn">IMEI／序號：<b class="num">${esc(it.serial || '未填')}</b></div>
        ${isNewItem(it) ? '<div class="rep-tags"><span class="tag ok">全新未拆封</span><span class="tag">外盒、封膜完整，未開通</span></div>' : `<div class="rep-tags">
          ${it.grade ? `<span class="tag">外觀 ${esc(it.grade)}・${esc(GRADE_TEXT[it.grade] || '')}</span>` : ''}
          ${it.battery ? `<span class="tag">電池 ${esc(it.battery)}%</span>` : ''}
          <span class="tag ${bad ? 'bad' : 'ok'}">${bad ? bad + ' 項異常' : '功能檢測皆正常'}</span>
        </div>
        <div class="rep-checks">${it.checks.map(c => `<div class="chk ${c.r}"><span class="ico">${RES[c.r][2]}</span><span class="lbl">${esc(c.label)}${c.note ? `<small>${esc(c.note)}</small>` : ''}</span><span class="res">${RES[c.r][0]}</span></div>`).join('')}</div>`}
        ${it.price == null ? '' : `<table class="rep-price">
          <tr><td>基本收購價</td><td>NT$ ${money(it.base ?? it.price)}</td></tr>
          ${(it.deductions || []).map(d => `<tr class="minus"><td>${esc(d.reason)}</td><td>− NT$ ${money(d.amount)}</td></tr>`).join('')}
          <tr class="sub"><td>收購金額</td><td>NT$ ${money(it.price)}</td></tr></table>`}
      </div>`;
    }).join('')}</div>`;
}
const newDraft = () => ({ requestId: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random(), seller: '', phone: '', email: '', payment: '', bank: '', account: '', period: IN_PERIODS[1], payDate: '',
  items: [newItem()], idPhotos: [], noticeAt: '', verified: false, agreed: false, sellerSign: '', staffSign: '', trade: false, warehouse: lastWh() });
/** 入庫倉庫：預設永和門市，可改選總倉 */
const DEFAULT_WH = '永和門市';
const lastWh = () => DEFAULT_WH;
const saveWh = () => {};
const whChips = (name, val) => `<div class="chips">${WAREHOUSES.map(w => `<label class="chip ${whCls(w)}"><input type="radio" name="${name}" value="${w}" ${val === w ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div>`;

let inPrefill = null; // 從搜尋手機號碼帶過來
function intakeForm() {
  if (!dr || drDone) { dr = newDraft(); drStep = 1; drDone = null; }
  if (inPrefill) { if (!dr.phone) dr.phone = inPrefill.phone; if (!dr.seller && inPrefill.seller) dr.seller = inPrefill.seller; inPrefill = null; }
  drawForm();
}
window.addEventListener('beforeunload', e => { if (dr && !drDone && location.hash === '#intake/new' && (dr.seller || dr.items[0].model)) { e.preventDefault(); e.returnValue = ''; } });

function drawForm() {
  if (drDone) return drawDone();
  const keepY = window.scrollY;
  const steps = dr.trade ? ['商品與交易', '同行免證件', '確認'] : ['商品與交易', '證件核對', '確認與簽名'];
  app.innerHTML = `${pagesNav('intake/new')}
    <div class="in-wrap${drStep === 3 ? ' sign-step' : ''}">
      <div class="in-steps">${steps.map((s, i) => `<div class="${i + 1 === drStep ? 'on' : i + 1 < drStep ? 'done' : ''}"><i>${i + 1 < drStep ? '✓' : i + 1}</i>${s}</div>`).join('')}</div>
      <div id="inBody">${drStep === 1 ? stepItems() : drStep === 2 ? stepId() : stepSign()}</div>
      <div class="in-foot"><span class="err" id="inErr" style="flex:1;margin:0"></span>
        ${drStep > 1 ? '<button class="btn btn-ghost" id="inBack">上一步</button>' : '<a class="btn btn-ghost" href="#intake" id="inCancel">取消</a>'}
        <button class="btn btn-dark" id="inNext">${drStep < 3 ? '下一步' : '完成並建立收購單'}</button></div>
    </div>`;
  bindForm();
  // 同一張單、同一步驟重畫（新增扣款、換選項…）：保持原本位置；換步驟或新單才回到最上面
  const same = drawForm._dr === dr && drawForm._step === drStep;
  window.scrollTo(0, same ? keepY : 0);
  drawForm._dr = dr; drawForm._step = drStep;
}
const IN_OTHER = '__other';
/** 下拉選單；選「其他（手動輸入）」或原本的值不在清單裡時，下面出現輸入框。attr：'data-f="model"' 或 'data-k="bank"' */
function pickField(label, attr, val, options, manual, ph = '') {
  const isManual = manual || (val && !options.includes(val));
  return `<label class="field"><span>${label}</span>
    <select class="input" data-pick ${attr}>
      <option value="" ${!val && !isManual ? 'selected' : ''}>請選擇</option>
      ${options.map(o => `<option ${!isManual && val === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}
      <option value="${IN_OTHER}" ${isManual ? 'selected' : ''}>其他（手動輸入）</option>
    </select>
    ${isManual ? `<input class="input" ${attr} value="${esc(val)}" placeholder="${esc(ph || '請輸入')}" style="margin-top:6px" data-manual>` : ''}</label>`;
}
const IN_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fld = (label, key, val, extra = '') => `<label class="field"><span>${label}</span><input class="input" data-k="${key}" value="${esc(val)}" ${extra}></label>`;
function stepItems() {
  return `<div class="card"><h3>收購對象</h3>
      <div class="cond-seg">${[[false, '一般客人', '核對證件、客人簽名'], [true, '同行收購', '免拍證件、免客人簽名']].map(([v, l, s]) => `<label><input type="radio" name="buyerType" data-trade="${v ? 1 : 0}" ${!!dr.trade === v ? 'checked' : ''}><span><b>${l}</b><small>${s}</small></span></label>`).join('')}</div>
      <div class="field" data-whf style="margin:12px 0 0"><span>入庫倉庫 *</span>${whChips('inWh', dr.warehouse)}</div></div>
    <div class="card"><h3>${dr.trade ? '同行與付款' : '出售人與付款'}</h3>
      <div class="grid2">${fld(dr.trade ? '同行店家／聯絡人 *' : '出售人姓名 *', 'seller', dr.seller, `autocomplete="off" ${dr.trade ? 'placeholder="例：○○通訊 王先生"' : ''}`)}${fld('聯絡電話', 'phone', dr.phone, 'type="tel" inputmode="tel" placeholder="選填"')}</div>
      ${fld('電子信箱', 'email', dr.email, 'type="email" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="選填，填寫後收購單完成會自動寄給客人"')}
      <div class="field"><span>付款方式 *</span><div class="chips">${['現金', '轉帳'].map(p => `<label class="chip"><input type="radio" name="pay" value="${p}" ${dr.payment === p ? 'checked' : ''}><span>${p}</span></label>`).join('')}</div></div>
      ${dr.payment === '現金' && cashData && cashData.started && cashData.balance != null ? `<p class="small" style="margin:-6px 0 12px;${cashData.balance < sumDraft() ? 'color:var(--red,#e5484d)' : ''}">💵 門市收購現金剩餘 <b>${nt(cashData.balance)}</b>${cashData.balance < sumDraft() ? `，不夠支付這張的 ${nt(sumDraft())}` : ''}</p>` : ''}
      ${dr.payment === '轉帳' ? `<div class="grid2">
        ${pickField('收款銀行 *', 'data-k="bank"', dr.bank, IN_BANKS, dr._mbank, '例：700 中華郵政')}
        ${fld('收款帳號 *', 'account', dr.account, 'inputmode="numeric" autocomplete="off"')}
        <label class="field"><span>匯款期限</span><select class="input" data-k="period">${IN_PERIODS.map(p => `<option ${dr.period === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
        ${dr.period === '指定日期' ? fld('指定日期', 'payDate', dr.payDate, 'type="date"') : ''}</div>
        <p class="small muted" style="margin:0">戶名須與出售人相同</p>` : ''}
    </div>
    ${dr.items.map((it, i) => `<div class="card" data-i="${i}">
      <h3 style="display:flex;justify-content:space-between">商品 ${i + 1}${dr.items.length > 1 ? `<button class="link" data-del-item="${i}" style="font-size:13px">移除</button>` : ''}</h3>
      <div class="cond-seg">${[[IN_USED, '二手機', '需檢測外觀、電池、功能'], [IN_NEW, '全新機（未拆封）', '免檢測，只填收購價']].map(([v, l, s]) => `<label><input type="radio" name="cond${i}" data-cond value="${v}" ${(it.cond || IN_USED) === v ? 'checked' : ''}><span><b>${l}</b><small>${s}</small></span></label>`).join('')}</div>
      <button type="button" class="btn ${it.model ? 'btn-ghost' : 'btn-dark'} btn-block est-open" data-est>🧮 用估價表填寫（同線上估價）${it._est ? `<small>已帶入：${esc(it._est)}</small>` : ''}</button>
      <div class="chips" style="margin-bottom:10px">${Object.keys(IN_CATS).map(c => `<label class="chip"><input type="radio" name="cat${i}" data-cat value="${c}" ${it.category === c ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div>
      <div class="grid2">
        ${IN_CATS[it.category].length ? pickField('品名／型號 *', 'data-f="model"', it.model, IN_CATS[it.category], it._m && it._m.model, '輸入完整型號') : `<label class="field"><span>品名／型號 *</span><input class="input" data-f="model" value="${esc(it.model)}" placeholder="例：Switch 主機、相機"></label>`}
        ${it.category === '平板' ? pickField('容量', 'data-f="capgb"', splitNet(it.capacity).gb, IN_CAPS, it._m && it._m.capgb)
          : it.category === '筆電' ? '' : pickField('容量／規格', 'data-f="capacity"', it.capacity, IN_CAPS, it._m && it._m.capacity)}
        ${pickField('顏色', 'data-f="color"', it.color, it.category === '手機' || it.category === '平板' || it.category === '筆電' ? colorsFor(it.model) : IN_COLORS, it._m && it._m.color)}
      </div>
      <div data-macbox></div>
      <div class="field" data-boxf><span>原盒 *</span><div class="chips">${['有', '無'].map(v => `<label class="chip"><input type="radio" name="box${i}" data-box value="${v}" ${it.box === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
      ${it.category === '平板' ? `<div class="field" data-netf><span>網路版本 *</span><div class="chips">${IN_NETS.map(([v, l]) => `<label class="chip"><input type="radio" name="net${i}" data-net value="${v}" ${splitNet(it.capacity).net === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>` : ''}
      <div class="field"><span style="display:flex;justify-content:space-between;align-items:center">IMEI／序號
        <button type="button" class="link" style="font-size:15px;padding:6px 0" data-scan>📷 掃描自動辨識</button></span>
        <input class="input num" data-f="serial" value="${esc(it.serial)}" autocomplete="off" spellcheck="false" aria-label="IMEI／序號"></div>
      <div class="field"><span>檢測說明／狀況、配件 <small class="muted" style="font-weight:400">按一下帶入，再按一下移除；也可以自己改</small></span>
        ${IN_NOTES.map(([g, list]) => `<div class="ps-row"><b>${g}</b><div class="chips small-chips">${list.map(n => `<button type="button" class="chip-btn${noteList(it.notes).includes(n) ? ' on' : ''}" data-note="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>`).join('')}
        <textarea class="input" data-f="notes" maxlength="400" aria-label="檢測說明／狀況、配件" placeholder="可自行補充">${esc(it.notes)}</textarea></div>
      ${evalBlock(it, i)}
      <div class="field" data-phf><span>${isNewItem(it) ? '外盒照片 *（拍外盒、封膜，最多 8 張）' : '外觀照片 *（最多 8 張）'}</span>
        <div class="ph-grid">${it.photos.map((p, j) => `<div class="ph"><img src="${p}" alt="商品照片"><button class="ph-del" data-delph="${j}" aria-label="刪除">✕</button></div>`).join('')}
          ${it.photos.length < 8 ? `<label class="ph-add">📷 拍照<input type="file" accept="image/*" capture="environment" hidden data-photo-add></label>
          <label class="ph-add">＋ 相簿<input type="file" accept="image/*" multiple hidden data-photo-add></label>` : ''}</div></div>
    </div>`).join('')}
    <datalist id="dedList">${DEDUCT_SUGGEST.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <button class="btn btn-ghost btn-block" id="addItem">＋ 再加一件商品</button>
    ${P('view_cost') ? `<div class="rep-total" style="margin-top:14px"><span>合計</span><b id="inTotal">NT$ ${money(sumDraft())}</b></div>` : ''}`;
}
const sumDraft = () => dr.items.reduce((t, it) => t + (Number(it.price) || 0), 0);
function stepId() {
  return `<div class="card"><h3>證件照片個資蒐集告知</h3>
      <p class="small muted" style="margin:0 0 8px">請出售人閱讀後勾選確認，再拍攝證件。</p>
      <dl class="kv notice-kv">${IN_NOTICE.map(([h, b]) => `<dt>${esc(h)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
      <label class="check must ${dr.noticeAt ? 'done' : ''}"><input type="checkbox" id="noticeOk" ${dr.noticeAt ? 'checked' : ''}> 出售人已閱讀並了解上述告知</label>
    </div>
    <div class="card"><h3>證件照片（正面、反面）</h3>
      <p class="small muted" style="margin:0 0 8px">會自動加上「僅限收購使用」與日期浮水印</p>
      <div class="id-slots">${['正面', '反面'].map((l, j) => `<div class="id-slot"><b>${l}</b>
        ${dr.idPhotos[j] ? `<div class="ph"><img src="${dr.idPhotos[j]}" alt="證件${l}"><button class="ph-del" data-delid="${j}" aria-label="刪除">✕</button></div>`
          : `<label class="ph-add ${dr.noticeAt ? '' : 'disabled'}">📷 拍${l}<input type="file" accept="image/*" capture="environment" hidden data-id-slot="${j}" ${dr.noticeAt ? '' : 'disabled'}></label>`}</div>`).join('')}</div>
      <label class="check must ${dr.verified ? 'done' : ''}" style="margin-top:12px"><input type="checkbox" id="verifiedOk" ${dr.verified ? 'checked' : ''}> 我已當面核對出售人證件與本人相符 *</label>
    </div>`;
}
function stepSign() {
  return `<div class="card"><h3>核對內容</h3><dl class="kv">
      <dt>${dr.trade ? '同行' : '出售人'}</dt><dd>${dr.trade ? '<span class="pill">同行收購</span> ' : ''}${esc(dr.seller)}${dr.phone ? '　' + esc(dr.phone) : ''}</dd>
      ${dr.email ? `<dt>寄送收購單</dt><dd>${esc(dr.email)}</dd>` : ''}
      <dt>付款</dt><dd>${esc(dr.payment)}${dr.payment === '轉帳' ? `　${esc(dr.bank)} ${esc(dr.account)}（${esc(dr.period === '指定日期' ? dr.payDate : dr.period)}）` : ''}</dd>
      ${dr.items.map((it, i) => { const bad = it.checks.filter(c => c.r === 'bad'); return `<dt>商品 ${i + 1}</dt><dd>${esc(itemName(it))}${it.serial ? `<br><span class="small muted">${esc(it.serial)}</span>` : ''}<span class="num" style="float:right">NT$ ${money(it.price)}</span>
        <div class="small muted" style="margin-top:2px">${[...(it.box ? ['原盒：' + it.box] : []), ...(isNewItem(it) ? ['全新未拆封'] : [it.grade && '外觀 ' + it.grade + ' ' + GRADE_TEXT[it.grade], it.battery && '電池 ' + it.battery + '%', bad.length ? '異常：' + bad.map(c => c.label).join('、') : '功能檢測皆正常']), it.deductions.filter(d => numv(d.amount)).map(d => `${d.reason} −${money(d.amount)}`).join('、')].filter(Boolean).map(esc).join('｜')}</div></dd>`; }).join('')}
      <dt>合計</dt><dd class="num"><b style="font-size:18px">NT$ ${money(sumDraft())}</b></dd></dl></div>
    ${dr.trade ? `<div class="card"><h3>同行收購確認</h3><p class="small muted" style="margin:0 0 10px">同行收購免核對證件、免出售人簽名，收購單會標示「同行」。</p>
      <label class="check must ${dr.agreed ? 'done' : ''}"><input type="checkbox" id="agreeOk" ${dr.agreed ? 'checked' : ''}> 已與同行核對商品、金額與付款方式 *</label>
      <p class="small muted" style="margin:10px 0 0">經手人：<b style="color:var(--ink)">${esc(me.name)}</b></p></div>` : `<div class="card"><h3>二手商品收購條款</h3><ol class="terms-ol">${IN_TERMS.map(([h, b]) => `<li><b>${esc(h)}</b>${esc(b)}</li>`).join('')}</ol>
      <label class="check must ${dr.agreed ? 'done' : ''}"><input type="checkbox" id="agreeOk" ${dr.agreed ? 'checked' : ''}> 雙方已核對商品、金額與付款方式，同意上述條款，並以電子方式簽署 *</label></div>
    <div class="card"><h3>簽名</h3><div>
      <div><div style="display:flex;justify-content:space-between;align-items:center"><b>出售人簽名（請出售人在框內簽名）</b><button type="button" class="link" data-clear="sellerSign" style="font-size:14px">清除重簽</button></div>
        <div class="sig-wrap"><canvas class="sig-pad sig-big" data-sig="sellerSign" width="1200" height="480"></canvas><div class="sig-scroll" aria-hidden="true"></div></div></div>
      <p class="small muted" style="margin:10px 0 0">經手人：<b style="color:var(--ink)">${esc(me.name)}</b></p></div>`}`;
}

function bindForm() {
  const body = $('#inBody'), err = (m, el) => {
    $('#inErr').textContent = m || '';
    if (!m || el === false) return;
    toast('⚠️ ' + m); // 底部小字在平板上不明顯：跳提示，並捲到要補的欄位
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('need-fix'); void el.offsetWidth; el.classList.add('need-fix'); }
  };
  $$('[data-k]:not([data-pick])', body).forEach(el => el.oninput = el.onchange = () => { dr[el.dataset.k] = el.value; if (el.dataset.k === 'period') drawForm(); });
  $$('select[data-pick][data-k]', body).forEach(el => el.onchange = () => {
    const k = el.dataset.k, other = el.value === IN_OTHER;
    dr['_m' + k] = other; dr[k] = other ? '' : el.value; drawForm();
    if (other) $(`input[data-k="${k}"][data-manual]`)?.focus();
  });
  $$('input[name=pay]', body).forEach(r => r.onchange = () => { dr.payment = r.value; drawForm(); if (r.value === '現金' && canCash() && !cashData) loadCash().then(() => { if (dr && dr.payment === '現金') drawForm(); }).catch(() => {}); });
  $$('input[name=inWh]', body).forEach(r => r.onchange = () => { dr.warehouse = r.value; saveWh(r.value); err(); });
  $$('[data-i]', body).forEach(card => {
    const it = dr.items[+card.dataset.i];
    $$('input[data-box]', card).forEach(r => r.onchange = () => { it.box = r.value; err(); });
    $$('select[data-pick][data-f]', card).forEach(el => el.onchange = () => {
      const f = el.dataset.f, other = el.value === IN_OTHER;
      it._m = it._m || {}; it._m[f] = other; it[f] = other ? '' : el.value;
      if (f === 'capgb') it.capacity = joinNet(it.capgb, splitNet(it.capacity).net);
      if (f === 'model' && it.category === '筆電') macModel(it);
      if (other) { drawForm(); $(`[data-i="${card.dataset.i}"] input[data-f="${f}"][data-manual]`)?.focus(); }
      else if (f === 'model') drawForm(); // 換型號：顏色選項跟著換
    });
    const updPrice = () => {
      it.price = String(itemPrice(it));
      $('[data-sub]', card).textContent = 'NT$ ' + money(it.price);
      if ($('#inTotal')) $('#inTotal').textContent = 'NT$ ' + money(sumDraft());
    };
    $$('[data-net]', card).forEach(r => r.onchange = () => { it.capacity = joinNet(splitNet(it.capacity).gb, r.value); err(); });
    $$('[data-f]:not(select)', card).forEach(el => el.oninput = () => { it[el.dataset.f] = el.value; if (el.dataset.f === 'capgb') it.capacity = joinNet(el.value.trim(), splitNet(it.capacity).net); if (el.dataset.f === 'base') updPrice(); if (el.dataset.f === 'battery') batHint(it, card); });
    batHint(it, card);
    macBox($('[data-macbox]', card), it, card.dataset.i);
    $$('[data-grade]', card).forEach(r => r.onchange = () => { it.grade = r.value; });
    const ckSum = () => {
      const bad = it.checks.filter(c => c.r === 'bad').length, na = it.checks.filter(c => c.r === 'na').length, s = $('[data-cksum]', card);
      s.className = 'tag ' + (bad ? 'bad' : 'ok'); s.textContent = (bad ? bad + ' 項異常' : '全部正常') + (na ? `・${na} 項未檢測` : '');
    };
    $$('[data-ck]', card).forEach(b => b.onclick = () => {
      const c = it.checks[+b.dataset.ck];
      c.r = b.dataset.r;
      const idx = it.deductions.findIndex(d => d._auto === c.k);
      if (c.r === 'bad' && idx < 0) { // 異常：自動加一筆扣款，金額由人員填
        it.deductions.push({ reason: CHECK_DEDUCT[c.k] || c.label + '異常', amount: '', _auto: c.k });
        it.price = String(itemPrice(it)); drawForm();
        $(`[data-i="${card.dataset.i}"] [data-da="${it.deductions.length - 1}"]`)?.focus({ preventScroll: true });
        return;
      }
      if (c.r !== 'bad' && idx >= 0) { it.deductions.splice(idx, 1); it.price = String(itemPrice(it)); drawForm(); return; }
      const row = b.closest('.ck-row'); row.className = 'ck-row ' + b.dataset.r; $$('button', row).forEach(x => x.classList.toggle('on', x === b));
      ckSum();
    });
    $$('[data-cknote]', card).forEach(el => el.oninput = () => { it.checks[+el.dataset.cknote].note = el.value; });
    if ($('[data-allok]', card)) $('[data-allok]', card).onclick = () => { it.checks.forEach(c => { c.r = 'ok'; }); it.deductions = it.deductions.filter(d => !d._auto); it.price = String(itemPrice(it)); it._open = true; drawForm(); };
    if ($('[data-ckwrap]', card)) $('[data-ckwrap]', card).ontoggle = e => { it._open = e.target.open; };
    $$('[data-dr]', card).forEach(el => el.oninput = () => { it.deductions[+el.dataset.dr].reason = el.value; });
    $$('[data-drs]', card).forEach(el => el.onchange = () => {
      const d = it.deductions[+el.dataset.drs], inp = el.parentElement.querySelector('[data-dr]');
      d._other = el.value === IN_OTHER;
      d.reason = d._other ? inp.value.trim() : el.value;
      inp.hidden = !d._other;
      if (d._other) inp.focus({ preventScroll: true });
      else el.closest('.price-row').querySelector('[data-da]').focus({ preventScroll: true }); // 選好原因 → 直接填金額
    });
    $$('[data-da]', card).forEach(el => el.oninput = () => { it.deductions[+el.dataset.da].amount = el.value; updPrice(); });
    $('[data-addd]', card).onclick = () => { it.deductions.push({ reason: '', amount: '' }); drawForm(); $$(`[data-i="${card.dataset.i}"] [data-drs]`).pop()?.focus({ preventScroll: true }); };
    $$('[data-deld]', card).forEach(b => b.onclick = () => { it.deductions.splice(+b.dataset.deld, 1); it.price = String(itemPrice(it)); drawForm(); });
    $$('[data-cond]', card).forEach(r => r.onchange = () => {
      it.cond = r.value;
      if (isNewItem(it)) { it.grade = 'A'; it.battery = ''; it.checks.forEach(c => { c.r = 'na'; c.note = ''; }); it.deductions = it.deductions.filter(d => !d._auto); }
      else { it.grade = ''; it.checks.forEach(c => { c.r = 'ok'; }); }
      drawForm();
    });
    $$('[data-cat]', card).forEach(r => r.onchange = () => { it.category = r.value; it.model = ''; it.capacity = ''; it._m = {}; drawForm(); });
    const noteIn = $('[data-f=notes]', card), noteOn = () => $$('[data-note]', card).forEach(b => b.classList.toggle('on', noteList(noteIn.value).includes(b.dataset.note)));
    $$('[data-note]', card).forEach(b => b.onclick = () => {
      const n = b.dataset.note, cur = noteList(noteIn.value), next = (cur.includes(n) ? cur.filter(x => x !== n) : [...cur, n]).join('、');
      if (next.length > 400) return toast('最多 400 個字，請先刪掉一些內容');
      noteIn.value = next; noteIn.dispatchEvent(new Event('input', { bubbles: true })); // 走原本的輸入流程（存草稿）
    });
    noteIn.addEventListener('input', noteOn);
    $$('[data-delph]', card).forEach(b => b.onclick = () => { it.photos.splice(+b.dataset.delph, 1); drawForm(); });
    $$('[data-photo-add]', card).forEach(inp => inp.onchange = async () => {
      const files = [...inp.files].slice(0, 8 - it.photos.length);
      err('處理照片中…', false);
      for (const f of files) { try { const u = await resizeImage(f, 1280, 0.8); it.photos.push(u); stagePhoto(u); } catch (e) { toast(e.message); } }
      err(); drawForm();
    });
    const scan = $('[data-scan]', card);
    if (scan) scan.onclick = () => scanDevice(it);
    $('[data-est]', card).onclick = () => estPick(it);
  });
  $$('[data-del-item]', body).forEach(b => b.onclick = async () => { if (await ask(`移除商品 ${+b.dataset.delItem + 1}？`, '移除')) { dr.items.splice(+b.dataset.delItem, 1); drawForm(); } });
  if ($('#addItem')) $('#addItem').onclick = () => { dr.items.push(newItem()); drawForm(); setTimeout(() => $$('[data-i]').pop()?.scrollIntoView({ behavior: 'smooth' }), 50); };
  if ($('#noticeOk')) $('#noticeOk').onchange = e => { dr.noticeAt = e.target.checked ? new Date().toISOString() : ''; if (!e.target.checked) dr.idPhotos = []; drawForm(); };
  if ($('#verifiedOk')) $('#verifiedOk').onchange = e => { dr.verified = e.target.checked; };
  $$('[data-delid]', body).forEach(b => b.onclick = () => { dr.idPhotos[+b.dataset.delid] = ''; drawForm(); });
  $$('[data-id-slot]', body).forEach(inp => inp.onchange = async () => { // 正面＝第 1 張、反面＝第 2 張
    try { const u = await watermarkImage(inp.files[0], 1400); dr.idPhotos[+inp.dataset.idSlot] = u; stagePhoto(u); } catch (e) { toast(e.message); } drawForm();
  });
  if ($('#agreeOk')) $('#agreeOk').onchange = e => { dr.agreed = e.target.checked; };
  $$('[data-sig]', body).forEach(c => sigPad(c, dr[c.dataset.sig], url => { dr[c.dataset.sig] = url; }));
  $$('[data-clear]', body).forEach(b => b.onclick = () => { dr[b.dataset.clear] = ''; drawForm(); });
  if ($('#inBack')) $('#inBack').onclick = () => { drStep = dr.trade && drStep === 3 ? 1 : drStep - 1; drawForm(); };
  $$('[data-trade]', body).forEach(r => r.onchange = () => { dr.trade = r.dataset.trade === '1'; if (dr.trade) { dr.idPhotos = []; dr.verified = false; dr.noticeAt = ''; dr.sellerSign = ''; } drawForm(); });
  $('#inNext').onclick = () => nextStep(err);
}

function nextStep(err) {
  if (drStep === 1) {
    const at = sel => $(sel)?.closest('.field, .card') || $(sel);
    if (!WAREHOUSES.includes(dr.warehouse)) return err('請選擇入庫倉庫（總倉或永和門市）', at('[data-whf]'));
    if (!dr.seller.trim()) return err('請填寫出售人姓名', at('[data-k=seller]'));
    dr.email = (dr.email || '').trim();
    if (dr.email && !IN_EMAIL_RE.test(dr.email)) return err('電子信箱格式不正確，不寄送請留空', at('[data-k=email]'));
    if (!dr.payment) return err('請選擇付款方式', at('input[name=pay]'));
    if (dr.payment === '轉帳') {
      if (!dr.bank.trim()) return err('請填寫收款銀行', at('[data-k=bank]'));
      if (!/^\d{6,24}$/.test(dr.account.replace(/[\s-]/g, ''))) return err('收款帳號請輸入 6–24 位數字', at('[data-k=account]'));
      if (dr.period === '指定日期' && !dr.payDate) return err('請選擇指定匯款日期', at('[data-k=payDate]'));
    }
    for (let i = 0; i < dr.items.length; i++) {
      const it = dr.items[i], c = `[data-i="${i}"] `;
      if (!it.model.trim()) return err(`請填寫商品 ${i + 1} 的品名／型號`, at(c + '[data-f=model]'));
      if (it.category === '平板' && !splitNet(it.capacity).net) return err(`請選擇商品 ${i + 1} 的網路版本（Wi-Fi 或 LTE）`, at(c + '[data-netf]'));
      if (!it.box) return err(`請選擇商品 ${i + 1} 有沒有原盒`, at(c + '[data-boxf]'));
      it.price = String(itemPrice(it));
      if (!(numv(it.base) > 0)) return err(`請填寫商品 ${i + 1} 的基本收購價`, at(c + '[data-f=base]'));
      if (it.deductions.some(d => numv(d.amount) > 0 && !d.reason.trim())) return err(`請填寫商品 ${i + 1} 的扣減原因`, at(c + '[data-f=base]'));
      const noAmt = it.deductions.find(d => d.reason.trim() && String(d.amount).trim() === '');
      if (noAmt) return err(`請填寫商品 ${i + 1}「${noAmt.reason}」的扣款金額（不扣款請填 0）`, at(c + '[data-f=base]'));
      if (!(Number(it.price) > 0)) return err(`商品 ${i + 1} 扣減後的收購金額需大於 0`, at(c + '[data-f=base]'));
      if (!it.photos.length) return err(`請拍攝商品 ${i + 1} 的${isNewItem(it) ? '外盒' : '外觀'}照片`, $(c + '[data-phf]'));
    }
  }
  if (drStep === 2 && !dr.verified) return err('請勾選「已當面核對出售人證件」', $('#verifiedOk')?.closest('label, .card'));
  if (drStep < 3) { drStep = dr.trade ? 3 : drStep + 1; return drawForm(); } // 同行收購跳過證件步驟
  if (!dr.agreed) return err(dr.trade ? '請勾選已核對商品、金額與付款方式' : '請勾選同意條款與電子簽署');
  if (!dr.trade && !dr.sellerSign) return err('請出售人完成簽名');
  submitIntake(err);
}
async function submitIntake(err) {
  if (drBusy) return;
  drBusy = true;
  const btn = $('#inNext'); btn.disabled = true; btn.textContent = '上傳中，請勿關閉…';
  try {
    const items = dr.items.map(({ _m, _est, _estSel, _open, ...it }) => ({ ...it, deductions: (it.deductions || []).map(({ _other, _auto, _hint, ...d }) => d) }));
    for (const it of items) it.photos = await stagedList(it.photos); // 已在背景上傳的照片只送代號
    const ids = dr.trade ? [] : [dr.idPhotos[0], dr.idPhotos[1]].filter(Boolean);
    dr.sellerSign = await trimSign(dr.sellerSign); if (dr.staffSign) dr.staffSign = await trimSign(dr.staffSign);
    const r = await api('intakeCreate', { ...dr, items, idPhotos: await stagedList(ids), account: dr.account.replace(/[\s-]/g, '') });
    drDone = r.intake;
    drDone._local = { items: dr.items.map(it => it.photos), ids, sellerSign: dr.sellerSign, staffSign: dr.staffSign };
    intakes.unshift(r.intake);
    stockCache = null; cashData = null;
    drawForm();
  } catch (e) {
    if (e.auth) return start();
    err(e.message); btn.disabled = false; btn.textContent = '完成並建立收購單';
  } finally { drBusy = false; }
}
function drawDone() {
  const o = drDone;
  getPdf('intakePdf', { id: o.id, kind: 'customer' }).catch(() => {}); // 預先產生客戶聯
  // 剛建立的單：照片直接用本機的，不必再下載
  o.items.forEach((it, i) => it.photos.forEach((id, j) => { if (o._local.items[i]?.[j]) photoCache[id] = o._local.items[i][j]; }));
  o.idPhotos.forEach((id, j) => { if (o._local.ids[j]) photoCache[id] = o._local.ids[j]; });
  photoCache[o.sellerSign] = o._local.sellerSign;
  app.innerHTML = `${pagesNav('intake/new')}<div class="card staff-login rise" style="text-align:center">
    <div style="font-size:44px">✅</div><h2 class="card-title">收購單已建立</h2>
    <p class="num" style="font-size:22px;margin:6px 0">${esc(o.id)}</p>
    <p class="muted">${esc(o.seller)}・${o.items.length} 件${o.total != null ? `・NT$ ${money(o.total)}` : ''}${o.payment === '轉帳' ? '・待匯款' : '・現金'}</p>
    ${mailNote(o)}
    <div style="display:grid;gap:10px;margin-top:18px">
      <button class="btn btn-dark btn-block" data-rc="customer">列印／存 PDF 客戶聯（交給出售人）</button>
      <button class="btn btn-ghost btn-block" data-rc="shop">列印門市存聯</button>
      <button class="btn btn-ghost btn-block" id="nextOne">＋ 下一位客人</button>
      <a class="btn btn-ghost btn-block" href="#intake">回收購單列表</a></div></div>`;
  $$('[data-rc]').forEach(b => b.onclick = () => showReceipt(o, b.dataset.rc));
  $('#nextOne').onclick = () => { dr = null; intakeForm(); };
}

/* ---------- 簽名板 ---------- */
function sigPad(canvas, existing, onChange) {
  const g = canvas.getContext('2d');
  if (canvas.classList.contains('sig-big')) { // 平板簽名：畫布解析度跟著實際顯示大小，筆跡不變形
    const r = canvas.getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1);
    if (r.width > 0) { canvas.width = Math.round(r.width * k); canvas.height = Math.round(r.height * k); }
  }
  g.lineWidth = Math.max(3.2, canvas.width / (canvas.classList.contains('so-pad') ? 95 : 190)); /* 訂購單簽名框大，印到紙上會縮小，筆畫要粗一點 */ g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111';
  if (existing) { const img = new Image(); img.onload = () => g.drawImage(img, 0, 0); img.src = existing; }
  let drawing = false, last = null, inked = !!existing;
  const pos = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height]; };
  const unselect = () => { try { window.getSelection().removeAllRanges(); } catch (x) {} };
  const stop = e => { if (e.cancelable) e.preventDefault(); };
  // iPad／手機：按住或手指滑動時不要選取文字、不要跳出放大鏡或選單
  canvas.addEventListener('touchstart', stop, { passive: false });
  canvas.addEventListener('touchmove', stop, { passive: false });
  canvas.oncontextmenu = canvas.onselectstart = stop;
  canvas.onpointerdown = e => { drawing = true; last = pos(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); document.body.classList.add('signing'); unselect(); };
  canvas.onpointermove = e => {
    if (!drawing) return;
    const p = pos(e);
    g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke();
    last = p; inked = true;
  };
  canvas.onpointerup = canvas.onpointercancel = () => { if (drawing && inked) onChange(canvas.toDataURL('image/png')); drawing = false; document.body.classList.remove('signing'); unselect(); };
}

/* ---------- 拍照辨識 IMEI／型號 ---------- */
/* ---------- 用估價表填寫（和網站「線上估價」相同的選法） ---------- */
let inEst = null;
const EST_CAT_MAP = { iPhone: '手機', iPad: '平板', Mac: '筆電' };
const EST_ISSUE_CHECK = [[/螢幕|顯示|觸控/, 'display'], [/相機|鏡頭/, 'camera'], [/按鍵|按鈕/, 'buttons'], [/水/, 'water'], [/Face ?ID|Touch ?ID/i, 'faceid'],
  [/喇叭|麥克風|聲音/, 'audio'], [/充電|連接埠/, 'charge'], [/訊號|網路/, 'signal'], [/維修|非原廠/, 'repair'], [/帳號|尋找|鎖/, 'lock'], [/背蓋/, 'back'], [/邊框|機身|轉軸/, 'body']];
async function estPick(it) {
  const w = document.createElement('div');
  w.className = 'ask-wrap';
  w.innerHTML = '<div class="ask-box est-box"><div class="spinner"></div></div>';
  document.body.appendChild(w);
  const box = $('.est-box', w);
  if (!inEst) {
    try { inEst = await api('priceTable'); } catch (e) { box.innerHTML = `<p>估價表載入失敗：${esc(e.message)}</p><div class="ask-btns"><button class="btn btn-ghost" data-x>關閉</button></div>`; $('[data-x]', w).onclick = () => w.remove(); return; }
  }
  const { rows, rules } = inEst;
  if (!rows.length) { box.innerHTML = '<p>估價表還沒有資料，請到「完整後台 → 估價表」填寫。</p><div class="ask-btns"><button class="btn btn-ghost" data-x>關閉</button></div>'; $('[data-x]', w).onclick = () => w.remove(); return; }
  const sel = it._estSel || { category: '', cond: '', model: '', capacity: '', appearance: '', battery: '', issues: [], missing: [] };
  const draw = () => {
    const keepY = box.scrollTop;
    const cats = [...new Set(rows.map(r => r.category))];
    if (!cats.includes(sel.category)) sel.category = cats[0];
    const inCat = rows.filter(r => r.category === sel.category);
    const hasNew = inCat.some(r => r.newPrice > 0), hasUsed = inCat.some(r => r.price > 0);
    if (!hasNew) sel.cond = '二手'; else if (!hasUsed) sel.cond = '全新未拆封'; else if (!sel.cond) sel.cond = '二手';
    const isNew = sel.cond === '全新未拆封';
    const pool = inCat.filter(r => isNew ? r.newPrice > 0 : r.price > 0);
    const models = [...new Set(pool.map(r => r.model))];
    if (!models.includes(sel.model)) { sel.model = ''; sel.capacity = ''; }
    const caps = pool.filter(r => r.model === sel.model);
    if (caps.length === 1) sel.capacity = caps[0].capacity;
    if (!caps.some(r => r.capacity === sel.capacity)) sel.capacity = '';
    const row = caps.find(r => r.capacity === sel.capacity);
    const detail = !isNew && ['iPhone', 'iPad', 'Mac'].includes(sel.category);
    const req = row ? batteryReq(row, rules) : 0;
    const accList = row && detail ? accItemsFor(row, rules) : [];
    sel.missing = sel.missing.filter(l => accList.some(a => a.label === l));
    if (detail && !sel.appearance && rules.appearance[0]) sel.appearance = rules.appearance[0].label;
    if (noBattery(sel.model)) sel.battery = ''; else if (detail && !sel.battery && rules.battery[0]) sel.battery = rules.battery[0].label;
    sel.issues = sel.issues.filter(l => issuesFor(sel.model, rules).some(x => x.label === l)); // 換型號時去掉不適用的項目
    const plan = row ? estPlan(row, sel, rules, req, accList, isNew, detail) : null;
    const chips = (key, list, multi, okLabel) => `<div class="chips">${(okLabel ? [okLabel, ...list] : list).map(l => `<label class="chip"><input type="${multi ? 'checkbox' : 'radio'}" name="ie_${key}" value="${esc(l)}" ${multi ? ((l === okLabel ? !sel[key].length : sel[key].includes(l)) ? 'checked' : '') : (sel[key] === l ? 'checked' : '')}><span>${esc(l)}</span></label>`).join('')}</div>`;
    box.innerHTML = `<h3 style="margin:0 0 12px">用估價表填寫</h3>
      ${cats.length > 1 ? `<div class="field"><span>類別</span>${chips('category', cats)}</div>` : ''}
      ${hasNew && hasUsed ? `<div class="field"><span>商品狀態</span>${chips('cond', ['二手', '全新未拆封'])}</div>` : ''}
      <label class="field"><span>型號</span><select class="input" id="ieModel"><option value="">請選擇型號</option>${models.map(m => `<option ${sel.model === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
      ${sel.model && caps.length > 1 ? `<div class="field"><span>${sel.category === 'Mac' ? '年份／晶片' : sel.category === 'iPad' ? '容量／網路' : '容量／規格'}</span>${chips('capacity', caps.map(r => r.capacity))}</div>` : ''}
      ${row && detail ? `<div class="field"><span>外觀</span>${chips('appearance', rules.appearance.map(x => x.label))}</div>
        ${noBattery(sel.model) ? '' : `<div class="field"><span>電池健康度 <small class="muted" style="font-weight:400">${req ? `標準 ${req}% 以上` : '此型號不看電池'}</small></span>${chips('battery', rules.battery.map(x => x.label))}</div>`}
        ${accList.length ? `<div class="field"><span>盒子與配件</span>${chips('missing', accList.map(a => a.label), true, '盒子配件都有')}</div>` : ''}
        <div class="field"><span>功能狀況（可複選）</span>${chips('issues', issuesFor(sel.model, rules).map(x => x.label), true, '功能都正常')}</div>` : ''}
      <div class="est-foot">${plan ? `<table class="rep-price">
          <tr><td>基本收購價${isNew ? '（全新）' : ''}</td><td>NT$ ${money(plan.base)}</td></tr>
          ${plan.deductions.map(d => `<tr class="minus"><td>${esc(d.reason)}</td><td>${d.hint ? `店員填（參考 ${hintText(d.hint)}）` : d.amount === '' ? '需實際檢測' : '− NT$ ' + money(d.amount)}</td></tr>`).join('')}
          <tr class="sub"><td>收購金額${plan.deductions.some(d => d.hint) ? '（還沒扣外觀）' : ''}</td><td>NT$ ${money(Math.max(0, plan.base - plan.deductions.reduce((s, d) => s + numv(d.amount), 0)))}</td></tr></table>
        ${plan.inspect ? '<p class="small" style="color:#8a5300;margin:8px 0 0">⚠ 有需檢測的故障，扣款金額請依實際狀況填寫</p>' : ''}` : `<p class="small muted">${sel.model ? '請選擇規格' : '選擇型號後顯示價格'}</p>`}
      <div class="ask-btns" style="margin-top:12px"><button class="btn btn-ghost" data-x>取消</button><button class="btn btn-dark" data-ok ${plan ? '' : 'disabled'}>帶入此商品</button></div></div>`;
    box.scrollTop = keepY; // 點選項後保持原本捲動位置（不要跳回最上面）
    $('[data-x]', box).onclick = () => w.remove();
    $('#ieModel', box).onchange = e => { sel.model = e.target.value; sel.capacity = ''; draw(); };
    ['category', 'cond', 'capacity', 'appearance', 'battery'].forEach(k => $$(`input[name=ie_${k}]`, box).forEach(r => r.onchange = () => {
      sel[k] = r.value;
      if (k === 'category') { sel.model = ''; sel.cond = ''; sel.appearance = ''; sel.battery = ''; }
      if (k === 'cond') sel.model = '';
      draw();
    }));
    [['issues', '功能都正常'], ['missing', '盒子配件都有']].forEach(([key, ok]) => $$(`input[name=ie_${key}]`, box).forEach(c => c.onchange = () => {
      sel[key] = c.value === ok ? [] : $$(`input[name=ie_${key}]:checked`, box).map(x => x.value).filter(v => v !== ok);
      draw();
    }));
    if (plan) $('[data-ok]', box).onclick = () => { estApply(it, sel, row, plan, isNew, rules); w.remove(); drawForm(); toast('已依估價表帶入'); };
  };
  draw();
}
/** 把線上估價的計算拆成「基本價 − 各項扣減」，每項取整到百元 */
function estPlan(row, sel, rules, req, accList, isNew, detail) {
  const base = isNew ? row.newPrice : row.price;
  if (!detail) return { base, deductions: [], inspect: false };
  const find = (list, label) => (list || []).find(x => x.label === label);
  const r100 = v => Math.max(0, Math.round(v / 100) * 100);
  const deductions = [];
  let v = base;
  const ap = find(rules.appearance, sel.appearance);
  let look = null;
  const rng = ap ? appearOff(ap.label) : null;
  if (rng) deductions.push(look = { reason: '外觀：' + ap.label, amount: '' }); // 店員看實機填
  else if (ap && ap.pct < 100) { const nv = v * ap.pct / 100; deductions.push({ reason: '外觀：' + ap.label, amount: r100(v - nv) }); v = nv; }
  const bt = find(rules.battery, sel.battery);
  const below = !!bt && !(bt.min != null && bt.min >= req), batOff = below ? batteryOff(row.model) : null;
  const btPct = !below || batOff != null ? 100 : bt.pct;
  if (bt && btPct < 100) { const nv = v * btPct / 100; deductions.push({ reason: '電池健康度 ' + bt.label, amount: r100(v - nv) }); v = nv; }
  if (batOff) deductions.push({ reason: BAT_LOW, amount: batOff }); // iPhone 固定扣一筆
  let inspect = false;
  sel.issues.map(l => find(issuesFor(row.model, rules), l)).filter(Boolean).forEach(i => {
    if (i.inspect) { inspect = true; deductions.push({ reason: '故障：' + i.label, amount: '' }); return; }
    const nv = v * (100 - i.pct) / 100; deductions.push({ reason: '故障：' + i.label, amount: r100(v - nv) }); v = nv;
  });
  if (look) look.hint = rng.map(p => r100(v * p / 100)); // [最少, 最多]，和線上估價的範圍一致
  sel.missing.forEach(l => { const a = accList.find(x => x.label === l); if (a && a.amount) deductions.push({ reason: l, amount: a.amount }); });
  return { base, deductions: deductions.filter(d => d.amount === '' || d.amount > 0), inspect };
}
function estApply(it, sel, row, plan, isNew, rules) {
  const cat = EST_CAT_MAP[sel.category] || '其他 3C';
  const oldMac = cat === '筆電' && it.category === cat && it.model === sel.model ? splitMac(it.capacity) : null; // 重新估價：已選的 RAM、硬碟留著
  it.category = cat; it._m = {};
  it.model = sel.model; it._m.model = !IN_CATS[cat].includes(sel.model);
  it.capacity = sel.capacity || ''; it._m.capacity = !!it.capacity && !IN_CAPS.includes(it.capacity);
  if (oldMac) it.capacity = joinMac({ ...oldMac, cpu: it.capacity });
  it._m.capgb = !!it.capacity && !IN_CAPS.includes(splitNet(it.capacity).gb);
  it.base = String(plan.base);
  it.deductions = plan.deductions.map(d => ({ reason: d.reason, amount: d.amount === '' ? '' : String(d.amount), ...(d.hint ? { _hint: d.hint } : {}) }));
  it.price = String(itemPrice(it));
  const apIdx = rules.appearance.findIndex(x => x.label === sel.appearance);
  it.cond = isNew ? IN_NEW : IN_USED;
  it.grade = isNew ? 'A' : apIdx >= 0 ? 'ABCD'[Math.min(apIdx, 3)] : it.grade;
  it.checks.forEach(c => { c.r = isNew ? 'na' : 'ok'; c.note = ''; });
  sel.issues.forEach(l => {
    const hit = EST_ISSUE_CHECK.find(([re]) => re.test(l));
    const c = hit && it.checks.find(x => x.k === hit[1]);
    if (c) { c.r = 'bad'; c.note = c.note ? c.note + '、' + l : l; }
  });
  if (sel.issues.length) it._open = true;
  const notes = [isNew ? '全新未拆封' : '', sel.missing.length ? '缺：' + sel.missing.join('、') : (!isNew && accItemsFor(row, rules).length ? '盒子配件齊全' : ''), !isNew && sel.battery ? '電池 ' + sel.battery : ''].filter(Boolean);
  it.notes = [...new Set([...(it.notes ? it.notes.split('、') : []), ...notes])].join('、');
  it._est = [sel.model, sel.capacity, sel.cond].filter(Boolean).join(' ');
  it._estSel = JSON.parse(JSON.stringify(sel));
}

/** 掃描框：開相機，只辨識框內，連續掃到型號＋IMEI／序號就停 */
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** iPad／iPhone：直接打開系統相機「拍照」模式，拍一張再辨識（即時鏡頭在 iPad 上不穩，看起來也像在錄影） */
function snapOcr(it, onDone) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment'); inp.hidden = true;
  inp.onchange = () => { const f = inp.files[0]; inp.remove(); if (f) runOcr(f, it, onDone); };
  document.body.appendChild(inp);
  inp.click(); // 必須在按下按鈕的當下呼叫，iPad 才會打開相機
  setTimeout(() => inp.remove(), 10 * 60000);
}
async function scanDevice(it, onDone) {
  if (typeof deviceOcr === 'undefined') return toast('辨識功能載入失敗');
  if (isIOS()) return snapOcr(it, onDone);
  const w = document.createElement('div');
  w.className = 'scan-wrap';
  w.innerHTML = `<video playsinline muted autoplay></video>
    <div class="scan-frame"><i></i><i></i><i></i><i></i><div class="scan-line"></div></div>
    <div class="scan-top"><b>把 IMEI 或序號那一行對準框框</b><span>設定 → 一般 → 關於本機，或盒子上的標籤；靠近一點、拿穩、避免反光</span></div>
    <div class="scan-bottom">
      <div class="scan-chips"><span data-c="imei">IMEI</span><span data-c="serial">序號</span></div>
      <p class="scan-msg">正在開啟相機…</p>
      <div class="scan-btns">
        <button type="button" class="btn scan-ghost" data-x>關閉</button>
        <label class="btn scan-ghost">📷 拍照／從相簿選<input type="file" accept="image/*" hidden data-file></label>
        <button type="button" class="btn scan-ghost" data-torch hidden>💡 補光</button>
        <button type="button" class="btn btn-dark scan-use" data-use disabled>使用結果</button>
      </div></div>`;
  document.body.appendChild(w);
  const video = $('video', w), msg = t => { const m = $('.scan-msg', w); if (m) m.textContent = t; };
  let stream, eng, alive = true, last = null;
  const found = { imei: '', serial: '' }, votes = {};
  const close = () => { alive = false; stream && stream.getTracks().forEach(t => t.stop()); eng && eng.end(); w.remove(); };
  $('[data-x]', w).onclick = close;
  $('[data-file]', w).onchange = e => { const f = e.target.files[0]; if (f) { close(); runOcr(f, it, onDone); } };
  const show = () => {
    Object.keys(found).forEach(k => $(`[data-c="${k}"]`, w).classList.toggle('ok', !!found[k]));
    $('[data-use]', w).disabled = !(found.imei || found.serial);
  };
  const finish = () => { const snap = last; close(); confirmOcr(it, { ...found }, snap, onDone); };
  $('[data-use]', w).onclick = finish;
  // 相機
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error('no camera api'), { name: 'NoApi' });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    if (!alive) return stream.getTracks().forEach(t => t.stop());
    video.srcObject = stream;
    await Promise.race([video.play(), new Promise(r => setTimeout(r, 4000))]); // iPad 偶爾 play() 一直不回應：不卡住
    if (!video.videoWidth) await new Promise(r => setTimeout(r, 800));
    const track = stream.getVideoTracks()[0], cap = track.getCapabilities ? track.getCapabilities() : {};
    if (cap.focusMode && cap.focusMode.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    if (cap.torch) { const b = $('[data-torch]', w); b.hidden = false; let on = false; b.onclick = () => { on = !on; track.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); b.classList.toggle('on', on); }; }
  } catch (e) {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    msg(e.name === 'NotAllowedError' ? (ios ? '相機權限被拒絕：請到 iPad「設定 → Safari → 相機」改成「允許」（加到主畫面的 App 關掉重開），或按下面「📷 拍照／從相簿選」。' : '相機權限被拒絕：請在瀏覽器網址列允許相機，或按「📷 拍照／從相簿選」。')
      : e.name === 'NotReadableError' || e.name === 'AbortError' ? '相機正被其他 App 使用：請關掉其他用到相機的 App 再試，或按「📷 拍照／從相簿選」。'
      : `無法開啟即時相機（${e.name || e.message}），請按下面「📷 拍照／從相簿選」拍一張 IMEI 畫面來辨識。`);
    $('[data-file]', w).parentElement.classList.add('btn-dark'); return;
  }
  msg('正在載入辨識工具，第一次使用需要幾秒…');
  try { eng = await deviceOcr.session({ codes: true }); } catch (e) { msg(e.message || '辨識工具載入失敗，請改用「從相簿選」'); return; }
  if (!alive) return eng.end();
  msg('掃描中…對準框框，保持不動');
  // 框框在影片上的位置 → 換算成影片原始像素
  const crop = () => {
    const vr = video.getBoundingClientRect(), fr = $('.scan-frame', w).getBoundingClientRect();
    const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(vr.width / vw, vr.height / vh);
    const ox = (vw * k - vr.width) / 2, oy = (vh * k - vr.height) / 2;
    const sx = Math.max(0, (fr.left - vr.left + ox) / k), sy = Math.max(0, (fr.top - vr.top + oy) / k);
    return [sx, sy, Math.min(vw - sx, fr.width / k), Math.min(vh - sy, fr.height / k)];
  };
  // 有條碼辨識的裝置（例如 Android Chrome）也讀盒子上的條碼
  let bd = null;
  try { if ('BarcodeDetector' in window) bd = new BarcodeDetector({ formats: ['code_128', 'code_39', 'qr_code', 'data_matrix'] }); } catch (e) { bd = null; }
  let rounds = 0;
  while (alive) {
    if (!video.videoWidth) { await new Promise(r => setTimeout(r, 200)); continue; }
    const [sx, sy, sw, sh] = crop();
    const cv = deviceOcr.enhance(video, sx, sy, sw, sh, 1800);
    const r = { imei: '', serial: '' };
    if (bd) {
      try {
        (await bd.detect(cv)).forEach(b => {
          const v = String(b.rawValue || '').trim().toUpperCase();
          if (deviceOcr.luhn(v.replace(/\D/g, '')) && v.replace(/\D/g, '').length === 15) r.imei = r.imei || v.replace(/\D/g, '');
          else { const m = v.match(/^S?([A-Z0-9]{10,12})$/); if (m && /\d/.test(m[1]) && /[A-Z]/.test(m[1])) r.serial = r.serial || m[1]; }
        });
      } catch (e) { bd = null; }
    }
    if (!r.imei) {
      // 輪流用「高對比」和「黑白二值化」兩種影像，提高成功率
      const img = rounds % 2 ? deviceOcr.binarize(cv) : cv;
      let o;
      try { o = await eng.read(img); } catch (e) { if (!alive) return; msg('辨識失敗，重試中…'); continue; }
      r.imei = r.imei || o.imei; r.serial = r.serial || o.serial;
    }
    if (!alive) return;
    rounds++;
    let got = false;
    if (r.imei && !found.imei) { found.imei = r.imei; got = true; } // IMEI 有檢查碼，讀到一次就可信
    if (r.serial && !found.serial) { // 序號：讀到兩次一樣才採用
      votes[r.serial] = (votes[r.serial] || 0) + 1;
      if (votes[r.serial] >= 2) { found.serial = r.serial; got = true; }
    }
    if (got) { last = cv.toDataURL('image/jpeg', 0.85); if (navigator.vibrate) navigator.vibrate(40); }
    show();
    if (found.imei || found.serial) { msg('辨識完成'); await new Promise(r => setTimeout(r, 300)); if (alive) finish(); return; }
    msg(rounds > 8 ? '還沒讀到：請把 IMEI 或序號那一行放在框中間、靠近一點讓字變大，或改用「從相簿選」' : '掃描中…把 IMEI 或序號那一行對準框框');
  }
}

/** 辨識結果確認框（可修改後帶入） */
function confirmOcr(it, r, img, onDone) {
  const w = document.createElement('div');
  w.className = 'ask-wrap';
  w.innerHTML = `<div class="ask-box" style="max-width:420px">${img ? `<img src="${img}" style="width:100%;max-height:200px;object-fit:contain;border-radius:10px;background:#f2f2f4">` : ''}
    <p class="small" style="margin:10px 0">請對照確認，可直接修改：</p>
    ${r.model ? `<label class="field"><span>品名／型號</span><input class="input" id="oM" value="${esc(r.model)}"></label>` : ''}
    <label class="field"><span>IMEI／序號</span><input class="input num" id="oS" value="${esc(r.imei || r.serial)}"></label>
    ${r.imei && r.serial ? `<p class="small muted" style="text-align:left;margin:0 0 10px">也讀到序號 ${esc(r.serial)}</p>` : ''}
    <div class="ask-btns"><button class="btn btn-ghost" data-x>取消</button><button class="btn btn-dark" data-ok>帶入表單</button></div></div>`;
  document.body.appendChild(w);
  $('[data-x]', w).onclick = () => w.remove();
  $('[data-ok]', w).onclick = () => {
    const m = $('#oM', w) ? $('#oM', w).value.trim() : '', s = $('#oS', w).value.trim();
    if (m) { it.model = m; it._m = it._m || {}; it._m.model = !IN_CATS[it.category]?.includes(m); }
    if (s) it.serial = s;
    w.remove(); (onDone || drawForm)(); toast('已帶入辨識結果');
  };
}

async function runOcr(file, it, onDone) {
  if (typeof deviceOcr === 'undefined') return toast('辨識功能載入失敗');
  const w = document.createElement('div');
  w.className = 'ask-wrap';
  const url = URL.createObjectURL(file);
  const ctrl = new AbortController();
  w.innerHTML = `<div class="ask-box" style="max-width:420px"><img src="${url}" style="width:100%;max-height:220px;object-fit:contain;border-radius:10px;background:#f2f2f4">
    <p id="ocrMsg" class="small">正在載入辨識工具，第一次使用需要幾秒…</p><div id="ocrRes"></div>
    <div class="ask-btns"><button class="btn btn-ghost" data-x>關閉</button></div></div>`;
  document.body.appendChild(w);
  const close = () => { ctrl.abort(); URL.revokeObjectURL(url); w.remove(); };
  $('[data-x]', w).onclick = close;
  try {
    const r = await deviceOcr.recognize(file, f => { $('#ocrMsg', w) && ($('#ocrMsg', w).textContent = `辨識中 ${Math.round(f * 100)}%`); }, ctrl.signal);
    if (!r || (!r.model && !r.serial && !r.imei)) {
      $('#ocrMsg', w).textContent = '沒有辨識到型號或序號：請靠近一點、避免反光，拍清楚「設定 → 一般 → 關於本機」或盒子上的 IMEI 標籤，或手動輸入。';
      const again = document.createElement('button'); again.className = 'btn btn-dark'; again.textContent = '📷 再拍一次';
      again.onclick = () => { close(); isIOS() ? snapOcr(it, onDone) : scanDevice(it, onDone); };
      $('.ask-btns', w).appendChild(again); return;
    }
    close(); confirmOcr(it, r, null, onDone);
  } catch (e) { if ($('#ocrMsg', w)) $('#ocrMsg', w).textContent = e.message || '辨識失敗，請手動輸入'; }
}

/* ============================== 收購聯（列印） ============================== */
/** 加到主畫面的 App 模式（iPad 常不能用瀏覽器列印），改用 PDF 分享 */
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canPrint = () => typeof window.print === 'function' && !isStandalone() && !isIOS(); // iPad／iPhone 的瀏覽器列印常沒反應：改用 PDF 分享選單裡的「列印」
const canSharePdf = f => !!(navigator.canShare && navigator.share && navigator.canShare({ files: [f] }));
function downloadFile(f) {
  const url = URL.createObjectURL(f), a = document.createElement('a');
  // iPad／iPhone（尤其加到主畫面的 App）不支援 download，改成開新頁面顯示 PDF（可再按分享列印）
  if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; }
  else { a.href = url; a.download = f.name; }
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
/** 分享選單打不開時：給一個大按鈕，按下去直接開 PDF（要在按的當下開，iPad 才不會擋） */
function pdfOpenBox(f) {
  const url = URL.createObjectURL(f), w = document.createElement('div');
  w.className = 'ask-wrap'; w.style.zIndex = 600;
  w.innerHTML = `<div class="ask-box" style="text-align:center"><p style="margin:0 0 6px"><b>PDF 已準備好</b></p>
    <p class="small muted" style="margin:0 0 14px">按下面按鈕打開 PDF，再按畫面上的「分享」→「列印」</p>
    <a class="btn btn-dark btn-block" href="${url}" target="_blank" rel="noopener" data-open>📄 開啟 PDF</a>
    <button class="btn btn-ghost btn-block" style="margin-top:8px" data-x>關閉</button></div>`;
  document.body.appendChild(w);
  const close = () => { w.remove(); setTimeout(() => URL.revokeObjectURL(url), 120000); };
  $('[data-open]', w).onclick = () => setTimeout(close, 300);
  $('[data-x]', w).onclick = close;
}

/* ---------- PDF：背景產生、記住結果、失敗自動重試、可手動重試 ---------- */
const pdfCache = {}; // key → Promise<File>
const pdfCacheClear = id => Object.keys(pdfCache).forEach(k => { if (k.includes('"' + id + '"')) delete pdfCache[k]; });
function getPdf(action, params) {
  const k = action + JSON.stringify(params);
  if (!pdfCache[k]) pdfCache[k] = (async () => {
    for (let i = 0; ; i++) {
      try {
        const r = await api(action, params);
        const bin = atob(r.data), bytes = new Uint8Array(bin.length);
        for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
        return new File([bytes], r.name, { type: 'application/pdf' });
      } catch (e) {
        if (e.auth || i >= 1) throw e; // 失敗自動再試一次（Google 偶爾忙碌）
        await new Promise(res => setTimeout(res, 1500));
      }
    }
  })().catch(e => { delete pdfCache[k]; throw e; });
  return pdfCache[k];
}
/** 預覽視窗裡的 PDF 按鈕：顯示產生進度（秒數），好了就能按；失敗可按「重試」 */
function bindPdfButton(pb, action, params, readyLabel) {
  let file = null, t0 = Date.now(), tick = null;
  const waiting = () => { pb.disabled = true; pb.textContent = `⏳ PDF 產生中…（${Math.round((Date.now() - t0) / 1000)} 秒，約需 5–15 秒）`; };
  const load = () => {
    file = null; t0 = Date.now(); waiting(); clearInterval(tick); tick = setInterval(() => { if (!document.body.contains(pb)) return clearInterval(tick); waiting(); }, 1000);
    getPdf(action, params).then(f => {
      clearInterval(tick); file = f; pb.disabled = false; pb.dataset.retry = '';
      pb.textContent = canSharePdf(f) ? (isIOS() ? '🖨 列印／存檔／分享（PDF）' : readyLabel) : (isIOS() ? '🖨 開啟 PDF（再按分享→列印）' : '📄 開啟 PDF');
    }).catch(e => {
      clearInterval(tick); if (e.auth) return start();
      pb.disabled = false; pb.dataset.retry = '1'; pb.textContent = `⚠️ PDF 產生失敗，按這裡重試（${e.message}）`;
    });
  };
  pb.onclick = async () => {
    if (pb.dataset.retry) return load();
    if (!file) return;
    if (canSharePdf(file)) {
      try { await navigator.share({ files: [file], title: file.name }); }
      catch (e) { if (e.name !== 'AbortError') pdfOpenBox(file); } // 分享選單打不開：給按鈕直接開 PDF（等待後再開新頁會被 iPad 擋掉）
    } else if (isIOS()) pdfOpenBox(file); else downloadFile(file); // 舊版 iPad（iPadOS 15 以前）不能分享 PDF 檔：給按鈕直接開
  };
  load();
}
/** 列印成一頁 A4：內容太長就等比縮小（最多縮到 65%，再長才分頁） */
function printOnePage(el) {
  const W = 733, H = 1050, old = el.getAttribute('style') || ''; // A4 扣掉四周 8mm，換算成螢幕像素
  const css = document.createElement('style'); css.textContent = '@page{size:A4;margin:8mm}'; document.head.appendChild(css);
  document.body.classList.add('printing', 'print-fit');
  el.style.boxSizing = 'border-box'; el.style.padding = '0'; el.style.maxWidth = 'none';
  let k;
  for (k of [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65]) { el.style.width = (W / k) + 'px'; if (el.scrollHeight * k <= H) break; }
  el.style.zoom = k;
  window.print();
  setTimeout(() => { document.body.classList.remove('printing', 'print-fit'); css.remove(); el.setAttribute('style', old); }, 1500);
}
/** 簽名圖裁掉四周空白（平板簽名區很大，不裁的話印在單子上字會很小） */
function trimSign(url) {
  return new Promise(res => {
    if (!url) return res(url);
    const img = new Image();
    img.onerror = () => res(url);
    img.onload = () => {
      try {
        const c = document.createElement('canvas'), w = c.width = img.width, h = c.height = img.height, g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < 0) return res(url);
        const p = Math.round(w / 60) + 6; x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(w, x1 + p); y1 = Math.min(h, y1 + p);
        const o = document.createElement('canvas'); o.width = x1 - x0; o.height = y1 - y0;
        o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
        res(o.toDataURL('image/png'));
      } catch (e) { res(url); }
    };
    img.src = url;
  });
}
const trimSignImgs = w => $$('.rc-sign img', w).forEach(async img => { if (img.src) img.src = await trimSign(img.src); });
async function showReceipt(o, kind) {
  const customer = kind === 'customer';
  const maskTail = (s, n) => s ? '*'.repeat(Math.max(0, s.length - n)) + s.slice(-n) : '';
  const phone = customer ? maskTail(o.phone, 3) : o.phone;
  const account = customer ? maskTail(o.account, 4) : o.account;
  const w = document.createElement('div'); w.className = 'lightbox prev';
  w.innerHTML = `<div class="prev-box"><div id="report" class="receipt">
    <div class="rc-head"><div><div class="small muted">${esc(COMPANY)}・${esc(CFG.SHOP_NAME)}</div><h2>二手商品收購單</h2></div>
      <div style="text-align:right"><b class="num">${esc(o.id)}</b><div class="small">${customer ? '客戶聯' : '門市存聯'}</div></div></div>
    <table class="rc-meta"><tr><th>日期</th><td>${esc(o.createdAt)}</td><th>經手人</th><td>${esc(o.staff)}</td></tr>
      <tr><th>出售人</th><td>${esc(o.seller)}</td><th>電話</th><td class="num">${esc(phone || '—')}</td></tr>
      <tr><th>付款方式</th><td colspan="3">${esc(o.payment)}${o.payment === '轉帳' ? `　${esc(o.bank)} ${esc(account)}　${esc(o.period)}${o.payDate ? ' ' + esc(o.payDate) : ''}` : ''}</td></tr></table>
    <table class="rc-items"><thead><tr><th>#</th><th>商品</th><th>IMEI／序號</th><th>狀況</th><th style="text-align:right">金額</th></tr></thead><tbody>
      ${o.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(itemName(it))}</td><td class="num">${esc(it.serial || '—')}</td><td>${esc(it.notes || '')}</td><td class="num" style="text-align:right">${it.price == null ? '—' : 'NT$ ' + money(it.price)}</td></tr>`).join('')}
      <tr class="rc-total"><td colspan="4">合計</td><td class="num" style="text-align:right">${o.total == null ? '—' : 'NT$ ' + money(o.total)}</td></tr></tbody></table>
    ${intakeEvalHTML(o, true)}
    <ol class="terms-ol small">${IN_TERMS.map(([h, b]) => `<li><b>${esc(h)}</b>　${esc(b)}</li>`).join('')}</ol>
    <p class="small">${o.trade ? '✓ 同行收購（免核對證件、免出售人簽名）' : `✓ 門市已當面核對出售人證件　✓ 雙方同意上述條款並以電子方式簽署（${esc(o.terms)}）`}</p>
    ${customer ? '' : o.idPhotos.length ? `<div class="rc-ids">${o.idPhotos.map(p => `<img data-photo="${esc(p)}" alt="證件（浮水印）">`).join('')}</div>` : o.masked && o.masked.id ? `<p class="small">🪪 已附 ${o.masked.id} 張證件照（會印在 PDF 門市存聯上）</p>` : ''}
    <div class="rc-sign"><div>${o.sellerSign ? `<img data-photo="${esc(o.sellerSign)}" alt="出售人簽名">` : '<div class="rc-staff">同行收購</div>'}<span>出售人 ${esc(o.seller)}</span></div>
      <div>${o.staffSign ? `<img data-photo="${esc(o.staffSign)}" alt="經手人簽名">` : `<div class="rc-staff">${esc(o.staff)}</div>`}<span>經手人${o.staffSign ? ' ' + esc(o.staff) : ''}</span></div></div>
  </div><div class="no-print prev-bar">
    <button class="btn" style="flex:1;background:#fff;color:#111;min-width:180px" data-pdf disabled>📄 PDF 準備中…</button>
    ${canPrint() ? '<button class="btn" style="background:#fff;color:#111" data-print>🖨 列印</button>' : ''}
    <button class="btn" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)" data-close>關閉</button></div>
    <p class="no-print small" style="color:rgba(255,255,255,.75);margin:8px 0 0;text-align:center">在平板上按「PDF」會打開分享選單，可選「列印」「儲存到檔案」「AirDrop」或「郵件」</p></div>`;
  document.body.appendChild(w);
  w.onclick = e => { if (e.target === w || e.target.dataset.close !== undefined) w.remove(); };
  // 列印：直接在點擊當下呼叫（iPad 需要），不用等照片
  const pr = $('[data-print]', w);
  if (pr) pr.onclick = () => printOnePage($('#report', w));
  // PDF：先在背景產生好（同一張單會記住，再開一次不用重做），按下去馬上分享
  bindPdfButton($('[data-pdf]', w), 'intakePdf', { id: o.id, kind: customer ? 'customer' : 'shop' }, '📄 PDF（列印／存檔／分享）');
  loadPhotos(w).then(() => trimSignImgs(w)); // 舊單簽名四周空白很多，顯示時裁掉
}

/* ============================== 庫存 ============================== */
let stockCache = null, stQuery = '', stStatus = 'active', stSource = '', stView = 'list', stModel = '', stWh = '';
let stSaleTbl = null; // 建議售價表（全型號）快取
const stSel = new Set(); // 勾選的庫存（批次作業）
window.addEventListener('hashchange', () => { const b = document.getElementById('stBar'); if (b && !/^#stock/.test(location.hash)) { b.remove(); document.body.style.paddingBottom = ''; } }); // 離開庫存頁就收起操作列
const byName = (a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true });
/** 販售保固：iPhone 13 系列（含）以前 90 天，14 系列以後 365 天；iPad、Mac 90 天；Apple Watch、AirPods 30 天；其他商品不顯示 */
function warrantyDays(r) {
  const m = String(r.model || '');
  if (r.category === '平板' || r.category === '筆電' || /^iPad|Mac/i.test(m)) return 90;
  if (/Apple Watch|AirPods/i.test(m)) return 30;
  if (!/^iPhone/i.test(m)) return 0;
  const n = (m.match(/^iPhone\s+(\d+)/i) || [])[1];
  if (n) return Number(n) <= 13 ? 90 : 365;
  return /Air|Duo|Fold/i.test(m) ? 365 : 90; // 沒有數字：iPhone Air／Duo 是新機；SE、X、XR、XS 是舊機
}
/* ---------- 型號排序：類別（手機→平板→筆電→其他），同類別由低型號到高型號 ---------- */
const ST_CAT_ORDER = ['手機', '平板', '筆電', '其他 3C', '其他商品'];
const IPAD_ORDER = (() => { // 一般 iPad → mini → Air → Pro，各系列由舊到新
  const g = re => IPAD_MODELS.filter(m => re.test(m)).reverse();
  const base = g(/^iPad \d+th/), mini = g(/^iPad mini/), air = g(/^iPad Air/);
  const proOld = [...g(/^iPad Pro 11吋/), ...g(/^iPad Pro 12\.9吋/)], proNew = g(/^iPad Pro \(M/);
  const known = [...base, ...mini, ...air, ...proOld, ...proNew];
  return [...known, ...IPAD_MODELS.filter(m => !known.includes(m))];
})();
const modelRank = (cat, model) => {
  const list = cat === '手機' ? IPHONE_MODELS : cat === '平板' ? IPAD_ORDER : (IN_CATS[cat] || []);
  const i = list.indexOf(model);
  if (i >= 0) return i;
  // 選單沒有的舊型號：排在同系列最前面，不要掉到最後
  const m = String(model || ''), n = Number((m.match(/^(?:iPhone|iPad(?: mini| Air)?) (\d+)/) || [])[1]);
  if (/^MacBook 12吋/.test(m)) return -1;
  if (n && /^iPhone/.test(m)) return n < 11 ? n - 50 : 9999;
  const ser = (m.match(/^iPad( mini| Air)?/) || [])[1];
  if (n && /^iPad \d/.test(m)) return n - 50;
  if (n && ser) { const k = list.findIndex(x => x.startsWith('iPad' + ser)); return k < 0 ? 9999 : k - 1 + n / 100; }
  return 9999;
};
const catRank = c => { const i = ST_CAT_ORDER.indexOf(c); return i < 0 ? 99 : i; };
const byModel = (ca, ma, cb, mb) => catRank(ca) - catRank(cb) || modelRank(ca, ma) - modelRank(cb, mb) || byName(ma, mb);
async function stockPage(refresh) {
  const nav = pagesNav(stView === 'price' ? 'stock/price' : 'stock');
  if (refresh || !stockCache) {
    app.innerHTML = nav + '<div class="spinner"></div>';
    try { await loadStock(); if (refresh) stSaleTbl = null; } catch (e) { if (e.auth) return start(); app.innerHTML = nav + `<div class="card empty">${esc(e.message)}</div>`; return; }
    if (refresh) toast('已更新');
  }
  const active = stockCache.filter(r => r.status !== '已售出');
  const month = localDay().slice(0, 7);
  const soldM = stockCache.filter(r => r.status === '已售出' && (r.saleDate || '').slice(0, 7) === month);
  app.innerHTML = `${nav}
    ${stView === 'price' ? '' : `<div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="stat" style="--c:#0A84FF"><div class="n num">${active.length}</div><div class="l">在庫（含整理中）</div></div>
      <div class="stat" style="--c:#BF5AF2"><div class="n num">${stockCache.filter(r => r.status === '整理中').length}</div><div class="l">整理中</div></div>
      ${stockCost() ? `<div class="stat" style="--c:#30D158"><div class="n num">${nt(active.reduce((t, r) => t + costOf(r), 0))}</div><div class="l">在庫成本（含整理）</div></div>` : ''}
      <div class="stat" style="--c:#1d1d1f"><div class="n num">${soldM.length}</div><div class="l">本月售出</div></div>
      ${showProfit() ? `<div class="stat" style="--c:#FF9F0A"><div class="n num">${nt(soldM.reduce((t, r) => t + ((r.salePrice || 0) - costOf(r)), 0))}</div><div class="l">本月毛利</div></div>` : ''}
    </div>
    <div class="tabs st-view">${[['list', '📋 明細'], ['model', '📊 依型號總清單']].map(([k, l]) => `<button data-view="${k}" class="${stView === k ? 'on' : ''}">${l}</button>`).join('')}${canManualIn() ? '<button id="mnBtn">＋ 手動入庫</button>' : ''}</div>`}
    <div class="toolbar">
      <input class="input" id="stQ" placeholder="${stView === 'price' ? '搜尋 型號／容量' : '搜尋 型號／IMEI／單號'}" value="${esc(stQuery)}">
      ${stView === 'list' ? `<select class="input st-model" id="stModel"><option value="">全部型號</option>${modelOptions()}</select>` : ''}
      <div class="tabs">${stView === 'list' ? [['active', '在庫'], ['整理中', '整理中'], ['已售出', '已售出'], ['all', '全部']].map(([k, l]) => `<button data-st="${k}" class="${stStatus === k ? 'on' : ''}">${l}</button>`).join('') : ''}
        ${stView === 'price' ? '' : [['', '全部來源'], ['門市', '門市'], ['宅配', '宅配'], ['手動入庫', '手動入庫']].map(([k, l]) => `<button data-src="${k}" class="${stSource === k ? 'on' : ''}">${l}</button>`).join('')}
        ${stView === 'price' ? '' : [['', '全部倉庫'], ...WAREHOUSES.map(w => [w, w]), ['none', '未指定倉庫']].filter(([k]) => k !== 'none' || stockCache.some(r => !r.warehouse && r.status !== '已售出')).map(([k, l]) => `<button data-wh="${k}" class="${whCls(k)} ${stWh === k ? 'on' : ''}">${l}</button>`).join('')}
        ${P('edit_stock') ? `${stView === 'price' ? '' : '<button id="csv">⬇ 匯出盤點 CSV</button>'}<button id="feeBtn">💳 刷卡手續費 ${esc(stFee)}%</button>` : ''}
</div>
    </div><div id="stTbl"></div>`;
  stLimit = LIST_STEP;
  $('#stQ').oninput = typeDelay(e => { stQuery = e.target.value; stLimit = LIST_STEP; drawStock(); });
  $$('[data-view]').forEach(b => b.onclick = () => { stView = b.dataset.view; stockPage(); });
  if ($('#stModel')) $('#stModel').onchange = e => { stModel = e.target.value; stLimit = LIST_STEP; drawStock(); };
  $$('[data-st]').forEach(b => b.onclick = () => { stStatus = b.dataset.st; stockPage(); });
  $$('[data-src]').forEach(b => b.onclick = () => { stSource = b.dataset.src; stockPage(); });
  $$('[data-wh]').forEach(b => b.onclick = () => { stWh = b.dataset.wh; stockPage(); });
  if ($('#csv')) $('#csv').onclick = exportCsv;
  if ($('#feeBtn')) $('#feeBtn').onclick = () => setCardFee();
  if ($('#mnBtn')) $('#mnBtn').onclick = () => manualInDrawer();
  drawStock();
}
/** 型號下拉：每個型號後面標在庫數量 */
function modelOptions() {
  const m = {};
  stockCache.filter(r => (!stSource || r.source === stSource) && (!stFam || famOf(r.model, r.category) === stFam)).forEach(r => { const k = r.model || '（未填型號）'; m[k] = m[k] || { n: 0, a: 0, c: r.category || '' }; m[k].n++; if (r.status !== '已售出') m[k].a++; });
  return Object.keys(m).sort((a, b) => byModel(m[a].c, a, m[b].c, b)).map(k => `<option value="${esc(k)}" ${stModel === k ? 'selected' : ''}>${esc(k)}（在庫 ${m[k].a}／共 ${m[k].n}）</option>`).join('');
}
const stSearchOf = r => ({ name: r.model, more: [r.capacity, r.color, r.category, r.warehouse].join(' '), code: [r.sku, devCode(r.sku), r.ref, r.serial].join(' '), notes: r.notes });
/** 目前的篩選下找不到，但別的狀態／分類／倉庫有：告訴店員有幾台，按一下就顯示 */
function stElsewhere() {
  if (!stQuery.trim()) return '';
  const l = devSearch(stockCache, stQuery, stSearchOf); if (!l.length) return '';
  const sold = l.filter(r => r.status === '已售出').length;
  return `<div style="margin-top:10px"><button class="btn btn-ghost btn-sm" id="stAllHit">全部庫存有 ${l.length} 台符合${sold ? `（已售出 ${sold} 台）` : ''}，按這裡顯示</button></div>`;
}
function stockVisible(ignoreStatus, anyFam) { // anyFam：不管分類和型號（算各分類台數用）
  const hits = stQuery.trim() ? new Set(devSearch(stockCache, stQuery, stSearchOf)) : null;
  return stockCache.filter(r => (ignoreStatus || stStatus === 'all' || (stStatus === 'active' ? r.status !== '已售出' : r.status === stStatus))
    && (!stSource || r.source === stSource)
    && (!stWh || (stWh === 'none' ? !r.warehouse : r.warehouse === stWh))
    && (ignoreStatus || anyFam || !stFam || famOf(r.model, r.category) === stFam)
    && (ignoreStatus || anyFam || !stModel || (r.model || '（未填型號）') === stModel)
    && (!hits || hits.has(r)));
}
/** 依型號總清單 */
/* 明細、總清單共用的分類：依型號名稱判斷，看不出來再看類別；其他品牌、AirPods、配件都算「其他」 */
const ST_FAMS = ['iPhone', 'iPad', 'Mac', 'Watch', '其他'];
let stFam = '';
function famOf(model, cat) {
  const m = String(model || '');
  if (/watch/i.test(m)) return 'Watch';
  if (cat === '其他商品' || /samsung|galaxy|oppo|pixel|xperia|sony|vivo|小米|紅米|redmi|asus|htc/i.test(m)) return '其他';
  if (/iphone/i.test(m)) return 'iPhone';
  if (/ipad/i.test(m)) return 'iPad';
  if (/macbook|imac|mac\s*(mini|studio|pro)|studio display/i.test(m)) return 'Mac';
  return { '手機': 'iPhone', '平板': 'iPad', '筆電': 'Mac' }[cat] || '其他';
}
/** 明細第二層：選了 iPhone／iPad…之後，列出這一類的各型號（依舊到新）和台數 */
const mdName = r => r.model || '（未填型號）';
function modelBar(list) {
  if (!stFam) return '';
  const m = {};
  list.forEach(r => { const x = m[mdName(r)] = m[mdName(r)] || { n: 0, c: r.category || '' }; x.n++; });
  if (stModel && !m[stModel]) m[stModel] = { n: 0, c: (stockCache.find(r => mdName(r) === stModel) || {}).category || '' };
  const ks = Object.keys(m).sort((a, b) => byModel(m[a].c, a, m[b].c, b));
  return ks.length < 2 ? '' : `<div class="tabs st-fams st-mods">${['', ...ks].map(k => `<button data-md="${esc(k)}" title="${esc(k)}" class="${stModel === k ? 'on' : ''}"><span class="md-n">${esc(k || '全部型號')}</span> <span class="num">${k ? m[k].n : list.length}</span></button>`).join('')}</div>`;
}
const famBar = nOf => `<div class="tabs st-fams">${['', ...ST_FAMS].map(f => `<button data-fam="${f}" class="${stFam === f ? 'on' : ''}">${f || '全部'} <span class="num">${nOf(f)}</span></button>`).join('')}</div>`;
function bindFams() {
  $$('[data-md]').forEach(b => b.onclick = () => {
    stModel = b.dataset.md; stLimit = LIST_STEP;
    if ($('#stModel')) $('#stModel').value = stModel;
    drawStock();
  });
  $$('[data-fam]').forEach(b => b.onclick = () => {
    stFam = b.dataset.fam; stLimit = LIST_STEP;
    const hit = stModel && stockCache.find(r => (r.model || '（未填型號）') === stModel);
    if (stFam && hit && famOf(hit.model, hit.category) !== stFam) stModel = ''; // 換分類時，不屬於這類的型號篩選就取消
    const sel = $('#stModel'); if (sel) sel.innerHTML = `<option value="">全部型號</option>${modelOptions()}`;
    drawStock();
  });
}
function drawModelSummary() {
  const bar = $('#stBar'); if (bar) { bar.remove(); document.body.style.paddingBottom = ''; }
  const g = {};
  stockVisible(true).forEach(r => {
    const k = r.model || '（未填型號）';
    const x = g[k] = g[k] || { model: k, cat: r.category || '', a: 0, p: 0, s: 0, cost: 0, caps: {}, sg: [], noSg: 0 };
    if (r.status === '在庫') x.a++; else if (r.status === '整理中') x.p++; else x.s++;
    if (r.status !== '已售出') { if (r.suggestCash) x.sg.push(r.suggestCash); else x.noSg++; }
    if (r.status !== '已售出') { x.cost += costOf(r); const c = r.capacity || '—'; x.caps[c] = (x.caps[c] || 0) + 1; }
  });
  const all = Object.values(g).filter(x => x.a + x.p > 0).map(x => ({ ...x, fam: famOf(x.model, x.cat) }));
  const rows = all.filter(x => !stFam || x.fam === stFam).sort((a, b) => ST_FAMS.indexOf(a.fam) - ST_FAMS.indexOf(b.fam) || byModel(a.cat, a.model, b.cat, b.model)); // 只列目前有庫存（在庫／整理中）的型號
  const cost = stockCost();
  const sum = list => list.reduce((t, x) => ({ a: t.a + x.a, p: t.p + x.p, s: t.s + x.s, cost: t.cost + x.cost }), { a: 0, p: 0, s: 0, cost: 0 }), tot = sum(rows);
  const nOf = f => { const t = sum(all.filter(x => !f || x.fam === f)); return t.a + t.p; };
  const famRow = f => { const list = rows.filter(x => x.fam === f), t = sum(list); return `<tr class="st-famrow"><td><b>${f}</b><span class="sub">　${list.length} 個型號</span></td><td class="hide-m"></td><td class="c num"><b>${t.a}</b></td><td class="c num">${t.p}</td><td class="c num sub">${t.s}</td><td></td>${cost ? `<td class="num hide-m" style="text-align:right">${nt(t.cost)}</td>` : ''}</tr>`; };
  const sgRange = x => x.sg.length ? `NT$ ${money(Math.min(...x.sg))}${Math.max(...x.sg) !== Math.min(...x.sg) ? '–' + money(Math.max(...x.sg)) : ''}${x.noSg ? `<div class="sub">${x.noSg} 台未設定</div>` : ''}` : (x.a + x.p ? '<span class="sub">未設定</span>' : '—');
  $('#stTbl').innerHTML = famBar(nOf) + (rows.length ? `<table class="st-sum"><thead><tr><th>型號</th><th class="hide-m">在庫規格</th><th class="c">在庫</th><th class="c">整理中</th><th class="c">已售出</th><th>建議售價（現金）</th>${cost ? '<th class="hide-m" style="text-align:right">在庫成本</th>' : ''}</tr></thead><tbody>
    ${rows.map((x, i) => `${!stFam && (!i || rows[i - 1].fam !== x.fam) ? famRow(x.fam) : ''}<tr data-model="${esc(x.model)}"><td><b>${esc(x.model)}</b><div class="sub">${esc(x.cat)}</div></td>
      <td class="sub hide-m">${Object.keys(x.caps).sort(byName).map(c => `${esc(c)}×${x.caps[c]}`).join('、') || '—'}</td>
      <td class="c num"><b>${x.a || '—'}</b></td><td class="c num">${x.p || '—'}</td><td class="c num sub">${x.s || '—'}</td>
      <td class="num">${sgRange(x)}${P('edit_stock') && x.a + x.p ? `<div><button class="link" data-sgb="${esc(x.model)}" style="font-size:13px">設定售價</button></div>` : ''}</td>
      ${cost ? `<td class="num hide-m" style="text-align:right">${x.cost ? nt(x.cost) : '—'}</td>` : ''}</tr>`).join('')}
    <tr class="st-tot"><td><b>合計 ${rows.length} 個型號</b></td><td class="hide-m"></td><td class="c num"><b>${tot.a}</b></td><td class="c num">${tot.p}</td><td class="c num">${tot.s}</td><td></td>${cost ? `<td class="num hide-m" style="text-align:right"><b>${nt(tot.cost)}</b></td>` : ''}</tr>
    </tbody></table><p class="small muted" style="margin:8px 4px">點型號可查看該型號的每一台明細</p>` : `<div class="card empty">${stFam ? stFam + ' 目前' : ''}沒有符合的庫存</div>`);
  bindFams();
  $$('[data-model]').forEach(tr => tr.onclick = e => { if (e.target.closest('[data-sgb]')) return; stModel = tr.dataset.model; stView = 'list'; stStatus = 'all'; stockPage(); });
  $$('[data-sgb]').forEach(b => b.onclick = () => suggestBatch(b.dataset.sgb));
}
/** 全型號建議售價（建議售價表，不管有沒有庫存都列出來） */
const capRank = c => { const m = String(c || '').match(/(\d+(?:\.\d+)?)\s*(TB|GB)/i); return m ? Number(m[1]) * (/tb/i.test(m[2]) ? 1024 : 1) : 1e9; };
async function drawSalePrices() {
  const bar = $('#stBar'); if (bar) { bar.remove(); document.body.style.paddingBottom = ''; }
  const box = $('#stTbl');
  if (stSaleTbl && dataOld('sale')) { dataAt.sale = Date.now(); bgRefresh('sale', 'saleTable', {}, applySale, () => stockPage()); }
  if (!stSaleTbl) {
    box.innerHTML = '<div class="spinner"></div>';
    try { applySale(await bgFetch('sale', 'saleTable')); } catch (e) { if (e.auth) return start(); box.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
    if (stView !== 'price' || !box.isConnected) return;
  }
  const fee = stSaleTbl.cardFee != null ? Number(stSaleTbl.cardFee) : 3;
  const cardP = r => Number(r.card) || (Number(r.cash) ? Math.ceil(Number(r.cash) * (1 + fee / 100) / 10) * 10 : 0);
  const inStock = {}; stockCache.filter(r => r.status !== '已售出').forEach(r => { const k = (r.model || '') + '｜' + (r.capacity || ''); inStock[k] = (inStock[k] || 0) + 1; });
  const q = stQuery.trim().toLowerCase();
  const rows = (stSaleTbl.rows || []).filter(r => Number(r.cash) && (!q || devHit({ name: r.model, more: r.capacity + ' ' + r.category }, q)))
    .sort((a, b) => byModel(a.category, a.model, b.category, b.model) || capRank(a.capacity) - capRank(b.capacity) || byName(String(a.capacity), String(b.capacity)));
  const models = [...new Set(rows.map(r => r.model))];
  box.innerHTML = rows.length ? `<table class="st-sum st-price"><thead><tr><th>型號</th><th>容量</th><th class="r">現金價</th><th class="r">刷卡價</th><th class="c">在庫</th></tr></thead><tbody>
    ${models.map(m => { const list = rows.filter(r => r.model === m); return list.map((r, i) => { const n = inStock[r.model + '｜' + r.capacity] || 0;
      return `<tr class="${i === 0 ? 'sp-first' : ''}">${i === 0 ? `<td rowspan="${list.length}"><b>${esc(m)}</b><div class="sub">${esc(r.category || '')}</div></td>` : ''}<td>${esc(r.capacity || '—')}</td>
        <td class="r num"><b>${money(r.cash)}</b></td><td class="r num sub">${money(cardP(r))}</td><td class="c num ${n ? '' : 'sub'}">${n ? `<b>${n}</b>` : '—'}</td></tr>`; }).join(''); }).join('')}
    </tbody></table><p class="small muted" style="margin:8px 4px">共 ${models.length} 個型號、${rows.length} 個規格・刷卡價＝現金價＋${esc(fee)}% 手續費（有另外設定的照設定）${P('edit_stock') ? '・要修改請到 <a href="#prices">價格管理</a>' : ''}</p>`
    : `<div class="card empty">${q ? '找不到符合的型號' : '建議售價表還沒有資料'}</div>`;
}
/* 清單太長時先畫前面幾筆（iPad 一次畫幾千列會卡），底下按「顯示更多」再補；搜尋、篩選、統計仍是全部資料 */
const LIST_STEP = 100;
const moreBtnHTML = (shown, total, id) => total > shown ? `<p style="margin:10px 4px;text-align:center"><button class="btn btn-ghost btn-sm" id="${id}">顯示更多（還有 ${total - shown} 筆）</button></p>` : '';
/** 打字搜尋：停 0.15 秒再重畫，不要每個字都重畫整張表 */
const typeDelay = (fn, ms = 150) => { let t = null; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
let stLimit = LIST_STEP;
/** 明細排序：最新的在最上面。已售出看銷售日期，其他（在庫、整理中）看入庫時間 */
const stTimeOf = r => r.status === '已售出' ? [String(r.saleDate || '').slice(0, 10), String(r.updatedAt || '')] : [String(r.inAt || '').slice(0, 10), String(r.inAt || '')];
const stByTime = (a, b) => { const x = stTimeOf(a), y = stTimeOf(b); return y[0].localeCompare(x[0]) || y[1].localeCompare(x[1]) || String(b.sku).localeCompare(String(a.sku)); };
/** 手機／平板的明細沒有 IMEI／序號欄：顯示在型號下面（15 碼數字是 IMEI，其他是序號） */
const snLine = v => v ? `<div class="st-sn"><span class="sub">${/^\d{15}$/.test(v) ? 'IMEI' : '序號'}</span> <b class="num">${esc(v)}</b></div>` : '<div class="st-sn sub">IMEI／序號未填</div>';
function drawStock() {
  if (stView === 'model') return drawModelSummary();
  if (stView === 'price') return drawSalePrices();
  const byMd = stFam && !stModel && stStatus !== '已售出'; // 選了分類：依型號排在一起；已售出照日期排
  const list = stockVisible().sort((a, b) => byMd && byModel(a.category, a.model || '', b.category, b.model || '') || stByTime(a, b)), bat = P('edit_stock');
  [...stSel].forEach(k => { if (!list.some(r => r.sku === k)) stSel.delete(k); }); // 篩選後看不到的就不算勾選
  const allOn = bat && list.length && list.every(r => stSel.has(r.sku));
  const sold = list.some(r => r.status === '已售出'), prof = sold && showProfit(); // 有已售出的：多「銷售價格」「銷售毛利」兩欄
  const sgT = sold ? ' class="hide-t"' : ''; // 有已售出（多兩欄）：平板省掉建議售價欄，在庫篩選時照常顯示
  const saleP = r => r.salePrice != null && r.salePrice !== '' ? Number(r.salePrice) : null;
  const poolR = stockVisible(false, true), pool = poolR.map(r => famOf(r.model, r.category));
  const mdN = {}; list.forEach(r => { mdN[mdName(r)] = (mdN[mdName(r)] || 0) + 1; });
  const mdHead = byMd && Object.keys(mdN).length > 1;
  $('#stTbl').innerHTML = famBar(f => f ? pool.filter(x => x === f).length : pool.length) + modelBar(poolR.filter((r, i) => pool[i] === stFam)) + (list.length ? `<table class="table ${sold ? 'st-sold' : ''}"><thead><tr>${bat ? `<th class="st-ck"><input type="checkbox" id="stAll" ${allOn ? 'checked' : ''} aria-label="全選"></th>` : ''}<th>商品</th><th class="c">電池健康度</th><th class="hide-m hide-t">IMEI／序號</th><th class="hide-m hide-t">狀況／備註</th><th class="c">原盒</th>${stockCost() ? '<th class="hide-m">成本</th>' : ''}<th class="c${sold ? ' hide-t' : ''}">保固</th><th${sgT}>建議售價</th>${sold ? '<th>銷售價格</th>' : ''}${prof ? '<th>銷售毛利</th>' : ''}<th>狀態</th></tr></thead><tbody>
    ${list.slice(0, stLimit).map((r, i) => `${mdHead && (!i || mdName(list[i - 1]) !== mdName(r)) ? `<tr class="st-mdrow"><td colspan="20"><b>${esc(mdName(r))}</b> <span class="sub">${mdN[mdName(r)]} 台</span></td></tr>` : ''}<tr data-sku="${esc(r.sku)}" class="${stSel.has(r.sku) ? 'sel' : ''}">${bat ? `<td class="st-ck"><input type="checkbox" data-ck="${esc(r.sku)}" ${stSel.has(r.sku) ? 'checked' : ''} aria-label="勾選"></td>` : ''}<td class="st-prod"><b>${esc(r.model)}</b>${r.capacity ? ` <b>${esc(r.capacity)}</b>` : ''}${r.color ? ' ' + colorTag(r.color) : ''}${snLine(r.serial)}<div class="sub" style="white-space:nowrap">${esc(r.sku)}・入庫 ${esc(r.inAt.slice(0, 10))}</div></td>
      <td class="c num"><span class="m-lbl sub">電池健康度 </span>${r.battery ? `<b>${esc(r.battery)}%</b>` : '<span class="sub">—</span>'}${r.cycles ? `<div class="sub">循環 ${esc(r.cycles)} 次</div>` : ''}</td>
      <td class="num sub hide-m hide-t">${esc(r.serial || '—')}</td>
      <td class="hide-m hide-t ${r.notes ? '' : 'sub'}" style="max-width:220px;white-space:normal">${r.notes ? `<b style="color:#1d1d1f">${esc(r.notes)}</b>` : '—'}</td>
      <td class="c"><span class="m-lbl sub">原盒 </span>${boxTag(r.box)}</td>
      ${stockCost() ? `<td class="num hide-m" style="white-space:nowrap">${nt(costOf(r))}${r.prepCost ? `<div class="sub">含整理 ${nt(r.prepCost)}</div>` : ''}</td>` : ''}
      <td class="c ${sold ? 'hide-t' : ''}" style="white-space:nowrap">${(w => w ? `<span class="m-lbl sub">保固 </span><b>${w} 天</b>` : '<span class="sub">—</span>')(warrantyDays(r))}</td>
      <td class="${sold ? 'hide-t' : ''} ${r.status === '已售出' ? 'hide-m' : ''}">${r.status === '已售出' ? '<span class="sub">—</span>' : suggestHTML(r)}</td>
      ${sold ? `<td class="num ${r.status === '已售出' ? '' : 'hide-m'}" style="white-space:nowrap">${r.status === '已售出' && saleP(r) != null ? `<span class="m-lbl sub">銷售價格 </span><b>${nt(saleP(r))}</b>` : '<span class="sub">—</span>'}</td>` : ''}
      ${prof ? `<td class="num ${r.status === '已售出' ? '' : 'hide-m'}" style="white-space:nowrap">${r.status === '已售出' && saleP(r) != null ? (p => `<span class="m-lbl sub">銷售毛利 </span><b style="color:${p < 0 ? 'var(--red, #e5484d)' : '#2f7a46'}">${nt(p)}</b>`)(saleP(r) - costOf(r)) : '<span class="sub">—</span>'}</td>` : ''}
      <td>${stockBadge(r)}${r.status === '已售出' ? `<div class="sub">${esc(r.saleDate)} ${esc(chBy(r))}</div>` : ''}</td></tr>`).join('')}
    </tbody></table>${moreBtnHTML(stLimit, list.length, 'stMore')}` : `<div class="card empty">${stFam ? stFam + ' 目前' : ''}沒有符合的庫存${stElsewhere()}</div>`);
  bindFams();
  if ($('#stAllHit')) $('#stAllHit').onclick = () => { stStatus = 'all'; stSource = stWh = stFam = stModel = ''; stLimit = LIST_STEP; stockPage(); };
  if ($('#stMore')) $('#stMore').onclick = () => { stLimit += LIST_STEP * 3; drawStock(); };
  $$('[data-sku]').forEach(tr => tr.onclick = e => { if (e.target.closest('.st-ck')) return; stockDrawer(stockCache.find(r => r.sku === tr.dataset.sku)); });
  $$('.st-ck').forEach(td => td.onclick = e => e.stopPropagation());
  $$('[data-ck]').forEach(c => c.onchange = () => { c.checked ? stSel.add(c.dataset.ck) : stSel.delete(c.dataset.ck); c.closest('tr').classList.toggle('sel', c.checked); batchBar(); const a = $('#stAll'); if (a) a.checked = list.every(r => stSel.has(r.sku)); });
  if ($('#stAll')) $('#stAll').onchange = e => { list.forEach(r => e.target.checked ? stSel.add(r.sku) : stSel.delete(r.sku)); drawStock(); };
  batchBar();
}
/* ---------- 批次作業：勾選後下方出現操作列 ---------- */
function batchBar() {
  let bar = $('#stBar');
  const n = stSel.size, admin = canManualIn();
  if (!n || !$('#stTbl') || stView !== 'list') { if (bar) bar.remove(); document.body.style.paddingBottom = ''; return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'stBar'; bar.className = 'st-bar'; document.body.appendChild(bar); }
  document.body.style.paddingBottom = '140px'; // 操作列不要蓋住最後幾台
  bar.innerHTML = `<b>已選 ${n} 台</b>
    <button type="button" class="btn btn-sm" data-ba="status">改狀態</button>
    <button type="button" class="btn btn-sm" data-ba="warehouse">改倉庫</button>
    <button type="button" class="btn btn-sm" data-ba="price">定建議售價</button>
    <button type="button" class="btn btn-sm" data-ba="label">🏷 印標籤</button>
    ${admin ? '<button type="button" class="btn btn-sm" data-ba="box">改原盒</button><button type="button" class="btn btn-sm st-bar-del" data-ba="del">刪除</button>' : ''}
    <button type="button" class="link st-bar-x" data-ba="clear">取消選取</button>`;
  $$('[data-ba]', bar).forEach(b => b.onclick = () => batchDo(b.dataset.ba));
}
/** 單選對話框：回傳選到的值，取消回傳 null */
function pickAsk(title, options, extra = '') {
  return new Promise(res => {
    const w = document.createElement('div');
    w.className = 'ask-wrap';
    w.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true"><p><b>${esc(title)}</b></p>${extra}
      <div class="chips" style="justify-content:center;margin:10px 0 14px">${options.map(o => `<button type="button" class="chip-btn" data-v="${esc(o)}" style="font-size:16px;padding:10px 18px">${esc(o)}</button>`).join('')}</div>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-x>取消</button></div></div>`;
    w.onclick = e => {
      if (e.target === w || e.target.closest('[data-x]')) { w.remove(); return res(null); }
      const b = e.target.closest('[data-v]'); if (b) { w.remove(); res(b.dataset.v); }
    };
    document.body.appendChild(w);
  });
}
/** 輸入金額對話框 */
function priceAsk(title) {
  return new Promise(res => {
    const w = document.createElement('div');
    w.className = 'ask-wrap';
    w.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true"><p><b>${esc(title)}</b></p>
      <input class="input num" inputmode="numeric" placeholder="現金價，例：12000" style="margin:8px 0 6px">
      <input class="input" placeholder="備註（選填），例：外觀 B" style="margin:0 0 4px">
      <p class="small muted" style="margin:0 0 10px">刷卡價依手續費自動計算</p><p class="err" style="margin:0 0 8px"></p>
      <div class="ask-btns"><button type="button" class="btn btn-ghost" data-x>取消</button><button type="button" class="btn btn-dark" data-ok>套用</button></div></div>`;
    const [cash, note] = $$('input', w);
    cash.oninput = () => { cash.value = cash.value.replace(/[^\d]/g, ''); };
    w.onclick = e => {
      if (e.target === w || e.target.closest('[data-x]')) { w.remove(); return res(null); }
      if (e.target.closest('[data-ok]')) { if (!numv(cash.value)) { $('.err', w).textContent = '請填寫現金價'; return cash.focus(); } w.remove(); res({ cash: numv(cash.value), note: note.value.trim() }); }
    };
    document.body.appendChild(w); setTimeout(() => cash.focus(), 50);
  });
}
async function batchDo(act) {
  if (act === 'clear') { stSel.clear(); return drawStock(); }
  const skus = [...stSel], n = skus.length, list = stockCache.filter(r => stSel.has(r.sku));
  if (act === 'label') { // 只印還沒賣掉的，照畫面上的順序
    const L = stockVisible().sort(stByTime).filter(r => stSel.has(r.sku) && r.status !== '已售出');
    if (!L.length) return toast('勾選的都是已售出的機器');
    if (L.length < n) toast(`${n - L.length} 台已售出，不印`);
    return devLabelDialog(L);
  }
  let body = null, msg = '';
  try {
    if (act === 'status') {
      const v = await pickAsk(`把 ${n} 台改成：`, ['在庫', '整理中'], list.some(r => r.status === '已售出') ? '<p class="small muted">已售出的機器不會被改狀態</p>' : '');
      if (!v) return; body = { skus, status: v }; msg = `已把 ${n} 台改成「${v}」`;
    } else if (act === 'warehouse') {
      const v = await pickAsk(`把 ${n} 台移到：`, WAREHOUSES); if (!v) return; body = { skus, warehouse: v }; msg = `已把 ${n} 台移到「${v}」`;
    } else if (act === 'box') {
      const v = await pickAsk(`${n} 台的原盒：`, ['有', '無']); if (!v) return; body = { skus, box: v }; msg = `已把 ${n} 台原盒設為「${v}」`;
    } else if (act === 'del') {
      const reason = await askReason(`刪除勾選的 ${n} 台庫存？\n\n${list.slice(0, 8).map(r => `${r.sku} ${r.model}`).join('\n')}${n > 8 ? `\n…等 ${n} 台` : ''}\n\n刪除後不會出現在庫存與報表。請填寫原因：`, `刪除 ${n} 台`);
      if (!reason) return; body = { skus, del: true, reason }; msg = `已刪除 ${n} 台`;
    } else if (act === 'price') {
      const p = await priceAsk(`${n} 台的建議售價（同一個價格）`); if (!p) return;
      const sold = list.filter(r => r.status === '已售出').map(r => r.sku), use = skus.filter(k => !sold.includes(k));
      if (!use.length) return toast('勾選的都是已售出的機器');
      const res = await api('stockSuggest', { skus: use, mode: 'manual', cash: p.cash, card: '', note: p.note || '批次定價' });
      res.items.forEach(it => { const i = stockCache.findIndex(x => x.sku === it.sku); if (i >= 0) stockCache[i] = it; });
      stSel.clear(); toast(`已把 ${use.length} 台建議售價設為 NT$ ${money(p.cash)}`); return stockPage();
    }
    if (!body) return;
    const res = await api('stockBatch', body);
    if (body.del) stockCache = stockCache.filter(r => !stSel.has(r.sku));
    else res.items.forEach(it => { const i = stockCache.findIndex(x => x.sku === it.sku); if (i >= 0) stockCache[i] = it; });
    stSel.clear();
    toast(msg + ((res.skipped || []).length ? `（${res.skipped.length} 台已售出沒改狀態）` : ''));
    stockPage();
  } catch (x) { if (x.auth) return start(); toast(x.message); }
}
const stockBadge = r => `<span class="pill ${r.status === '在庫' ? whCls(r.warehouse) : r.status === '整理中' ? 'warn' : 'off'}">${esc(r.status)}${r.status === '在庫' && r.warehouse ? '-' + esc(r.warehouse) : ''}</span>`; // 在庫-永和門市；整理中、已售出不加倉庫
function stockDrawer(r) {
  const can = P('edit_stock');
  const d = $('#drawer');
  d.innerHTML = `<div class="d-head"><b>${esc(r.model)}</b>${stockBadge(r)}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card" id="seCard">${canManualIn() || r.status !== '已售出' ? `<div style="display:flex;justify-content:flex-end;gap:8px;margin:-6px 0 2px">${r.status !== '已售出' ? '<button type="button" class="btn btn-ghost btn-sm" id="seLabel">🏷 印標籤</button>' : ''}${canManualIn() ? '<button type="button" class="btn btn-ghost btn-sm" id="seOpen">✏️ 修改／刪除</button>' : ''}</div>` : ''}<dl class="kv" id="seKv"><dt>庫存編號</dt><dd class="num">${esc(r.sku)}</dd><dt>來源</dt><dd>${esc(r.source)}・<a href="${r.source === '宅配' ? '#' : '#intake'}" data-ref="${esc(r.ref)}">${esc(r.ref)}</a></dd>
        <dt>倉庫</dt><dd>${whTag(r.warehouse) || '未指定'}</dd>
        <dt>電池健康度</dt><dd>${r.battery ? esc(r.battery) + '%' : '未記錄'}${r.cycles ? `・循環 ${esc(r.cycles)} 次` : ''}</dd>
        <dt>規格</dt><dd>${esc([r.category, r.capacity, r.color].filter(Boolean).join('・'))}</dd><dt>IMEI／序號</dt><dd class="num">${esc(r.serial || '—')}</dd>
        <dt>原盒</dt><dd>${boxTag(r.box || '無')}</dd>
        <dt>狀況／備註</dt><dd>${esc(r.notes || '—')}</dd>${r.notesOrig && r.notesOrig !== r.notes ? `<dt>入庫時狀況</dt><dd class="sub">${esc(r.notesOrig)}</dd>` : ''}${stockCost() ? `<dt>收購成本</dt><dd class="num">${nt(r.cost)}</dd>${r.prepCost ? `<dt>整理費用</dt><dd class="num">${nt(r.prepCost)}</dd><dt>總成本</dt><dd class="num"><b>${nt(costOf(r))}</b></dd>` : ''}` : ''}<dt>入庫</dt><dd>${esc(r.inAt)}</dd>
        <dt>最後更新</dt><dd>${esc(r.updatedAt)}・${esc(r.updatedBy)}</dd></dl>
        ${r.photos.length ? `<div class="ph-grid" style="margin-top:10px">${r.photos.map(p => `<div class="ph"><img data-photo="${esc(p)}" alt="商品照片"></div>`).join('')}</div>` : ''}
        ${canManualIn() ? seFormHTML(r) : ''}</div>
      ${prepCard(r)}
      ${suggestCard(r)}
      ${can ? `<div class="card"><h3>庫存狀態</h3>
        <div class="chips">${['在庫', '整理中', '已售出'].map(s => `<label class="chip"><input type="radio" name="sst" value="${s}" ${r.status === s ? 'checked' : ''}><span>${s}</span></label>`).join('')}</div>
        <div class="grid2" style="margin-top:12px"><div class="field" style="margin:0"><span>倉庫</span>${whChips('swh', r.warehouse || '')}</div>
          <label class="field" style="margin:0"><span>電池健康度（%）</span><input class="input num" id="sBat" inputmode="numeric" maxlength="3" value="${esc(r.battery || '')}" placeholder="例：86" style="max-width:120px"></label>
          ${hasCycles(r.model) || r.cycles ? `<label class="field" style="margin:0"><span>電池循環次數</span><input class="input num" id="sCyc" inputmode="numeric" maxlength="4" value="${esc(r.cycles || '')}" placeholder="例：412" style="max-width:120px"></label>` : ''}</div>
        <label class="field" style="margin:12px 0 0"><span>狀況／備註</span><textarea class="input" id="sNotes" rows="2" placeholder="例：外觀 B、邊框小刮傷、已換電池">${esc(r.notes || '')}</textarea>
          ${r.notesOrig && r.notesOrig !== r.notes ? `<small class="muted">入庫時：${esc(r.notesOrig)}</small>` : ''}</label>
        <div id="saleBox" ${r.status === '已售出' ? '' : 'hidden'} style="margin-top:12px"><div class="grid2">
          <label class="field"><span>銷售日期</span><input class="input" type="date" id="sDate" value="${esc(r.saleDate || localDay())}"></label>
          ${(() => { const manual = r.channel && !SALE_CHANNELS.includes(r.channel); return `<label class="field"><span>銷售管道</span>
            <select class="input" id="sChSel"><option value="" ${!r.channel ? 'selected' : ''}>請選擇</option>
              ${SALE_CHANNELS.map(c => `<option ${r.channel === c ? 'selected' : ''}>${c}</option>`).join('')}
              <option value="${IN_OTHER}" ${manual ? 'selected' : ''}>其他（自行填寫）</option></select>
            <input class="input" id="sCh" value="${esc(manual ? r.channel : '')}" placeholder="例：露天、Facebook、同業批發" style="margin-top:6px" ${manual ? '' : 'hidden'}></label>`; })()}
          <label class="field" id="sByF" ${r.channel === '門市銷售' ? '' : 'hidden'}><span>銷售人員 *</span>
            <select class="input" id="sBy"><option value="">請選擇</option>${SALE_STAFF.map(n => `<option ${r.saleBy === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="field"><span>銷售價格（NT$）</span><input class="input num" id="sPrice" inputmode="numeric" value="${esc(r.salePrice || r.suggestCash || '')}">
            ${r.suggestCash ? `<span class="small muted" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">帶入建議售價：<button type="button" class="btn btn-ghost btn-sm" data-sp="${r.suggestCash}">現金 ${nt(r.suggestCash)}</button>${r.suggestCard ? `<button type="button" class="btn btn-ghost btn-sm" data-sp="${r.suggestCard}">刷卡 ${nt(r.suggestCard)}</button>` : ''}</span>` : '<span class="small muted" style="display:block;margin-top:6px">這台還沒有建議售價，可到「價格管理 → 建議售價」設定</span>'}</label></div></div></div>` : ''}
    </div>
    ${can ? '<div class="d-foot"><span class="err" id="sErr" style="flex:1;margin:0"></span><button class="btn btn-dark" id="sSave">儲存</button></div>' : ''}`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = closeDrawer;
  if ($('#seLabel', d)) $('#seLabel', d).onclick = () => devLabelDialog([r]);
  loadPhotos(d);
  bindSuggest(d, r, it => { stockDrawer(it); if ($('#stTbl')) drawStock(); });
  bindPrep(d, r);
  if ($('#seOpen', d)) {
    macEdit({ box: $('#seMac', d), capWrap: $('#seCapW', d), capIn: $('#seCap', d), catIn: $('#seCat', d), modelIn: $('#seModel', d), uid: 'se', net: true });
    $('#seOpen', d).onclick = () => { const f = $('#seForm', d); f.hidden = !f.hidden; if (!f.hidden) f.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
    $('#seCancel', d).onclick = () => { $('#seForm', d).hidden = true; };
    const putBack = it => { const i = stockCache.findIndex(x => x.sku === it.sku); if (i >= 0) stockCache[i] = it; };
    $('#seSave', d).onclick = async e => {
      const btn = e.currentTarget, data = seCollect(d, r);
      if (typeof data === 'string') return $('#seErr', d).textContent = data;
      btn.disabled = true; $('#seErr', d).textContent = '';
      try {
        const res = await api('stockEdit', data);
        putBack(res.item); toast('已更新商品資料'); stockDrawer(res.item); if ($('#stTbl')) drawStock();
      } catch (x) { if (x.auth) return start(); $('#seErr', d).textContent = x.message; btn.disabled = false; }
    };
    $('#seDel', d).onclick = async () => {
      const reason = await askReason(`刪除「${[r.model, r.capacity, r.color].filter(Boolean).join(' ')}」（${r.sku}）？\n\n刪除後不會出現在庫存與報表。請填寫原因：`, '刪除');
      if (!reason) return;
      try {
        await api('stockDelete', { sku: r.sku, reason });
        stockCache = stockCache.filter(x => x.sku !== r.sku);
        toast('已刪除 ' + r.sku); closeDrawer(); stockPage();
      } catch (x) { if (x.auth) return start(); toast(x.message); }
    };
  }
  const ref = $('[data-ref]', d);
  ref.onclick = async e => {
    e.preventDefault();
    if (r.source === '宅配') { closeDrawer(); window.openAfterLoad = r.ref; filter = 'all'; location.hash = ''; return; }
    if (!intakes.length) { try { await loadIntakes(); } catch (x) { return toast(x.message); } }
    const o = intakes.find(x => x.id === r.ref); if (o) intakeDrawer(o);
  };
  if (!can) return;
  $$('input[name=sst]', d).forEach(x => x.onchange = () => { $('#saleBox').hidden = x.value !== '已售出'; });
  $$('[data-sp]', d).forEach(b => b.onclick = () => { $('#sPrice').value = b.dataset.sp; });
  $('#sChSel').onchange = e => { const inp = $('#sCh'); inp.hidden = e.target.value !== IN_OTHER; if (!inp.hidden) inp.focus(); $('#sByF').hidden = e.target.value !== '門市銷售'; };
  $('#sSave').onclick = async () => {
    const status = $('input[name=sst]:checked', d).value;
    const chSel = $('#sChSel'), chOther = chSel && chSel.value === IN_OTHER;
    const sale = { date: $('#sDate').value, channel: chOther ? $('#sCh').value.trim() : (chSel ? chSel.value : ''), price: $('#sPrice').value.replace(/[^\d]/g, '') };
    if (status === '已售出' && (!sale.date || !sale.channel || !sale.price)) return $('#sErr').textContent = '請填寫銷售日期、管道與價格';
    if (sale.channel === '門市銷售') sale.by = $('#sBy').value;
    if (status === '已售出' && sale.channel === '門市銷售' && !sale.by) return $('#sErr').textContent = '請選擇銷售人員';
    const sg = status === '已售出' ? null : suggestPending(d, r); // 手動定價有填：一起存
    const seF = $('#seForm', d), seData = seF && !seF.hidden ? seCollect(d, r) : null; // 上方修改表單開著：一起存
    if (typeof seData === 'string') { $('#seErr', d).textContent = seData; return $('#sErr').textContent = seData; }
    const whSel = $('input[name=swh]:checked', d), wh = whSel ? whSel.value : (r.warehouse || '');
    let whChanged = wh !== (r.warehouse || '');
    const batIn = $('#sBat', d), bat = batIn ? batIn.value.replace(/[^\d]/g, '') : (r.battery || '');
    if (bat && (+bat < 1 || +bat > 100)) return $('#sErr').textContent = '電池健康度請填 1–100';
    let batChanged = String(bat) !== String(r.battery || '');
    const cycIn = $('#sCyc', d), cyc = cycIn ? cycIn.value.replace(/[^\d]/g, '') : (r.cycles || '');
    let cycChanged = String(cyc) !== String(r.cycles || '');
    const notesIn = $('#sNotes', d), notes = notesIn ? notesIn.value.trim() : (r.notes || '');
    let notesChanged = notes !== (r.notes || '');
    if (seData) { whChanged = batChanged = cycChanged = notesChanged = false; } // 這些欄位以上方修改表單為準
    if (!sg && !seData && !whChanged && !batChanged && !cycChanged && !notesChanged && status === r.status && status !== '已售出') { closeDrawer(); return; } // 什麼都沒改
    $('#sSave').disabled = true;
    let more = '';
    try {
      if (seData) {
        const res = await api('stockEdit', seData);
        stockCache[stockCache.findIndex(x => x.sku === r.sku)] = res.item;
      }
      if (sg) {
        const res = await api('stockSuggest', { skus: sgSkus(r, sg), ...sg });
        res.items.forEach(it => { const i = stockCache.findIndex(x => x.sku === it.sku); if (i >= 0) stockCache[i] = it; });
        more = sgMore(res);
      }
      if (status !== r.status || status === '已售出' || whChanged || batChanged || cycChanged || notesChanged) {
        const res = await api('stockUpdate', { sku: r.sku, status, sale, expected: r.status, ...(whChanged ? { warehouse: wh } : {}), ...(batChanged ? { battery: bat } : {}), ...(cycChanged ? { cycles: cyc } : {}), ...(notesChanged ? { notes } : {}) });
        stockCache[stockCache.findIndex(x => x.sku === r.sku)] = res.item;
      }
      toast(sg ? `已儲存，建議售價 NT$ ${money(sg.cash)}${more}` : '已儲存'); closeDrawer(); stockPage();
    } catch (e) { if (e.auth) return start(); $('#sErr').textContent = e.message; $('#sSave').disabled = false; }
  };
}
/* ---------- 手動入庫：既有的二手機直接進庫存（不產生收購單、不算收購報表）；只限管理員 ---------- */
const MANUAL_SRC = '手動入庫';
const canManualIn = () => isBoss() || P('manage_users');
const MN_CATS = ['手機', '平板', '筆電', '其他 3C', '其他商品'];
const mnGuess = m => /^iphone/i.test(m) ? '手機' : /^ipad/i.test(m) ? '平板' : /macbook|imac|mac mini|mac studio/i.test(m) ? '筆電' : '其他 3C';
const mnRow = (x = {}) => ({ category: x.category || '手機', model: x.model || '', capacity: x.capacity || '', color: x.color || '', serial: x.serial || '', battery: x.battery || '', cycles: x.cycles || '', box: x.box || '無', cost: x.cost || '', notes: x.notes || '' });
let mn = null; // 草稿：關掉抽屜再打開還在
/** 貼上的清單（Excel 複製＝Tab 分隔，或逗號分隔），每行一台：健康度、容量、循環次數、顏色、IMEI
 *  型號用「這批型號」；某行第一欄是型號（iPhone／iPad…開頭）就用那一行自己的型號。循環次數存進「電池循環次數」 */
const MN_MODEL_RE = /^(iphone|ipad|macbook|imac|mac |apple|airpods|homepod)/i;
function mnParse(text, batchModel = '', batchBox = '無') {
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    let c = (l.includes('\t') ? l.split('\t') : l.split(/[,，]/)).map(x => x.trim());
    if (/健康度|型號|品名|容量|IMEI/i.test(c.join(' ')) && !/\d{6,}/.test(c.join(' '))) return null; // 標題列
    let model = batchModel.trim();
    if (MN_MODEL_RE.test(c[0] || '')) { model = c[0]; c = c.slice(1); }
    return mnRow({ category: mnGuess(model), model, battery: (c[0] || '').replace(/[^\d]/g, '').slice(0, 3), capacity: mnGuess(model) === '平板' ? joinNet(splitNet(capFix(c[1])).gb, splitNet(c[1]).net) : capFix(c[1] || ''),
      cycles: (c[2] || '').replace(/[^\d]/g, '').slice(0, 4), color: c[3] || '', serial: (c[4] || '').replace(/\s/g, ''), box: batchBox });
  }).filter(Boolean);
}
function manualInDrawer() {
  if (!mn) mn = { day: localDay(), status: '在庫', warehouse: lastWh(), rows: [mnRow()] };
  const d = $('#drawer'), cost = showCost();
  const allModels = [...new Set(Object.values(IN_CATS).flat())];
  const draw = () => {
    const n = mn.rows.filter(r => r.model.trim() || r.serial.trim()).length;
    d.innerHTML = `<div class="d-head"><b>＋ 手動入庫</b><button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card"><p class="small muted" style="margin:0 0 10px">既有的二手機直接入庫：不產生收購單、不算進收購報表，來源標「手動入庫」。同一個 IMEI／序號不能重複入庫，可以分好幾次慢慢入。</p>
        <div class="grid2"><label class="field"><span>入庫日期</span><input class="input" type="date" id="mnDay" value="${esc(mn.day)}"></label>
          <div class="field"><span>庫存狀態</span><div class="chips">${['在庫', '整理中'].map(s => `<label class="chip"><input type="radio" name="mnSt" value="${s}" ${mn.status === s ? 'checked' : ''}><span>${s}</span></label>`).join('')}</div></div>
          <div class="field" data-mwh><span>入庫倉庫 *</span>${whChips('mnWh', mn.warehouse)}</div></div></div>
      <details class="card" ${mn.rows.length <= 1 && !mn.rows[0].model ? 'open' : ''}><summary><b>📋 貼上清單（選用）</b></summary>
        <p class="small muted" style="margin:8px 0">從 Excel／Google 試算表複製貼上，每行一台。欄位順序：<b>健康度、容量、循環次數、顏色、IMEI</b>（沒有的欄位留空）</p>
        <label class="field"><span>這批型號 *</span><input class="input" id="mnBatchModel" list="mnModels" value="${esc(mn.batchModel || '')}" placeholder="例：iPhone 13 Pro（整批共用；某行第一欄是型號就用那行的）"></label>
        <div class="field"><span>這批原盒</span><div class="chips">${['有', '無'].map(v => `<label class="chip"><input type="radio" name="mnBatchBox" value="${v}" ${(mn.batchBox || '無') === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
        <textarea class="input" id="mnPaste" rows="5" placeholder="86	256GB	412	天峰藍	351234567890123"></textarea>
        <button type="button" class="btn btn-ghost btn-sm" id="mnParse" style="margin-top:8px">帶入下方清單</button></details>
      <datalist id="mnModels">${allModels.map(m => `<option value="${esc(m)}">`).join('')}</datalist>
      ${mn.rows.map((r, i) => `<div class="card mn-row" data-mi="${i}">
        <h3 style="display:flex;justify-content:space-between;margin-bottom:8px">第 ${i + 1} 台${mn.rows.length > 1 ? `<button type="button" class="link" data-mdel="${i}" style="font-size:13px">移除</button>` : ''}</h3>
        <div class="chips" style="margin-bottom:8px">${MN_CATS.map(c => `<label class="chip"><input type="radio" name="mc${i}" data-mc value="${c}" ${r.category === c ? 'checked' : ''}><span>${c}</span></label>`).join('')}</div>
        <div class="grid2">
          <label class="field"><span>型號 *</span><input class="input" data-mf="model" list="mnModels" value="${esc(r.model)}" placeholder="例：iPhone 13 Pro"></label>
          <label class="field" data-capf ${['筆電', '平板'].includes(r.category) ? 'hidden' : ''}><span>容量／規格</span><input class="input" data-mf="capacity" value="${esc(r.capacity)}" placeholder="例：256GB"></label>
          <label class="field"><span>顏色</span><input class="input" data-mf="color" value="${esc(r.color)}"></label>
          <div data-macbox style="grid-column:1/-1" hidden></div>
          <label class="field"><span>IMEI／序號</span><input class="input num" data-mf="serial" value="${esc(r.serial)}" autocomplete="off" spellcheck="false"></label>
          <label class="field"><span>電池健康度（%）</span><input class="input num" data-mf="battery" inputmode="numeric" maxlength="3" value="${esc(r.battery)}" placeholder="例：86"></label>
          <div class="field"><span>原盒</span><div class="chips">${['有', '無'].map(v => `<label class="chip"><input type="radio" name="mbox${i}" data-mbox value="${v}" ${r.box === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
          <label class="field" data-cycf ${hasCycles(r.model) || r.cycles ? '' : 'hidden'}><span>電池循環次數</span><input class="input num" data-mf="cycles" inputmode="numeric" maxlength="4" value="${esc(r.cycles)}" placeholder="例：412"></label>
          ${cost ? `<label class="field"><span>成本（NT$）</span><input class="input num" data-mf="cost" inputmode="numeric" value="${esc(r.cost)}" placeholder="收購成本"></label>` : ''}
          <label class="field"><span>狀況／備註</span><input class="input" data-mf="notes" value="${esc(r.notes)}" placeholder="例：電池 86%、邊框小刮傷"></label>
        </div></div>`).join('')}
      <button type="button" class="btn btn-ghost btn-block" id="mnAdd">＋ 再加一台</button>
    </div>
    <div class="d-foot"><button type="button" class="link" id="mnClear" style="margin-right:auto">清空</button><span class="err" id="mnErr" style="flex:1;margin:0 8px"></span><button class="btn btn-dark" id="mnSave" ${n ? '' : 'disabled'}>入庫 ${n} 台</button></div>`;
    $('.d-close', d).onclick = closeDrawer;
    $('#mnDay', d).onchange = e => { mn.day = e.target.value; };
    $$('input[name=mnSt]', d).forEach(x => x.onchange = () => { mn.status = x.value; });
    $$('input[name=mnWh]', d).forEach(x => x.onchange = () => { mn.warehouse = x.value; saveWh(x.value); $('#mnErr', d).textContent = ''; });
    const cnt = () => { const k = mn.rows.filter(r => r.model.trim() || r.serial.trim()).length; const b = $('#mnSave', d); b.textContent = `入庫 ${k} 台`; b.disabled = !k; };
    $$('[data-mi]', d).forEach(card => {
      const r = mn.rows[+card.dataset.mi];
      const spec = () => { const box = $('[data-macbox]', card), pick = ['筆電', '平板'].includes(r.category); macBox(box, r, 'mn' + card.dataset.mi); tabBox(box, r, 'mn' + card.dataset.mi, () => { $('#mnErr', d).textContent = ''; }); $('[data-capf]', card).hidden = pick; box.hidden = !pick; $('[data-mf=capacity]', card).value = r.capacity; };
      spec();
      $('[data-mf=model]', card).onchange = () => { if (r.category === '筆電') { macModel(r); spec(); } }; // 型號打完／選好
      $$('[data-mf]', card).forEach(el => el.oninput = () => {
        const f = el.dataset.mf; const numF = ['cost', 'battery', 'cycles'].includes(f); r[f] = numF ? el.value.replace(/[^\d]/g, '') : el.value; if (numF && el.value !== r[f]) el.value = r[f];
        if (f === 'model') { const cf = $('[data-cycf]', card); if (cf) cf.hidden = !(hasCycles(r.model) || r.cycles); }
        if (f === 'model' && !r._catSet) { const g = mnGuess(r.model); if (g !== r.category) { r.category = g; $$('[data-mc]', card).forEach(x => { x.checked = x.value === g; }); spec(); } }
        if (f === 'model' && r.category === '筆電') spec();
        cnt();
      });
      $$('[data-mc]', card).forEach(x => x.onchange = () => { r.category = x.value; r._catSet = 1; spec(); });
      $$('[data-mbox]', card).forEach(x => x.onchange = () => { r.box = x.value; });
    });
    $$('[data-mdel]', d).forEach(b => b.onclick = () => { mn.rows.splice(+b.dataset.mdel, 1); draw(); });
    $('#mnAdd', d).onclick = () => { mn.rows.push(mnRow()); draw(); $$('.mn-row', d).pop()?.scrollIntoView({ behavior: 'smooth' }); $$('.mn-row [data-mf=model]', d).pop()?.focus({ preventScroll: true }); };
    $('#mnBatchModel', d).oninput = e => { mn.batchModel = e.target.value; };
    $$('input[name=mnBatchBox]', d).forEach(x => x.onchange = () => { mn.batchBox = x.value; });
    $('#mnParse', d).onclick = () => {
      const add = mnParse($('#mnPaste', d).value, mn.batchModel || '', mn.batchBox || '無');
      if (!add.length) return toast('沒有讀到資料，請確認每行一台');
      if (add.some(r => !r.model)) { $('#mnBatchModel', d).focus(); return toast('請先填「這批型號」'); }
      mn.rows = mn.rows.filter(r => r.model.trim() || r.serial.trim()).concat(add);
      draw(); toast(`已帶入 ${add.length} 台，請檢查後按「入庫」`);
    };
    $('#mnClear', d).onclick = async () => { if (await ask('清空這次要入庫的清單？', '清空')) { mn = null; manualInDrawer(); } };
    $('#mnSave', d).onclick = async e => {
      const rows = mn.rows.filter(r => r.model.trim() || r.serial.trim());
      if (!WAREHOUSES.includes(mn.warehouse)) { $('[data-mwh]', d).scrollIntoView({ behavior: 'smooth', block: 'center' }); return $('#mnErr', d).textContent = '請選擇入庫倉庫'; }
      const bad = rows.findIndex(r => !r.model.trim());
      if (bad >= 0) return $('#mnErr', d).textContent = `第 ${mn.rows.indexOf(rows[bad]) + 1} 台沒有填型號`;
      const noNet = rows.find(r => r.category === '平板' && !splitNet(r.capacity).net);
      if (noNet) {
        const k = mn.rows.indexOf(noNet), el = $(`[data-mi="${k}"] [data-netf]`, d);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('need-fix'); void el.offsetWidth; el.classList.add('need-fix'); }
        return $('#mnErr', d).textContent = `請選擇第 ${k + 1} 台的網路版本（Wi-Fi 或 LTE）`;
      }
      const ser = rows.map(r => r.serial.trim().toUpperCase()).filter(Boolean), dup = ser.find((s, i) => ser.indexOf(s) !== i);
      if (dup) return $('#mnErr', d).textContent = `IMEI／序號 ${dup} 重複了`;
      if (rows.length > 100) return $('#mnErr', d).textContent = '一次最多 100 台，請分批入庫';
      if (!(await ask(`入庫 ${rows.length} 台到「${mn.warehouse}」（${mn.status}，入庫日期 ${mn.day}）？`, '入庫'))) return;
      const btn = $('#mnSave', d); btn.disabled = true; btn.textContent = '入庫中…'; $('#mnErr', d).textContent = '';
      try {
        const res = await api('stockManualAdd', { status: mn.status, warehouse: mn.warehouse, inDate: mn.day, items: rows.map(r => ({ category: r.category, model: r.model.trim(), capacity: r.capacity.trim(), color: r.color.trim(), serial: r.serial.trim(), battery: r.battery, cycles: r.cycles, box: r.box || '', cost: numv(r.cost), notes: r.notes.trim() })).map(x => ({ ...x, capacity: capFix(x.capacity) })) });
        stockCache = res.items.slice().reverse().concat(stockCache || []);
        mn = null; closeDrawer(); stockPage();
        toast(`已入庫 ${res.items.length} 台（${res.ref}）`);
      } catch (x) { if (x.auth) return start(); $('#mnErr', d).textContent = x.message; btn.disabled = false; btn.textContent = `入庫 ${rows.length} 台`; }
    };
  };
  d.classList.add('show', 'wide'); $('#scrim').classList.add('show');
  draw();
}

/** 原盒標籤：有＝黑底白字、無＝灰底 */
const boxTag = v => v === '有' ? '<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:#1d1d1f;color:#fff;font-weight:700;font-size:13px">有</span>'
  : '<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:#e5e5ea;color:#6e6e73;font-weight:700;font-size:13px">無</span>';
/** 修改表單的內容；有錯回傳錯誤文字（上方「儲存修改」和抽屜最下面的「儲存」共用） */
function seCollect(d, r) {
  const v = id => ($(id, d) ? $(id, d).value.trim() : '');
  if (!v('#seModel')) return '請填寫型號';
  const bat = v('#seBat').replace(/[^\d]/g, '');
  if (bat && (+bat < 1 || +bat > 100)) return '電池健康度請填 1–100';
  return { sku: r.sku, model: v('#seModel'), category: v('#seCat'), capacity: v('#seCap'), color: v('#seColor'), serial: v('#seSerial').replace(/\s/g, ''),
    warehouse: v('#seWh'), battery: bat, cycles: v('#seCyc').replace(/[^\d]/g, ''), box: v('#seBox'), notes: v('#seNotes'), inDate: v('#seDay'), ...($('#seCost', d) ? { cost: v('#seCost').replace(/[^\d]/g, '') } : {}) };
}
/** 管理員：庫存資料卡的修改表單（資料卡上每一欄都能改） */
function seFormHTML(r) {
  const cats = ['手機', '平板', '筆電', '其他 3C', '其他商品'];
  const f = (label, id, val, extra = '') => `<label class="field"><span>${label}</span><input class="input" id="${id}" value="${esc(val == null ? '' : val)}" ${extra}></label>`;
  return `<div id="seForm" hidden style="margin-top:10px;border-top:1px solid var(--line, #e5e5ea);padding-top:12px">
    <div class="grid2">
      ${f('型號 *', 'seModel', r.model, 'list="seModels"')}
      <label class="field"><span>類別</span><select class="input" id="seCat">${cats.map(c => `<option ${r.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <div id="seCapW">${f('容量／規格', 'seCap', r.capacity)}</div>
      ${f('顏色', 'seColor', r.color)}
      <div id="seMac" style="grid-column:1/-1"></div>
      ${f('IMEI／序號', 'seSerial', r.serial, 'autocomplete="off" spellcheck="false"')}
      <label class="field"><span>倉庫</span><select class="input" id="seWh"><option value="">未指定</option>${WAREHOUSES.map(w => `<option ${r.warehouse === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
      ${f('電池健康度（%）', 'seBat', r.battery, 'inputmode="numeric" maxlength="3"')}
      ${f('電池循環次數', 'seCyc', r.cycles, 'inputmode="numeric" maxlength="4"')}
      <label class="field"><span>原盒</span><select class="input" id="seBox">${['無', '有'].map(v => `<option ${(r.box || '無') === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      ${showCost() ? f('收購成本（NT$）', 'seCost', r.cost, 'inputmode="numeric"') : ''}
      ${f('入庫日期', 'seDay', String(r.inAt || '').slice(0, 10), 'type="date"')}
    </div>
    <label class="field"><span>狀況／備註</span><textarea class="input" id="seNotes" rows="2">${esc(r.notes || '')}</textarea></label>
    <datalist id="seModels">${[...new Set(Object.values(IN_CATS).flat())].map(m => `<option value="${esc(m)}">`).join('')}</datalist>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button type="button" class="btn btn-dark btn-sm" id="seSave">儲存修改</button>
      <button type="button" class="btn btn-ghost btn-sm" id="seCancel">取消</button>
      <button type="button" class="btn btn-ghost btn-sm" id="seDel" style="color:var(--red, #e5484d);margin-left:auto">🗑 刪除這件庫存</button></div>
    <p class="err" id="seErr" style="margin:6px 0 0"></p>
    <p class="small muted" style="margin:4px 0 0">只限管理員。修改與刪除都會記到操作紀錄；刪除後不會出現在庫存與報表，資料仍保留在試算表。</p></div>`;
}

/* ---------- 整理費用：收購後整理（換電池、換螢幕、整新…）的花費，算進成本 ---------- */
const PREP_QUICK = ['換電池', '換螢幕', '換背蓋', '換鏡頭', '清潔整新', '保護貼／配件'];
function prepCard(r) {
  if (!(P('edit_stock') || showCost()) || r.prepCost == null) return '';
  const list = r.prepItems || [];
  return `<div class="card" id="prepCard"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">🔧 整理費用</h3>${P('edit_stock') ? '<button type="button" class="btn btn-ghost btn-sm" id="prepEdit">✏️ 登記／修改</button>' : ''}</div>
    ${list.length ? `<table class="rep-price" style="margin-top:8px">${list.map(x => `<tr><td>${esc(x.name)}${x.note ? `<div class="sub">${esc(x.note)}</div>` : ''}<div class="sub">${esc((x.at || '').slice(0, 10))}・${esc(x.by || '')}</div></td><td>${nt(x.amount)}</td></tr>`).join('')}
      <tr class="sub"><td>整理費用合計</td><td>${nt(r.prepCost)}</td></tr></table>
      ${stockCost() ? `<p class="small" style="margin:8px 0 0">總成本 ${nt(r.cost)} ＋ ${nt(r.prepCost)} ＝ <b>${nt(costOf(r))}</b>${r.status === '已售出' && r.salePrice ? `・毛利 <b>${nt((r.salePrice || 0) - costOf(r))}</b>` : ''}</p>` : ''}`
      : '<p class="small muted" style="margin:8px 0 0">還沒有整理費用。換電池、換螢幕、整新等花費登記在這裡，會算進成本，毛利才正確。</p>'}</div>`;
}
function bindPrep(d, r) {
  const b = $('#prepEdit', d); if (!b) return;
  b.onclick = () => {
    const items = (r.prepItems || []).map(x => ({ ...x }));
    const box = $('#prepCard', d);
    const draw = () => {
      const total = items.reduce((t, x) => t + (numv(x.amount) || 0), 0);
      box.innerHTML = `<h3>🔧 整理費用</h3>
        <div class="chips" style="margin-bottom:10px">${PREP_QUICK.map(q => `<button type="button" class="chip-btn" data-q="${esc(q)}">＋ ${esc(q)}</button>`).join('')}</div>
        ${items.map((x, i) => `<div class="rp-item" style="grid-template-columns:1fr 110px 30px"><input class="input" data-pn="${i}" value="${esc(x.name)}" placeholder="項目，例：換電池"><input class="input num" data-pa="${i}" inputmode="numeric" value="${esc(x.amount || '')}" placeholder="金額"><button type="button" class="ph-del static" data-pd="${i}" aria-label="刪除">✕</button>
          <input class="input" data-pnote="${i}" value="${esc(x.note || '')}" placeholder="備註（選填），例：副廠電池、外包店家" style="grid-column:1 / -1;font-size:14px;padding:8px 12px"></div>`).join('') || '<p class="small muted">按上面的項目，或「＋ 自訂項目」新增</p>'}
        <button type="button" class="link" id="prepAdd">＋ 自訂項目</button>
        <p style="margin:10px 0 0">整理費用合計：<b class="num">${nt(total)}</b>${stockCost() ? `　總成本：<b class="num">${nt((Number(r.cost) || 0) + total)}</b>` : ''}</p>
        <p class="err" id="prepErr" style="margin:6px 0 0"></p>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px"><button type="button" class="btn btn-ghost btn-sm" id="prepCancel">取消</button><button type="button" class="btn btn-dark btn-sm" id="prepSave">儲存整理費用</button></div>`;
      const keep = () => $$('[data-pn]', box).forEach(el => { const i = +el.dataset.pn; items[i].name = el.value; items[i].amount = $(`[data-pa="${i}"]`, box).value; items[i].note = $(`[data-pnote="${i}"]`, box).value; });
      const redraw = (focusLast) => { const y = $('.d-body', d).scrollTop; draw(); $('.d-body', d).scrollTop = y; if (focusLast) { const el = $$('[data-pa]', box).pop(); if (el) el.focus({ preventScroll: true }); } };
      $$('[data-q]', box).forEach(q => q.onclick = () => { keep(); items.push({ name: q.dataset.q, amount: '' }); redraw(true); });
      $('#prepAdd', box).onclick = () => { keep(); items.push({ name: '', amount: '' }); redraw(); const el = $$('[data-pn]', box).pop(); if (el) el.focus({ preventScroll: true }); };
      $$('[data-pd]', box).forEach(x => x.onclick = () => { keep(); items.splice(+x.dataset.pd, 1); redraw(); });
      $$('[data-pa]', box).forEach(el => el.oninput = () => { keep(); const t = items.reduce((s2, x) => s2 + (numv(x.amount) || 0), 0); const p = $('p b.num', box); if (p) p.textContent = nt(t); });
      $('#prepCancel', box).onclick = () => { box.outerHTML = prepCard(r); bindPrep(d, r); };
      $('#prepSave', box).onclick = async e => {
        keep();
        const list = items.filter(x => x.name || x.amount).map(x => ({ ...x, amount: numv(x.amount) }));
        if (list.some(x => !x.name)) return ($('#prepErr', box).textContent = '請填寫項目名稱');
        if (list.some(x => !(x.amount > 0))) return ($('#prepErr', box).textContent = '請填寫每一項的金額');
        const btn = e.currentTarget; btn.disabled = true;
        try {
          const res = await api('stockPrep', { sku: r.sku, items: list });
          stockCache[stockCache.findIndex(x => x.sku === r.sku)] = res.item;
          toast('已儲存整理費用'); stockDrawer(res.item); if ($('#stTbl')) drawStock();
        } catch (x) { if (x.auth) return start(); $('#prepErr', box).textContent = x.message; btn.disabled = false; }
      };
    };
    draw();
  };
}
function exportCsv() {
  const cell = v => { const s = String(v ?? ''); return '"' + (/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };
  const cost = stockCost();
  const head = ['庫存編號', '倉庫', '來源', '來源單號', '入庫時間', '類別', '品名型號', '容量', '顏色', '電池健康度', '電池循環次數', 'IMEI序號', '狀況', '原盒', ...(cost ? ['收購成本', '整理費用', '總成本'] : []), '建議售價現金', '建議售價刷卡', '庫存狀態', '銷售日期', '銷售管道', '銷售人員', '銷售價格'];
  const rows = stockVisible().map(r => [r.sku, r.warehouse || '', r.source, r.ref, r.inAt, r.category, r.model, r.capacity, r.color, r.battery ? r.battery + '%' : '', r.cycles || '', r.serial, r.notes, r.box || '無', ...(cost ? [r.cost, r.prepCost || 0, costOf(r)] : []), r.suggestCash || '', r.suggestCard || '', r.status, r.saleDate, r.channel, r.saleBy || '', r.salePrice ?? '']);
  const blob = new Blob(['﻿' + [head, ...rows].map(x => x.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `庫存盤點-${localDay()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ============================== 報表（日報表／日收購表／明細） ============================== */
let rpFrom = '', rpTo = '', rpView = 'daily', rpDetail = 'buy', rpData = null;
const dayOf = s => String(s || '').slice(0, 10);
const ymd = t => t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00'); t.setDate(t.getDate() + n); return ymd(t); };
function rpPreset(k) {
  const t = localDay();
  if (k === 'yday') { const y = addDays(t, -1); return [y, y]; }
  if (k === 'week') { const dow = (new Date(t + 'T00:00:00').getDay() + 6) % 7; return [addDays(t, -dow), t]; }
  if (k === 'month') return [t.slice(0, 8) + '01', t];
  if (k === 'lmonth') { const last = addDays(t.slice(0, 8) + '01', -1); return [last.slice(0, 8) + '01', last]; }
  return [t, t];
}
function csvDownload(name, head, rows) {
  const cell = v => { const s = String(v ?? ''); return '"' + (/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };
  const blob = new Blob(['﻿' + [head, ...rows].map(x => x.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function reportPage(refresh) {
  if (!rpFrom) [rpFrom, rpTo] = rpPreset('today');
  if (refresh || !rpData) {
    app.innerHTML = pagesNav('report') + '<div class="spinner"></div>';
    try {
      const [st, it, ords, reps] = await Promise.all([api('stockList'), api('intakeList'),
        freshOrders().catch(() => []),
        api('repairList').then(r => r.repairs, () => [])]);
      rpData = { stock: st.items, intakes: it.intakes, orders: ords, repairs: reps };
      stockCache = st.items; intakes = it.intakes;
    } catch (e) { if (e.auth) return start(); app.innerHTML = pagesNav('report') + `<div class="card empty">${esc(e.message)}</div>`; return; }
    if (refresh) toast('已更新');
  }
  const presets = [['today', '今天'], ['yday', '昨天'], ['week', '本週'], ['month', '本月'], ['lmonth', '上月']];
  const on = k => { const [f, t] = rpPreset(k); return f === rpFrom && t === rpTo; };
  app.innerHTML = `${pagesNav('report')}
    <div class="card rp-bar">
      <div class="tabs">${presets.map(([k, l]) => `<button data-pre="${k}" class="${on(k) ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="rp-dates"><input class="input" type="date" id="rpFrom" value="${rpFrom}"><span>至</span><input class="input" type="date" id="rpTo" value="${rpTo}"></div>
    </div>
    <div class="tabs st-view">${[['daily', '📅 日報表'], ['tx', '🧾 收購日報'], ['saleday', '💰 銷售日報'], ['fixday', '🔧 維修日報'], ['detail', '📋 明細']].map(([k, l]) => `<button data-rv="${k}" class="${rpView === k ? 'on' : ''}">${l}</button>`).join('')}
      <button id="rpPrint" style="margin-left:auto">🖨 列印／下載 PDF</button><button id="rpCsv">⬇ 匯出 CSV</button></div>
    <div id="rpBody"></div>`;
  $$('[data-pre]').forEach(b => b.onclick = () => { [rpFrom, rpTo] = rpPreset(b.dataset.pre); reportPage(); });
  const setRange = () => { const f = $('#rpFrom').value, t = $('#rpTo').value; if (!f || !t) return; [rpFrom, rpTo] = f <= t ? [f, t] : [t, f]; reportPage(); };
  $('#rpFrom').onchange = setRange; $('#rpTo').onchange = setRange;
  $$('[data-rv]').forEach(b => b.onclick = () => { rpView = b.dataset.rv; reportPage(); });
  $('#rpPrint').onclick = () => rpPrintDialog();
  drawRpt();
}
/** 依期間整理：收購（依入庫日）、交易（依單號）、銷售（依銷售日） */
function rpCompute() {
  const { stock, intakes: ins, orders: ords } = rpData;
  const inR = d => d && d >= rpFrom && d <= rpTo;
  const buys = stock.filter(r => r.source !== MANUAL_SRC && inR(dayOf(r.inAt))).sort((a, b) => a.inAt.localeCompare(b.inAt)); // 手動入庫的既有庫存不是收購
  const sales = stock.filter(r => r.status === '已售出' && inR(dayOf(r.saleDate))).sort((a, b) => String(a.saleDate).localeCompare(String(b.saleDate)));
  const txm = {};
  buys.forEach(r => {
    const t = txm[r.ref] = txm[r.ref] || { ref: r.ref, source: r.source, time: r.inAt, items: [], amount: 0 };
    t.items.push(r); t.amount += r.cost || 0; if (r.inAt < t.time) t.time = r.inAt;
  });
  const tx = Object.values(txm).map(t => {
    if (t.source === '門市') {
      const o = ins.find(x => x.id === t.ref) || {};
      return { ...t, seller: o.seller || '', payment: o.payment || '', staff: o.staff || '', remit: o.payment === '轉帳' ? o.remit : '' };
    }
    const o = ords.find(x => x.id === t.ref) || {};
    return { ...t, seller: o.name || '', payment: '轉帳', staff: t.items[0].updatedBy || '', remit: o.status ? (o.status === '已付款' ? '已付款' : '待匯款') : '' };
  }).sort((a, b) => a.time.localeCompare(b.time));
  const fixes = (rpData.repairs || []).filter(o => o.status === '已取件' && inR(dayOf(o.pickupAt))).sort((a, b) => a.pickupAt.localeCompare(b.pickupAt));
  const takes = (rpData.repairs || []).filter(o => inR(dayOf(o.createdAt))).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))); // 維修收件
  return { buys, sales, tx, fixes, takes };
}
function drawRpt() {
  const { buys, sales, tx, fixes, takes } = rpCompute();
  const fixProfit = o => (o.fee || 0) - (o.partsCost || 0);
  const box = $('#rpBody');
  const range = rpFrom === rpTo ? rpFrom : `${rpFrom} ～ ${rpTo}`;
  const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
  // 總覽
  const head = `<div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="stat" style="--c:#0A84FF"><div class="n num">${tx.length}</div><div class="l">收購筆數（${buys.length} 件）</div></div>
      <div class="stat" style="--c:#30D158"><div class="n num">${nt(sum(buys, r => r.cost))}</div><div class="l">收購金額</div></div>
      <div class="stat" style="--c:#1d1d1f"><div class="n num">${sales.length}</div><div class="l">售出件數</div></div>
      <div class="stat" style="--c:#BF5AF2"><div class="n num">${nt(sum(sales, r => r.salePrice))}</div><div class="l">銷售金額</div></div>
      ${showProfit() ? `<div class="stat" style="--c:#FF9F0A"><div class="n num">${nt(sum(sales, r => (r.salePrice || 0) - costOf(r)))}</div><div class="l">銷售毛利</div></div>` : ''}
      <div class="stat" style="--c:#64D2FF"><div class="n num">${nt(sum(fixes, o => o.fee))}</div><div class="l">維修收入（${fixes.length} 件）</div></div>
      ${showProfit() ? `<div class="stat" style="--c:#FF375F"><div class="n num">${nt(sum(fixes, fixProfit))}</div><div class="l">維修毛利</div></div>` : ''}
      ${showProfit() ? `<div class="stat" id="rpGross" style="--c:#2f7a46"><div class="n num" style="color:#2f7a46">${nt(sum(sales, r => (r.salePrice || 0) - costOf(r)) + sum(fixes, fixProfit))}</div><div class="l"><b>總毛利</b></div></div>` : ''}
    </div><p class="small muted" style="margin:-6px 4px 10px">期間：${esc(range)}・收購以入庫時間計（宅配為客戶同意報價日），銷售以銷售日期計${showProfit() ? '・總毛利＝銷售毛利＋維修毛利' : ''}</p>`;
  let html = '', csv = null;
  if (rpView === 'daily') {
    const days = [];
    const n = Math.round((new Date(rpTo) - new Date(rpFrom)) / 864e5);
    for (let i = n; i >= 0; i--) days.push(addDays(rpFrom, i));
    const rows = days.map(d => {
      const b = buys.filter(r => dayOf(r.inAt) === d), t = tx.filter(x => dayOf(x.time) === d), s = sales.filter(r => dayOf(r.saleDate) === d), f = fixes.filter(o => dayOf(o.pickupAt) === d);
      return { d, tx: t.length, items: b.length, store: sum(b.filter(r => r.source === '門市'), r => r.cost), home: sum(b.filter(r => r.source !== '門市'), r => r.cost),
        cash: sum(t.filter(x => x.payment === '現金'), x => x.amount), transfer: sum(t.filter(x => x.payment !== '現金'), x => x.amount),
        sold: s.length, rev: sum(s, r => r.salePrice), profit: sum(s, r => (r.salePrice || 0) - costOf(r)),
        fix: f.length, fixRev: sum(f, o => o.fee), fixProfit: sum(f, fixProfit) };
    }).filter(r => n <= 62 || r.tx || r.sold || r.fix);
    const T = rows.reduce((a, r) => { Object.keys(r).forEach(k => { if (k !== 'd') a[k] = (a[k] || 0) + r[k]; }); return a; }, {});
    const m = v => v ? money(v) : '—';
    html = `<div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>日期</th><th class="r">收購筆數</th><th class="r">件數</th><th class="r">門市收購</th><th class="r">宅配收購</th><th class="r">收購合計</th><th class="r">現金</th><th class="r">轉帳</th><th class="r">售出</th><th class="r">銷售金額</th><th class="r">銷售毛利</th><th class="r">維修件數</th><th class="r">維修收入</th><th class="r">維修毛利</th></tr></thead><tbody>
      ${rows.map(r => `<tr data-day="${r.d}" class="${r.tx || r.sold || r.fix ? '' : 'zero'}"><td><b>${r.d.slice(5)}</b> <span class="sub">${'日一二三四五六'[new Date(r.d + 'T00:00:00').getDay()]}</span></td><td class="r num">${r.tx || '—'}</td><td class="r num">${r.items || '—'}</td><td class="r num">${m(r.store)}</td><td class="r num">${m(r.home)}</td><td class="r num"><b>${m(r.store + r.home)}</b></td><td class="r num">${m(r.cash)}</td><td class="r num">${m(r.transfer)}</td><td class="r num">${r.sold || '—'}</td><td class="r num">${m(r.rev)}</td><td class="r num">${m(r.profit)}</td><td class="r num">${r.fix || '—'}</td><td class="r num">${m(r.fixRev)}</td><td class="r num">${m(r.fixProfit)}</td></tr>`).join('')}
      <tr class="st-tot"><td><b>合計</b></td><td class="r num"><b>${T.tx || 0}</b></td><td class="r num">${T.items || 0}</td><td class="r num">${money(T.store || 0)}</td><td class="r num">${money(T.home || 0)}</td><td class="r num"><b>${money((T.store || 0) + (T.home || 0))}</b></td><td class="r num">${money(T.cash || 0)}</td><td class="r num">${money(T.transfer || 0)}</td><td class="r num">${T.sold || 0}</td><td class="r num">${money(T.rev || 0)}</td><td class="r num"><b>${money(T.profit || 0)}</b></td><td class="r num">${T.fix || 0}</td><td class="r num">${money(T.fixRev || 0)}</td><td class="r num"><b>${money(T.fixProfit || 0)}</b></td></tr>
      </tbody></table></div><p class="small muted" style="margin:8px 4px">點日期可看當天的收購單</p>`;
    csv = [`日報表_${rpFrom}_${rpTo}.csv`, ['日期', '收購筆數', '收購件數', '門市收購', '宅配收購', '收購合計', '現金', '轉帳', '售出件數', '銷售金額', '銷售毛利', '維修件數', '維修收入', '維修毛利'],
      rows.slice().reverse().map(r => [r.d, r.tx, r.items, r.store, r.home, r.store + r.home, r.cash, r.transfer, r.sold, r.rev, r.profit, r.fix, r.fixRev, r.fixProfit])];
  } else if (rpView === 'tx') {
    const days = [...new Set(tx.map(x => dayOf(x.time)))].sort().reverse();
    html = days.length ? days.map(d => { const list = tx.filter(x => dayOf(x.time) === d).reverse(); return `<div class="rp-day"><div class="rp-dh"><b>${d}</b><span>${list.length} 筆・${list.reduce((t, x) => t + x.items.length, 0)} 件・NT$ ${money(sum(list, x => x.amount))}</span></div>
      <div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>時間</th><th>單號</th><th>來源</th><th>出售人</th><th>商品</th><th class="r">金額</th><th>付款</th><th>經手人</th></tr></thead><tbody>
      ${list.map(x => `<tr data-ref="${esc(x.ref)}" data-src="${esc(x.source)}"><td class="num">${esc(x.time.slice(11, 16))}</td><td class="num">${esc(x.ref)}</td><td><span class="pill ${x.source === '宅配' ? '' : 'off'}">${esc(x.source)}</span></td><td>${esc(x.seller || '—')}</td>
        <td>${x.items.map(r => esc([r.model, r.capacity].filter(Boolean).join(' '))).join('<br>')}</td><td class="r num"><b>${money(x.amount)}</b></td><td>${esc(x.payment)}${x.remit && x.remit !== '已付款' ? `<div class="sub">${esc(x.remit)}</div>` : ''}</td><td>${esc(x.staff || '—')}</td></tr>`).join('')}
      </tbody></table></div></div>`; }).join('') : '<div class="card empty">這段期間沒有收購</div>';
    csv = [`日收購表_${rpFrom}_${rpTo}.csv`, ['日期時間', '單號', '來源', '出售人', '商品', '件數', '金額', '付款方式', '匯款狀態', '經手人'],
      tx.map(x => [x.time, x.ref, x.source, x.seller, x.items.map(r => [r.model, r.capacity, r.color].filter(Boolean).join(' ')).join('；'), x.items.length, x.amount, x.payment, x.remit, x.staff])];
  } else if (rpView === 'saleday') { // 銷售日報：依銷售日期分天，每台一列
    const pf = showProfit(), gp = r => (r.salePrice || 0) - costOf(r), m0 = v => Number(v || 0).toLocaleString('en-US'); // 毛利 0 也顯示 0
    const days = [...new Set(sales.map(r => dayOf(r.saleDate)))].sort().reverse();
    html = bonusHTML(sales) + (days.length ? days.map(d => { const list = sales.filter(r => dayOf(r.saleDate) === d); return `<div class="rp-day"><div class="rp-dh"><b>${d}</b><span>${list.length} 件・銷售 NT$ ${m0(sum(list, r => r.salePrice))}${pf ? `・毛利 NT$ ${m0(sum(list, gp))}` : ''}</span></div>
      <div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>庫存編號</th><th>商品</th><th>IMEI／序號</th><th>管道</th><th>銷售人員</th><th class="r">成本</th><th class="r">售價</th><th class="r">毛利</th></tr></thead><tbody>
      ${list.map(r => { const p = gp(r); return `<tr data-sku="${esc(r.sku)}"><td class="num">${esc(r.sku)}</td><td><b>${esc(r.model)}</b><div class="sub">${esc([r.capacity, r.color].filter(Boolean).join(' '))}</div></td><td class="num sub">${esc(r.serial || '—')}</td>
        <td>${esc(r.channel || '—')}</td><td>${esc(r.saleBy || '—')}</td><td class="r num">${money(costOf(r))}</td><td class="r num"><b>${money(r.salePrice)}</b></td><td class="r num" style="color:${p < 0 ? 'var(--red, #e5484d)' : 'inherit'}"><b>${m0(p)}</b></td></tr>`; }).join('')}
      <tr class="st-tot"><td colspan="5"><b>合計 ${list.length} 件</b></td><td class="r num">${m0(sum(list, costOf))}</td><td class="r num"><b>${m0(sum(list, r => r.salePrice))}</b></td><td class="r num"><b>${m0(sum(list, gp))}</b></td></tr></tbody></table></div></div>`; }).join('') : '<div class="card empty">這段期間沒有銷售</div>');
    csv = [`銷售日報_${rpFrom}_${rpTo}.csv`, ['銷售日期', '庫存編號', '型號', '容量', '顏色', 'IMEI序號', '銷售管道', '銷售人員', '總成本', '售價', '毛利'],
      sales.slice().sort((a, b) => String(a.saleDate).localeCompare(String(b.saleDate))).map(r => [r.saleDate, r.sku, r.model, r.capacity, r.color, r.serial, r.channel, r.saleBy || '', costOf(r), r.salePrice, gp(r)])];
  } else if (rpView === 'fixday') {
    const ev = rpFixEvents(takes, fixes);
    const days = [...new Set(ev.map(x => dayOf(x.time)))].sort().reverse();
    html = days.length ? days.map(d => { const list = ev.filter(x => dayOf(x.time) === d).reverse(), pk = list.filter(x => x.type === '取件');
      return `<div class="rp-day"><div class="rp-dh"><b>${d}</b><span>收件 ${list.length - pk.length} 件・取件 ${pk.length} 件・實收 NT$ ${money(sum(pk, x => x.o.fee))}・毛利 NT$ ${money(sum(pk, x => fixProfit(x.o)))}</span></div>
      <div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>時間</th><th>類型</th><th>維修單</th><th>客戶</th><th>機型</th><th>維修項目／故障</th><th class="r">金額</th><th>付款</th><th>人員</th></tr></thead><tbody>
      ${list.map(x => `<tr data-fix="${esc(x.o.id)}"><td class="num">${esc(x.time.slice(11, 16))}</td><td><span class="pill ${x.type === '取件' ? '' : 'off'}">${x.type}</span></td><td class="num">${esc(x.o.id)}</td><td>${esc(x.o.customer || '—')}</td><td><b>${esc(x.o.model || '')}</b></td>
        <td class="sub">${esc(x.type === '取件' ? (x.o.items || []).map(i => i.name).join('、') : x.o.issue || '')}</td><td class="r num">${x.type === '取件' ? '<b>' + money(x.o.fee) + '</b>' : x.o.quote ? '報價 ' + money(x.o.quote) : '—'}</td><td>${esc(x.type === '取件' ? x.o.payment || '—' : '—')}</td><td>${esc(x.type === '取件' ? x.o.pickupBy || '—' : x.o.staff || '—')}</td></tr>`).join('')}
      </tbody></table></div></div>`; }).join('') : '<div class="card empty">這段期間沒有維修收件或取件</div>';
    csv = [`維修日報_${rpFrom}_${rpTo}.csv`, ['日期時間', '類型', '維修單號', '客戶', '電話', '機型', 'IMEI序號', '故障描述', '維修項目', '報價', '實收', '付款方式', '零件成本', '毛利', '人員'],
      ev.map(x => [x.time, x.type, x.o.id, x.o.customer, x.o.phone, [x.o.model, x.o.capacity, x.o.color].filter(Boolean).join(' '), x.o.serial, x.o.issue, (x.o.items || []).map(i => `${i.name} ${i.amount}`).join('；'),
        x.o.quote, x.type === '取件' ? x.o.fee : '', x.type === '取件' ? x.o.payment : '', x.type === '取件' ? x.o.partsCost : '', x.type === '取件' ? fixProfit(x.o) : '', x.type === '取件' ? x.o.pickupBy : x.o.staff])];
  } else {
    html = `<div class="tabs" style="margin-bottom:10px">${[['buy', `收購明細（${buys.length}）`], ['sale', `銷售明細（${sales.length}）`], ['fix', `維修明細（${fixes.length}）`]].map(([k, l]) => `<button data-rd="${k}" class="${rpDetail === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (rpDetail === 'fix') {
      html += fixes.length ? `<div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>取件時間</th><th>維修單</th><th>客戶</th><th>機型</th><th>維修項目</th><th class="r">實收</th><th>付款</th><th class="r">零件成本</th><th class="r">毛利</th></tr></thead><tbody>
        ${fixes.slice().reverse().map(o => `<tr data-fix="${esc(o.id)}"><td class="num">${esc(o.pickupAt)}</td><td class="num">${esc(o.id)}</td><td>${esc(o.customer)}</td><td><b>${esc(o.model)}</b></td><td class="sub">${esc(o.items.map(x => x.name).join('、'))}</td><td class="r num">${money(o.fee)}</td><td>${esc(o.payment || '—')}</td><td class="r num">${money(o.partsCost)}</td><td class="r num"><b>${money(fixProfit(o))}</b></td></tr>`).join('')}
        <tr class="st-tot"><td colspan="5"><b>合計 ${fixes.length} 件</b></td><td class="r num">${money(sum(fixes, o => o.fee))}</td><td></td><td class="r num">${money(sum(fixes, o => o.partsCost))}</td><td class="r num"><b>${money(sum(fixes, fixProfit))}</b></td></tr></tbody></table></div>` : '<div class="card empty">這段期間沒有完成取件的維修</div>';
      csv = [`維修明細_${rpFrom}_${rpTo}.csv`, ['取件時間', '維修單號', '客戶', '電話', '機型', 'IMEI序號', '維修項目', '實收', '付款方式', '零件', '零件成本', '毛利', '保固到期'],
        fixes.map(o => [o.pickupAt, o.id, o.customer, o.phone, [o.model, o.capacity, o.color].filter(Boolean).join(' '), o.serial, o.items.map(x => `${x.name} ${x.amount}`).join('；'), o.fee, o.payment, o.parts.map(p => p.name).join('；'), o.partsCost, fixProfit(o), o.warrantyEnd])];
    } else if (rpDetail === 'buy') {
      html += buys.length ? `<div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>入庫時間</th><th>單號</th><th>來源</th><th>型號</th><th>規格</th><th>IMEI／序號</th><th>狀況</th><th class="r">成本</th><th>目前狀態</th></tr></thead><tbody>
        ${buys.slice().reverse().map(r => `<tr data-sku="${esc(r.sku)}"><td class="num">${esc(r.inAt)}</td><td class="num">${esc(r.ref)}</td><td>${esc(r.source)}</td><td><b>${esc(r.model)}</b></td><td class="sub">${esc([r.capacity, r.color].filter(Boolean).join(' '))}</td><td class="num sub">${esc(r.serial || '—')}</td><td class="sub">${esc(r.notes || '')}</td><td class="r num">${money(r.cost)}</td><td>${stockBadge(r)}</td></tr>`).join('')}
        <tr class="st-tot"><td colspan="7"><b>合計 ${buys.length} 件</b></td><td class="r num"><b>${money(sum(buys, r => r.cost))}</b></td><td></td></tr></tbody></table></div>` : '<div class="card empty">這段期間沒有收購</div>';
      csv = [`收購明細_${rpFrom}_${rpTo}.csv`, ['入庫時間', '庫存編號', '單號', '來源', '類別', '型號', '容量', '顏色', 'IMEI序號', '狀況', '成本', '目前狀態'],
        buys.map(r => [r.inAt, r.sku, r.ref, r.source, r.category, r.model, r.capacity, r.color, r.serial, r.notes, r.cost, r.status])];
    } else {
      html += bonusHTML(sales);
      html += sales.length ? `<div class="rp-wrap"><table class="st-sum rp-tbl"><thead><tr><th>銷售日期</th><th>型號</th><th>規格</th><th>IMEI／序號</th><th>管道</th><th class="r">成本</th><th class="r">售價</th><th class="r">毛利</th></tr></thead><tbody>
        ${sales.slice().reverse().map(r => { const p = (r.salePrice || 0) - costOf(r); return `<tr data-sku="${esc(r.sku)}"><td class="num">${esc(r.saleDate)}</td><td><b>${esc(r.model)}</b><div class="sub">${esc(r.sku)}</div></td><td class="sub">${esc([r.capacity, r.color].filter(Boolean).join(' '))}</td><td class="num sub">${esc(r.serial || '—')}</td><td>${esc(chBy(r) || '—')}</td><td class="r num">${money(costOf(r))}</td><td class="r num">${money(r.salePrice)}</td><td class="r num" style="color:${p < 0 ? 'var(--red, #e5484d)' : 'inherit'}"><b>${money(p)}</b></td></tr>`; }).join('')}
        <tr class="st-tot"><td colspan="5"><b>合計 ${sales.length} 件</b></td><td class="r num">${money(sum(sales, costOf))}</td><td class="r num">${money(sum(sales, r => r.salePrice))}</td><td class="r num"><b>${money(sum(sales, r => (r.salePrice || 0) - costOf(r)))}</b></td></tr></tbody></table></div>` : '<div class="card empty">這段期間沒有銷售</div>';
      csv = [`銷售明細_${rpFrom}_${rpTo}.csv`, ['銷售日期', '庫存編號', '型號', '容量', '顏色', 'IMEI序號', '銷售管道', '銷售人員', '收購成本', '整理費用', '總成本', '售價', '毛利', '來源', '來源單號'],
        sales.map(r => [r.saleDate, r.sku, r.model, r.capacity, r.color, r.serial, r.channel, r.saleBy || '', r.cost, r.prepCost || 0, costOf(r), r.salePrice, (r.salePrice || 0) - costOf(r), r.source, r.ref])];
    }
  }
  box.innerHTML = head + html;
  if (!showProfit()) $$('table', box).forEach(dropProfitCols); // 沒有「查看毛利」權限：拿掉毛利欄
  $('#rpCsv').onclick = () => csv && csvDownload(...noProfitCsv(csv));
  $$('[data-rd]', box).forEach(b => b.onclick = () => { rpDetail = b.dataset.rd; drawRpt(); });
  $$('tr[data-day]', box).forEach(tr => tr.onclick = () => { rpFrom = rpTo = tr.dataset.day; rpView = 'tx'; reportPage(); });
  $$('tr[data-sku]', box).forEach(tr => tr.onclick = () => stockDrawer(rpData.stock.find(r => r.sku === tr.dataset.sku)));
  $$('tr[data-fix]', box).forEach(tr => tr.onclick = () => repairDrawer(rpData.repairs.find(o => o.id === tr.dataset.fix)));
  $$('tr[data-ref]', box).forEach(tr => tr.onclick = () => {
    if (tr.dataset.src === '門市') { const o = rpData.intakes.find(x => x.id === tr.dataset.ref); if (o) intakeDrawer(o); }
    else { window.openAfterLoad = tr.dataset.ref; location.hash = ''; }
  });
}

/** 沒有「查看毛利」權限時，把表格、CSV 的毛利欄拿掉 */
const isProfitHead = h => String(h).includes('毛利');
function dropProfitCols(tbl) {
  const idx = [...tbl.querySelectorAll('tr:first-child th, thead th')].map((th, i) => isProfitHead(th.textContent) ? i : -1).filter(i => i >= 0).reverse();
  if (idx.length) [...tbl.rows].forEach(tr => idx.forEach(i => tr.cells[i] && tr.deleteCell(i)));
}
function noProfitCsv([name, heads, rows]) {
  if (showProfit()) return [name, heads, rows];
  const keep = heads.map((h, i) => isProfitHead(h) ? -1 : i).filter(i => i >= 0);
  return [name, keep.map(i => heads[i]), rows.map(r => keep.map(i => r[i]))];
}

/** 維修的收件／取件事件（依時間排序） */
function rpFixEvents(takes, fixes) {
  return [...takes.map(o => ({ type: '收件', time: String(o.createdAt || ''), o })), ...fixes.map(o => ({ type: '取件', time: String(o.pickupAt || ''), o }))]
    .sort((a, b) => a.time.localeCompare(b.time));
}
/* ---------- 列印／下載 PDF：選日期與內容，產生交易明細 ---------- */
const RP_SECTIONS = [['sum', '每日總表（收購、銷售、維修金額）'], ['buy', '收購交易明細'], ['fix', '維修交易明細（收件、取件）'], ['sale', '銷售明細']];
let rpPrintSel = ['sum', 'buy', 'fix'];
function rpPrintDialog() {
  const w = document.createElement('div');
  w.className = 'ask-wrap';
  const presets = [['today', '今天'], ['yday', '昨天'], ['week', '本週'], ['month', '本月'], ['lmonth', '上月']];
  w.innerHTML = `<div class="ask-box" style="max-width:440px;text-align:left"><h3 style="margin:0 0 12px">🖨 列印／下載交易明細</h3>
    <div class="field"><span>日期</span><div class="chips">${presets.map(([k, l]) => `<button type="button" class="chip-btn" data-pp="${k}">${l}</button>`).join('')}</div>
      <div class="rp-dates" style="margin-top:8px"><input class="input" type="date" id="ppFrom" value="${rpFrom}"><span>至</span><input class="input" type="date" id="ppTo" value="${rpTo}"></div></div>
    <div class="field"><span>內容</span>${RP_SECTIONS.map(([k, l]) => `<label class="check" style="margin:6px 0"><input type="checkbox" data-ps="${k}" ${rpPrintSel.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <p class="err" id="ppErr" style="margin:0"></p>
    <div class="ask-btns"><button class="btn btn-ghost" data-x>取消</button><button class="btn btn-dark" data-ok>產生報表</button></div></div>`;
  document.body.appendChild(w);
  $$('[data-pp]', w).forEach(b => b.onclick = () => { const [f, t] = rpPreset(b.dataset.pp); $('#ppFrom', w).value = f; $('#ppTo', w).value = t; });
  $('[data-x]', w).onclick = () => w.remove();
  $('[data-ok]', w).onclick = () => {
    let f = $('#ppFrom', w).value, t = $('#ppTo', w).value;
    if (!f || !t) return $('#ppErr', w).textContent = '請選擇日期';
    if (f > t) [f, t] = [t, f];
    const sel = $$('[data-ps]', w).filter(c => c.checked).map(c => c.dataset.ps);
    if (!sel.length) return $('#ppErr', w).textContent = '請至少勾選一項內容';
    rpPrintSel = sel; w.remove();
    const keep = [rpFrom, rpTo]; [rpFrom, rpTo] = [f, t];
    const doc = rpDocHTML(sel);
    [rpFrom, rpTo] = keep;
    reportPreview(doc, `交易明細_${f}${f === t ? '' : '_' + t}`);
  };
}
/** 報表文件（表格排版、內嵌樣式：畫面預覽、瀏覽器列印、後台轉 PDF 共用） */
function rpDocHTML(sel) {
  const { buys, sales, tx, fixes, takes } = rpCompute();
  const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0), m = v => 'NT$ ' + money(v || 0);
  const fixProfit = o => (o.fee || 0) - (o.partsCost || 0);
  const range = rpFrom === rpTo ? rpFrom : `${rpFrom} ～ ${rpTo}`;
  const th = 'border:1px solid #bbb;padding:5px 6px;background:#f2f2f4;font-size:11px;text-align:left', td = 'border:1px solid #ccc;padding:5px 6px;font-size:11px;vertical-align:top', R = ';text-align:right;white-space:nowrap';
  const table = (heads0, rows0, foot0) => { // 沒有「查看毛利」權限：拿掉毛利欄
    const keep = heads0.map((h, i) => showProfit() || !isProfitHead(h[0]) ? i : -1).filter(i => i >= 0), pick = r => r && keep.map(i => r[i]);
    const heads = pick(heads0), rows = rows0.map(pick), foot = pick(foot0);
    return `<table style="width:100%;border-collapse:collapse;margin:0 0 14px"><tr>${heads.map(h => `<th style="${th}${h[1] ? R : ''}">${esc(h[0])}</th>`).join('')}</tr>
    ${rows.map(r => `<tr>${r.map((c, i) => `<td style="${td}${heads[i][1] ? R : ''}">${c}</td>`).join('')}</tr>`).join('')}${foot ? `<tr>${foot.map((c, i) => `<td style="${td};font-weight:700;background:#fafafa${heads[i][1] ? R : ''}">${c}</td>`).join('')}</tr>` : ''}</table>`; };
  const h2 = t => `<h3 style="font-size:14px;margin:18px 0 6px;border-left:4px solid #111;padding-left:8px">${t}</h3>`;
  let out = `<div style="font-family:-apple-system,'PingFang TC','Noto Sans TC',sans-serif;color:#111">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:10px">
      <div><div style="font-size:12px;color:#555">${esc(CFG.SHOP_NAME || '')}</div><div style="font-size:20px;font-weight:800">交易明細報表</div></div>
      <div style="font-size:12px;text-align:right">期間：<b>${esc(range)}</b><br>列印：${esc(localDay())}・${esc(me.name || '')}</div></div>
    <table style="width:100%;border-collapse:collapse;margin:0 0 6px"><tr>${[['收購', `${tx.length} 筆／${buys.length} 件`, m(sum(buys, r => r.cost))], ['銷售', `${sales.length} 件`, m(sum(sales, r => r.salePrice))], ['維修取件', `${fixes.length} 件`, m(sum(fixes, o => o.fee))], ['維修收件', `${takes.length} 件`, '']]
      .map(([a, b, c]) => `<td style="border:1px solid #ccc;padding:8px;width:25%"><div style="font-size:11px;color:#555">${a}</div><div style="font-size:15px;font-weight:800">${c || b}</div>${c ? `<div style="font-size:11px;color:#555">${b}</div>` : ''}</td>`).join('')}</tr></table>`;
  if (sel.includes('sum')) {
    const days = []; const n = Math.round((new Date(rpTo) - new Date(rpFrom)) / 864e5);
    for (let i = 0; i <= n; i++) days.push(addDays(rpFrom, i));
    const rows = days.map(d => { const b = buys.filter(r => dayOf(r.inAt) === d), t = tx.filter(x => dayOf(x.time) === d), s = sales.filter(r => dayOf(r.saleDate) === d), f = fixes.filter(o => dayOf(o.pickupAt) === d), k = takes.filter(o => dayOf(o.createdAt) === d);
      return { d, t: t.length, cost: sum(b, r => r.cost), cash: sum(t.filter(x => x.payment === '現金'), x => x.amount), tr: sum(t.filter(x => x.payment !== '現金'), x => x.amount), s: s.length, rev: sum(s, r => r.salePrice), k: k.length, f: f.length, fee: sum(f, o => o.fee), fp: sum(f, fixProfit) }; })
      .filter(r => n <= 31 || r.t || r.s || r.f || r.k);
    const T = k => sum(rows, r => r[k]);
    out += h2('每日總表') + table([['日期'], ['收購筆數', 1], ['收購金額', 1], ['現金', 1], ['轉帳', 1], ['售出', 1], ['銷售金額', 1], ['維修收件', 1], ['維修取件', 1], ['維修實收', 1], ['維修毛利', 1]],
      rows.map(r => [r.d + ' (' + '日一二三四五六'[new Date(r.d + 'T00:00:00').getDay()] + ')', r.t || '—', money(r.cost), money(r.cash), money(r.tr), r.s || '—', money(r.rev), r.k || '—', r.f || '—', money(r.fee), money(r.fp)]),
      ['合計', T('t'), money(T('cost')), money(T('cash')), money(T('tr')), T('s'), money(T('rev')), T('k'), T('f'), money(T('fee')), money(T('fp'))]);
  }
  if (sel.includes('buy')) {
    out += h2(`收購交易明細（${tx.length} 筆）`) + (tx.length ? table([['日期時間'], ['單號'], ['來源'], ['出售人'], ['商品'], ['金額', 1], ['付款'], ['經手人']],
      tx.map(x => [esc(x.time), esc(x.ref), esc(x.source), esc(x.seller || '—'), x.items.map(r => esc([r.model, r.capacity, r.color].filter(Boolean).join(' ') + (r.serial ? `（${r.serial}）` : ''))).join('<br>'), money(x.amount), esc(x.payment + (x.remit && x.remit !== '已付款' ? '・' + x.remit : '')), esc(x.staff || '—')]),
      ['合計', '', '', '', `${buys.length} 件`, money(sum(tx, x => x.amount)), '', '']) : '<p style="font-size:12px;color:#777">這段期間沒有收購</p>');
  }
  if (sel.includes('fix')) {
    const ev = rpFixEvents(takes, fixes);
    out += h2(`維修交易明細（收件 ${takes.length}・取件 ${fixes.length}）`) + (ev.length ? table([['日期時間'], ['類型'], ['維修單'], ['客戶'], ['機型'], ['項目／故障'], ['金額', 1], ['付款'], ['零件成本', 1], ['毛利', 1], ['人員']],
      ev.map(x => { const p = x.type === '取件'; return [esc(x.time), x.type, esc(x.o.id), esc(x.o.customer || '—'), esc([x.o.model, x.o.capacity].filter(Boolean).join(' ')), esc(p ? (x.o.items || []).map(i => i.name).join('、') : x.o.issue || ''),
        p ? money(x.o.fee) : x.o.quote ? '報價 ' + money(x.o.quote) : '—', esc(p ? x.o.payment || '—' : '—'), p ? money(x.o.partsCost) : '', p ? money(fixProfit(x.o)) : '', esc(p ? x.o.pickupBy || '—' : x.o.staff || '—')]; }),
      ['合計', '', '', '', '', `取件 ${fixes.length} 件`, money(sum(fixes, o => o.fee)), '', money(sum(fixes, o => o.partsCost)), money(sum(fixes, fixProfit)), '']) : '<p style="font-size:12px;color:#777">這段期間沒有維修收件或取件</p>');
  }
  if (sel.includes('sale')) {
    out += h2(`銷售明細（${sales.length} 件）`) + (sales.length ? table([['銷售日期'], ['型號'], ['IMEI／序號'], ['管道'], ['成本', 1], ['售價', 1], ['毛利', 1]],
      sales.map(r => [esc(r.saleDate), esc([r.model, r.capacity, r.color].filter(Boolean).join(' ')), esc(r.serial || '—'), esc(chBy(r) || '—'), money(costOf(r)), money(r.salePrice), money((r.salePrice || 0) - costOf(r))]),
      ['合計', `${sales.length} 件`, '', '', money(sum(sales, costOf)), money(sum(sales, r => r.salePrice)), money(sum(sales, r => (r.salePrice || 0) - costOf(r)))]) : '<p style="font-size:12px;color:#777">這段期間沒有銷售</p>');
  }
  return out + '</div>';
}
/** 報表預覽：PDF（列印／存檔／分享）＋ 電腦可直接列印 */
function reportPreview(doc, title) {
  const w = document.createElement('div'); w.className = 'lightbox prev';
  w.innerHTML = `<div class="prev-box" style="max-width:1000px"><div class="receipt" id="report" style="background:#fff;border-radius:14px;padding:22px;overflow-x:auto">${doc}</div>
    <div class="no-print prev-bar">
      <button class="btn" style="flex:1;background:#fff;color:#111;min-width:180px" data-pdf disabled>📄 PDF 準備中…</button>
      ${canPrint() ? '<button class="btn" style="background:#fff;color:#111" data-print>🖨 列印</button>' : ''}
      <button class="btn" style="background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6)" data-close>關閉</button></div></div>`;
  document.body.appendChild(w);
  w.onclick = e => { if (e.target === w || e.target.dataset.close !== undefined) w.remove(); };
  const pr = $('[data-print]', w);
  if (pr) pr.onclick = () => { document.body.classList.add('printing'); window.print(); setTimeout(() => document.body.classList.remove('printing'), 1500); };
  bindPdfButton($('[data-pdf]', w), 'reportPdf', { title, html: doc }, '📄 下載 PDF（列印／存檔／分享）');
}

/* ============================== 匯款工作區 ============================== */
let rmFilter = '待匯款';
async function remitPage(refresh) {
  app.innerHTML = pagesNav('remit') + '<div class="spinner"></div>';
  try {
    if (refresh || !intakes.length) await loadIntakes();
    await freshOrders();
  } catch (e) { if (e.auth) return start(); app.innerHTML = pagesNav('remit') + `<div class="card empty">${esc(e.message)}</div>`; return; }
  if (refresh) toast('已更新');
  const pend = intakes.filter(o => o.remit === '待匯款');
  const delivery = orders.filter(o => o.status === '客戶同意');
  app.innerHTML = `${pagesNav('remit')}
    <div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">
      <div class="stat hot" style="--c:#FF9F0A"><div class="n num">${pend.length}</div><div class="l">門市待匯款</div></div>
      <div class="stat" style="--c:#FF9F0A"><div class="n num">${nt(pend.reduce((t, o) => t + (o.total || 0), 0))}</div><div class="l">門市待匯款金額</div></div>
      <a class="stat ${delivery.length ? 'hot' : ''}" style="--c:#30D158;text-decoration:none;color:inherit" href="#" id="goDel"><div class="n num">${delivery.length}</div><div class="l">宅配待匯款 →</div></a>
    </div>
    <div class="toolbar"><div class="tabs">${['待匯款', '已匯款'].map(k => `<button data-rf="${k}" class="${rmFilter === k ? 'on' : ''}">${k}</button>`).join('')}</div></div>
    <div id="rmTbl"></div>`;
  $$('[data-rf]').forEach(b => b.onclick = () => { rmFilter = b.dataset.rf; remitPage(); });
  $('#goDel').onclick = e => { e.preventDefault(); filter = 'g-pay'; location.hash = ''; };
  drawRemitTable();
}
function drawRemitTable() {
  const list = intakes.filter(o => o.payment === '轉帳' && o.remit === rmFilter);
  $('#rmTbl').innerHTML = list.length ? `<table class="table"><thead><tr><th>單號</th><th>出售人</th><th>收款帳戶</th><th>金額</th><th class="hide-m">期限</th></tr></thead><tbody>
    ${list.map(o => `<tr data-rm="${esc(o.id)}"><td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.createdAt)}</div></td><td>${esc(o.seller)}</td>
      <td class="num">${esc(o.bank)}<div class="sub">${esc(o.account)}</div></td><td class="num"><b>${nt(o.total)}</b></td>
      <td class="sub hide-m">${o.remit === '已匯款' ? esc(o.remitAt) : esc(o.period === '指定日期' ? o.payDate : o.period)}</td></tr>`).join('')}
    </tbody></table>` : `<div class="card empty">沒有${rmFilter}的門市收購單</div>`;
  $$('[data-rm]').forEach(tr => tr.onclick = () => intakeDrawer(intakes.find(o => o.id === tr.dataset.rm)));
}
