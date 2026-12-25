/* ============================== 官網訂單（自架官網購物車下單） ==============================
 * 後台分頁 #web：列表、搜尋、看明細、改狀態、填物流單號、後台備註；改「已出貨」會寄信通知客人
 * 權限：web_order */
const WEB_STATUS_COLOR = { '待付款': '#FF9500', '已付款': '#0A84FF', '已出貨': '#5E5CE6', '已完成': '#34C759', '已取消': '#AEAEB2' };
const WEB_STATUSES = ['待付款', '已付款', '已出貨', '已完成', '已取消'];
const webBadge = s => `<span class="badge" style="--c:${WEB_STATUS_COLOR[s] || '#8E8E93'}">${esc(s)}</span>`;
let webLoaded = false, webOrders = [], webFilter = 'open', webQuery = '', webOpenId = null;
const isWebRoute = page => page === 'web';

const loadWeb = () => bgFetch('web', 'webOrderList').then(r => { webOrders = r.orders || []; webLoaded = true; });
async function webPage(keepOpen) {
  if (!P('web_order')) { location.hash = '#'; return; }
  $('#refresh').onclick = () => webPage(true);
  if (webLoaded) webBoard(); else app.innerHTML = pagesNav('web') + '<div class="spinner"></div>'; // 先顯示手上的，背景再更新
  try {
    await loadWeb();
    if (curPage() !== 'web') return;
    if (document.activeElement && document.activeElement.id === 'wq') webTable(); else redrawKeep(webBoard);
    if (keepOpen && webOpenId) webDrawer(webOpenId);
    if (keepOpen) toast('已更新');
  } catch (e) { if (e.auth) return start(); if (curPage() !== 'web') return; if (webLoaded) return toast('更新失敗：' + e.message); app.innerHTML = pagesNav('web') + `<div class="card gate empty">${esc(e.message)}</div>`; }
}

function webVisible() {
  const q = webQuery.trim().toLowerCase();
  return webOrders.filter(o => {
    if (webFilter === 'open' && ['已完成', '已取消'].includes(o.status)) return false;
    if (WEB_STATUSES.includes(webFilter) && o.status !== webFilter) return false;
    if (!q) return true;
    return qHit([o.id, o.name, o.phone, o.email, o.tracking, o.items.map(x => x.title + ' ' + x.label).join(' ')].join(' '), q);
  });
}

function webBoard() {
  const open = webOrders.filter(o => !['已完成', '已取消'].includes(o.status)).length;
  app.innerHTML = `${pagesNav('web')}
    <div class="toolbar" style="margin-top:18px">
      <input class="input" id="wq" placeholder="搜尋 訂單編號／姓名／電話／Email／物流單號／商品" value="${esc(webQuery)}">
      <div class="tabs">
        <button data-wf="open" class="${webFilter === 'open' ? 'on' : ''}">處理中<i>${open}</i></button>
        <button data-wf="all" class="${webFilter === 'all' ? 'on' : ''}">全部<i>${webOrders.length}</i></button>
        ${WEB_STATUSES.map(s => { const n = webOrders.filter(o => o.status === s).length; return n ? `<button data-wf="${esc(s)}" class="${webFilter === s ? 'on' : ''}">${esc(s)}<i>${n}</i></button>` : ''; }).join('')}
      </div>
    </div>
    <div id="wtbl"></div>`;
  $$('[data-wf]').forEach(b => b.onclick = () => { webFilter = b.dataset.wf; webBoard(); });
  $('#wq').oninput = e => { webQuery = e.target.value; webTable(); };
  webTable();
}

function webTable() {
  const list = webVisible();
  if (!list.length) { $('#wtbl').innerHTML = `<div class="card empty">${webOrders.length ? '沒有符合的訂單' : '還沒有官網訂單'}</div>`; return; }
  $('#wtbl').innerHTML = `<table class="table"><thead><tr><th>訂單</th><th>客戶</th><th>商品</th><th>配送／付款</th><th>總額</th><th>狀態</th></tr></thead><tbody>
    ${list.map(o => { const f = o.items[0] || {}; return `<tr data-wid="${esc(o.id)}" class="${o.id === webOpenId ? 'sel' : ''}">
      <td><b class="num">${esc(o.id)}</b><div class="sub">${esc(o.createdAt)}</div></td>
      <td>${esc(o.name)}<div class="sub num">${esc(o.phone)}</div></td>
      <td>${esc(f.title || '')}${f.label ? ` <span class="sub">${esc(f.label)}</span>` : ''}${f.qty > 1 ? ` ×${f.qty}` : ''}${o.items.length > 1 ? ` <span class="sub">+${o.items.length - 1}</span>` : ''}</td>
      <td class="hide-m">${esc(o.deliveryText)}<div class="sub">${esc(o.paymentText)}</div></td>
      <td class="num">NT$ ${money(o.total)}</td>
      <td>${webBadge(o.status)}</td></tr>`; }).join('')}
  </tbody></table>`;
  $$('#wtbl tbody tr').forEach(tr => tr.onclick = () => webDrawer(tr.dataset.wid));
}

function webDrawer(id) {
  const o = webOrders.find(x => x.id === id);
  if (!o) return;
  webOpenId = id;
  $$('#wtbl tr').forEach(t => t.classList.toggle('sel', t.dataset.wid === id));
  const d = $('#drawer');
  const needTrack = o.delivery === 'tcat' || o.delivery === 'sf';
  d.innerHTML = `
    <div class="d-head"><b class="num">${esc(o.id)}</b>${webBadge(o.status)}<button class="d-close" aria-label="關閉">✕</button></div>
    <div class="d-body">
      <div class="card"><h3>商品</h3>
        <table class="table" style="box-shadow:none;margin:0"><tbody>${o.items.map(x => `<tr><td>${esc(x.title)}${x.label ? `<div class="sub">${esc(x.label)}</div>` : ''}</td><td class="num">NT$ ${money(x.price)} × ${x.qty}</td><td class="num" style="text-align:right">NT$ ${money(x.amount)}</td></tr>`).join('')}
          <tr><td colspan="2">運費（${esc(o.deliveryText)}）</td><td class="num" style="text-align:right">NT$ ${money(o.shipping)}</td></tr>
          <tr><td colspan="2"><b>總額</b></td><td class="num" style="text-align:right"><b>NT$ ${money(o.total)}</b></td></tr></tbody></table></div>
      <div class="card"><h3>客戶與配送</h3><dl class="kv">
        <dt>姓名</dt><dd>${esc(o.name)}</dd><dt>手機</dt><dd class="num">${esc(o.phone)}</dd><dt>Email</dt><dd>${esc(o.email)}</dd>
        <dt>配送</dt><dd>${esc(o.deliveryText)}</dd>${o.address ? `<dt>地址</dt><dd>${esc(o.address)}</dd>` : ''}
        <dt>付款</dt><dd>${esc(o.paymentText)}</dd>${o.note ? `<dt>客人備註</dt><dd>${esc(o.note)}</dd>` : ''}<dt>下單時間</dt><dd>${esc(o.createdAt)}</dd></dl></div>
      ${P('web_order') ? `<div class="card"><h3>處理訂單</h3>
        <label class="field"><span>狀態</span><select class="input" id="wSt">${WEB_STATUSES.map(s => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="field"><span>物流單號${needTrack ? '（宅配出貨必填）' : ''}</span><input class="input num" id="wTr" value="${esc(o.tracking)}" placeholder="${needTrack ? '黑貓／順豐託運單號' : '門市取貨、eSIM 不用填'}"></label>
        <label class="field"><span>後台備註（客人看不到）</span><textarea class="input" id="wIn" rows="2" placeholder="例：已收到匯款，後五碼 12345">${esc(o.internal)}</textarea></label>
        <label style="display:flex;gap:8px;align-items:center;font-size:14px;margin-bottom:10px"><input type="checkbox" id="wNo" checked> 改成「已出貨」時寄出貨通知信給客人${o.email ? '' : '（沒有 Email，不會寄）'}</label>
        <button class="btn btn-dark btn-block" id="wSave">儲存</button><p class="err" id="wErr"></p></div>` : ''}
      <div class="card"><h3>狀態紀錄</h3><ul class="edit-log">${o.history.slice().reverse().map(h => `<li><div class="small"><b>${esc(h.status)}</b>・${esc(h.at)}${h.by ? '・' + esc(h.by) : ''}</div></li>`).join('')}</ul>
        ${o.mailLog && o.mailLog.length ? `<div class="small muted" style="margin-top:8px;white-space:pre-line">${esc(o.mailLog.join('\n'))}</div>` : ''}</div>
      ${editLogHTML(o)}
    </div>`;
  d.classList.add('show'); $('#scrim').classList.add('show');
  $('.d-close', d).onclick = () => { webOpenId = null; closeDrawer(); };
  if (!$('#wSave', d)) return;
  $('#wSave', d).onclick = async e => {
    const btn = e.currentTarget, body = { id: o.id, status: $('#wSt', d).value, tracking: $('#wTr', d).value.trim(), internal: $('#wIn', d).value.trim(), notify: $('#wNo', d).checked };
    if (body.status === '已出貨' && needTrack && !body.tracking) { $('#wErr', d).textContent = '宅配出貨請先填物流單號'; return; }
    if (body.status === '已取消' && o.status !== '已取消' && !(await ask(`確定要取消訂單 ${o.id}？`, '取消訂單', '返回'))) return;
    btn.disabled = true; btn.textContent = '儲存中…'; $('#wErr', d).textContent = '';
    try {
      const r = await api('webOrderUpdate', body);
      const i = webOrders.findIndex(x => x.id === o.id); if (i >= 0) webOrders[i] = r.order;
      toast(r.order.status === '已出貨' && o.status !== '已出貨' && body.notify && o.email ? '已儲存，出貨通知信會在 1 分鐘內寄出' : '已儲存');
      webTable(); webDrawer(o.id);
    } catch (x) { if (x.auth) return start(); $('#wErr', d).textContent = x.message; btn.disabled = false; btn.textContent = '儲存'; }
  };
}
