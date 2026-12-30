/* ============================== 內部記帳 ==============================
 * #book 每月記帳、#book/year 年度總表、#book/settings 固定支出與項目
 * 公司自己的支出（房租、水電、網路…），只有老闆或有「內部記帳」權限的人看得到。
 * 固定支出只是提醒，按「記帳」才會記一筆 */
let bookD = null, bookM = '', bookSeq = 0, bookW = ''; // bookW：只看總部或永和店，空白＝全部
const isBookRoute = page => page === 'book' || String(page).startsWith('book/');
const bkMonth = () => bookM || (bookM = localDay().slice(0, 7));
const bkAdd = (m, n) => { const [y, x] = m.split('-').map(Number), d = new Date(y, x - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const bkHit = x => !bookW || x.wh === bookW;
const bkIn = m => bookD.items.filter(x => x.date.slice(0, 7) === m && bkHit(x));
const bkTag = w => `<span class="bk-wh ${w === '總部' ? 'a' : w ? 'b' : ''}">${esc(w || '未分')}</span>`;
const bkWhBar = () => `<div class="bk-whs">${['', ...bookD.settings.whs].map(w => `<button type="button" class="chip-btn ${w === bookW ? 'on' : ''}" data-bw="${esc(w)}">${w || '全部'}</button>`).join('')}</div>`;
const bkWhBind = () => $$('[data-bw]').forEach(b => b.onclick = () => { bookW = b.dataset.bw; bookRedraw(); });
const bkSum = l => l.reduce((t, x) => t + x.amt, 0);
const bkText = m => `${+m.slice(0, 4)} 年 ${+m.slice(5)} 月`;
const bkKey = () => 'bk' + Date.now() + Math.random().toString(36).slice(2, 7);

async function bookRoute(page, refresh) {
  if (!P('book') || SHOP) { location.hash = '#'; return; }
  $('#refresh').onclick = () => bookRoute(page, true);
  const y = +bkMonth().slice(0, 4);
  if (!bookD || refresh || bookD.year !== y) {
    const seq = ++bookSeq;
    app.innerHTML = pagesNav(page) + '<div class="spinner"></div>';
    try { const r = await api('bookData', { year: y }); if (seq !== bookSeq) return; bookD = r; }
    catch (e) { if (e.auth) return start(); if (seq === bookSeq && isBookRoute(location.hash.slice(1))) app.innerHTML = pagesNav(page) + `<div class="card gate empty">${esc(e.message)}</div>`; return; }
    if (location.hash.slice(1) !== page) return;
    if (refresh) toast('已更新');
  }
  if (page === 'book/year') return bookYearPage();
  if (page === 'book/settings') return bookSettingsPage();
  return bookMonthPage();
}
const bookRedraw = () => { const p = location.hash.slice(1); if (isBookRoute(p)) bookRoute(p); };

/** 這個月該記的固定支出：每 2 個月的，上個月記過這個月就不用 */
function bkFixed(m) {
  const now = bkIn(m), last = bkIn(bkAdd(m, -1));
  return bookD.settings.fixed.filter(bkHit).map(f => {
    const done = now.filter(x => x.fix === f.key), prev = last.filter(x => x.fix === f.key);
    return { f, done, skip: !done.length && f.every === 2 && prev.length > 0 };
  });
}

/* ---------- 每月記帳 ---------- */
function bookMonthPage() {
  const m = bkMonth(), list = bkIn(m).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1), total = bkSum(list), prev = bkSum(bkIn(bkAdd(m, -1)));
  const fixed = bkFixed(m), left = fixed.filter(x => !x.done.length && !x.skip).length, diff = total - prev;
  const by = {}; list.forEach(x => { by[x.cat] = (by[x.cat] || 0) + x.amt; });
  const split = bookD.settings.whs.map(w => [w, bkSum(list.filter(x => x.wh === w))]), none = bkSum(list.filter(x => !x.wh));
  const cats = Object.entries(by).sort((a, b) => b[1] - a[1]), max = cats.length ? cats[0][1] : 1;
  app.innerHTML = `${pagesNav('book')}
    <div class="bk-top"><button class="btn btn-ghost btn-sm" id="bkPrev" aria-label="上個月">‹</button><b>${bkText(m)}</b><button class="btn btn-ghost btn-sm" id="bkNext" aria-label="下個月">›</button>${m !== localDay().slice(0, 7) ? '<button class="btn btn-ghost btn-sm" id="bkNow">回本月</button>' : ''}<span class="sp"></span><button class="btn btn-dark" id="bkAdd">＋ 記一筆</button></div>${bkWhBar()}
    <div class="stats bk-stats"><div class="stat" style="--c:#1d1d1f"><div class="n num">$${pm(total)}</div><div class="l">${bookW ? esc(bookW) : ''}本月支出（${list.length} 筆）</div>${bookW || !total ? '' : `<div class="bk-split">${split.map(([w, v]) => `<span>${esc(w)} <b class="num">$${pm(v)}</b></span>`).join(' ')}${none ? ` <span>未分 <b class="num">$${pm(none)}</b></span>` : ''}</div>`}</div>
      <div class="stat" style="--c:#0a84ff"><div class="n num">$${pm(prev)}</div><div class="l">上個月${prev && total ? `・${diff ? (diff > 0 ? '多 $' : '少 $') + pm(Math.abs(diff)) : '一樣'}` : ''}</div></div></div>
    <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h3 style="margin:0">固定支出 ${fixed.length ? `<span class="small muted" style="font-weight:400">${left ? `還有 ${left} 筆沒記` : '這個月都記好了'}</span>` : ''}</h3><a class="btn btn-ghost btn-sm" href="#book/settings">設定</a></div>
      ${fixed.length ? fixed.map(({ f, done, skip }) => `<div class="bk-row"><div>${bkTag(f.wh)} <b>${esc(f.name)}</b><div class="sub">${esc(f.cat)}・${f.every === 2 ? '每 2 個月' : '每月'} ${f.day} 號${f.amt ? '・$' + pm(f.amt) : '・金額不固定'}</div></div>${done.length ? `<span class="ok">✓ 已記 $${pm(bkSum(done))}</span>` : skip ? '<span class="small muted">上個月已記</span>' : ''}${done.length ? '' : `<button class="btn ${skip ? 'btn-ghost' : 'btn-dark'} btn-sm" data-bf="${esc(f.key)}">記帳</button>`}</div>`).join('') : '<p class="small muted" style="margin:8px 0 0">房租、網路這類每個月都要付的，先到「設定」建好，之後每個月按一下就能記帳，也看得出哪一筆還沒付。</p>'}</div>
    ${cats.length ? `<div class="card"><h3 style="margin:0 0 8px">各項目</h3>${cats.map(([c, v]) => `<div class="bk-bar"><span>${esc(c)}</span><i style="width:${Math.round(v / max * 100)}%"></i><b class="num">$${pm(v)}</b></div>`).join('')}</div>` : ''}
    <div style="display:flex;justify-content:space-between;align-items:center;margin:20px 4px 8px"><h3 style="margin:0">明細 <span class="small muted" style="font-weight:400">點一筆可以看照片、修改或刪除</span></h3>${list.length ? '<button class="btn btn-ghost btn-sm" id="bkCsv">⬇ CSV</button>' : ''}</div>
    ${list.length ? `<table class="table bk-list"><thead><tr><th>日期</th><th>項目</th><th class="hide-m">付款方式</th><th class="hide-m">登記</th><th class="num">金額</th></tr></thead><tbody>${list.map(x => `<tr data-bk="${esc(x.id)}"><td class="num" style="text-align:left">${+x.date.slice(5, 7)}/${+x.date.slice(8)}</td><td>${bkTag(x.wh)} <b>${esc(x.cat)}</b>${(x.photos || []).length ? ` <span class="sub" title="單據照片">📷 ${x.photos.length}</span>` : ''}${x.note ? `<div class="sub">${esc(x.note)}</div>` : ''}</td><td class="hide-m">${esc(x.pay || '—')}</td><td class="hide-m small">${esc(x.by)}</td><td class="num"><b>$${pm(x.amt)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="card empty">這個月還沒有記帳</div>'}`;
  bkWhBind();
  const go = v => { bookM = v; bookRedraw(); };
  $('#bkPrev').onclick = () => go(bkAdd(m, -1)); $('#bkNext').onclick = () => go(bkAdd(m, 1)); if ($('#bkNow')) $('#bkNow').onclick = () => go(localDay().slice(0, 7));
  $('#bkAdd').onclick = () => bookForm({});
  $$('[data-bf]').forEach(b => b.onclick = () => { const f = bookD.settings.fixed.find(x => x.key === b.dataset.bf); bookForm({ fix: f }); });
  $$('[data-bk]').forEach(tr => tr.onclick = () => bookForm({ item: bookD.items.find(x => x.id === tr.dataset.bk) }));
  if ($('#bkCsv')) $('#bkCsv').onclick = () => bookCsv(list.slice().reverse(), m + (bookW ? '_' + bookW : ''));
}
const bookCsv = (list, name) => csvDownload(`內部記帳_${name}.csv`, ['日期', '歸屬', '項目', '金額', '付款方式', '說明', '登記人員'], list.map(x => [x.date, x.wh, x.cat, x.amt, x.pay, x.note, x.by]));

/** 記一筆／修改。fix＝從固定支出帶入 */
function bookForm({ item, fix }) {
  const m = bkMonth(), today = localDay(), set = bookD.settings, key = bkKey(), w = document.createElement('div');
  const lastDay = new Date(+m.slice(0, 4), +m.slice(5), 0).getDate();
  const lastFix = fix ? bookD.items.filter(x => x.fix === fix.key).sort((a, b) => a.date < b.date ? 1 : -1)[0] : null;
  const v = item ? { ...item } : { wh: fix ? fix.wh || '' : bookW, date: fix ? `${m}-${String(Math.min(fix.day, lastDay)).padStart(2, '0')}` : today.slice(0, 7) === m ? today : m + '-01', cat: fix ? fix.cat : '', amt: fix && fix.amt ? fix.amt : '', pay: fix ? fix.pay : '', note: fix && fix.name !== fix.cat ? fix.name : '' };
  const cats = v.cat && !set.cats.includes(v.cat) ? [...set.cats, v.cat] : set.cats;
  v.photos = [...(v.photos || [])]; // 已存的是檔案代號，剛拍的是整張圖
  let busy = false, reading = 0;
  const chips = (l, a, cur) => l.map(c => `<button type="button" class="btn btn-sm ${c === cur ? 'btn-dark' : 'btn-ghost'}" data-${a}="${esc(c)}">${esc(c)}</button>`).join('');
  w.className = 'ask-wrap';
  w.innerHTML = `<div class="ask-box pos-box" role="dialog" aria-modal="true" aria-label="記帳"><p style="font-weight:700;margin:0 0 12px">${item ? '修改這筆帳' : fix ? '記帳：' + esc(fix.name) : '記一筆'}</p>
    ${v.photos.length ? '<div class="field" id="bfPh"></div>' : ''}
    <div class="field"><span>總部／永和店</span><div style="display:flex;flex-wrap:wrap;gap:8px">${chips(set.whs, 'w', v.wh)}</div></div>
    <div class="field"><span>項目</span><div style="display:flex;flex-wrap:wrap;gap:8px">${chips(cats, 'c', v.cat)}</div></div>
    <div class="grid2"><label class="field"><span>金額（NT$）</span><input class="input num" id="bfA" inputmode="numeric" autocomplete="off" value="${v.amt ? esc(v.amt) : ''}">${lastFix && !fix.amt ? `<small class="muted">上次 $${pm(lastFix.amt)}（${+lastFix.date.slice(5, 7)}/${+lastFix.date.slice(8)}）</small>` : ''}</label>
    <label class="field"><span>付款日期</span><input class="input" type="date" id="bfD" value="${esc(v.date)}"></label></div>
    <div class="field"><span>付款方式（選填）</span><div style="display:flex;flex-wrap:wrap;gap:8px">${chips(set.pays, 'p', v.pay)}</div></div>
    <label class="field"><span id="bfL">說明（選填）</span><input class="input" id="bfN" maxlength="100" value="${esc(v.note)}" placeholder="例：11–12 月電費"></label>
    ${v.photos.length ? '' : '<div class="field" id="bfPh"></div>'}
    <p class="err" id="bfE" style="margin:0 0 10px"></p><div class="ask-btns">${item ? '<button type="button" class="btn btn-ghost" id="bfX" style="color:#e5484d">刪除</button>' : ''}<button type="button" class="btn btn-ghost" id="bfNo">取消</button><button type="button" class="btn btn-dark" id="bfOk">${item ? '儲存' : '記帳'}</button></div></div>`;
  document.body.appendChild(w);
  const err = t => { $('#bfE', w).textContent = t; }, label = () => { $('#bfL', w).textContent = v.cat === '其他' ? '說明（必填）' : '說明（選填）'; };
  const pick = (a, k, off) => $$(`[data-${a}]`, w).forEach(b => b.onclick = () => { const t = b.dataset[a]; v[k] = off && v[k] === t ? '' : t; $$(`[data-${a}]`, w).forEach(x => { x.className = 'btn btn-sm ' + (x.dataset[a] === v[k] ? 'btn-dark' : 'btn-ghost'); }); label(); err(''); });
  pick('w', 'wh'); pick('c', 'cat'); pick('p', 'pay', true); label();
  const drawPh = () => {
    const box = $('#bfPh', w), n = v.photos.length;
    box.innerHTML = `<span>照片${n ? `（${n} 張，點一下放大）` : '（選填，收據、帳單拍起來留底）'}</span><div class="ph-grid">${v.photos.map((p, i) => `<div class="ph"><img ${/^data:/.test(p) ? `src="${p}" data-see` : `data-photo="${esc(p)}"`} alt="單據照片 ${i + 1}"><button type="button" class="ph-del" data-rm="${i}" aria-label="刪除照片">✕</button></div>`).join('')}${reading ? '<div class="ph-add">處理中…</div>' : pPhotoAdd(n)}</div>`;
    loadPhotos(box);
    $$('[data-see]', box).forEach(i => i.onclick = () => lightbox(i.src, '單據照片'));
    $$('[data-rm]', box).forEach(b => b.onclick = () => { if (busy) return; v.photos.splice(+b.dataset.rm, 1); drawPh(); });
    $$('[data-pdph]', box).forEach(inp => inp.onchange = async () => { reading++; const job = pReadPhotos(inp, n); drawPh(); try { v.photos.push(...await job); } finally { reading--; err(''); drawPh(); } });
  };
  drawPh();
  if (fix && !fix.amt) $('#bfA', w).focus();
  $('#bfNo', w).onclick = () => { if (!busy) w.remove(); };
  const run = async (btn, fn) => {
    if (busy) return; busy = btn.disabled = true; err('儲存中…');
    try { await fn(); w.remove(); bookRedraw(); }
    catch (x) { if (x.auth) { w.remove(); return start(); } busy = btn.disabled = false; err(x.message); }
  };
  $('#bfOk', w).onclick = e => {
    const amt = numv($('#bfA', w).value), date = $('#bfD', w).value, note = $('#bfN', w).value.trim();
    if (reading) return err('照片還在處理，請稍等一下');
    if (!v.wh) return err('請選擇總部或永和店');
    if (!v.cat) return err('請選擇項目');
    if (!(amt > 0)) return err('請填寫金額');
    if (!date) return err('請選擇日期');
    if (v.cat === '其他' && !note) return err('選「其他」請填寫說明');
    run(e.currentTarget, async () => {
      const pics = v.photos.filter(p => /^data:/.test(p)), old = item ? item.photos || [] : [];
      const r = await api('bookSave', { id: item ? item.id : '', key, photoAdd: await stagedList(pics), photoDel: old.filter(p => !v.photos.includes(p)), item: { wh: v.wh, date, cat: v.cat, amt, pay: v.pay, note, fix: fix ? fix.key : '' } });
      bookD.items = bookD.items.filter(x => x.id !== r.item.id).concat(r.item);
      const got = r.item.photos || []; if (pics.length && got.length >= pics.length) got.slice(-pics.length).forEach((id, i) => { photoCache[id] = pics[i]; }); // 剛拍的不用再下載
      const mm = r.item.date.slice(0, 7); toast(mm === m ? item ? '已儲存' : '已記帳' : `已記在 ${bkText(mm)}`);
      if (mm.slice(0, 4) !== m.slice(0, 4)) bookD = null; // 日期在別年：重新讀
    });
  };
  if (item) $('#bfX', w).onclick = async e => {
    const btn = e.currentTarget;
    if (!(await ask(`刪除這筆帳？\n\n${item.date}　${item.cat}　NT$ ${pm(item.amt)}${item.note ? '\n' + item.note : ''}`, '刪除'))) return;
    run(btn, async () => { await api('bookDelete', { id: item.id }); bookD.items = bookD.items.filter(x => x.id !== item.id); toast('已刪除'); });
  };
}

/* ---------- 年度總表 ---------- */
function bookYearPage() {
  const y = bookD.year, ms = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`), L = bookD.items.filter(x => x.date.slice(0, 4) === String(y) && bkHit(x));
  const used = [...new Set(L.map(x => x.cat))], cats = [...bookD.settings.cats.filter(c => used.includes(c)), ...used.filter(c => !bookD.settings.cats.includes(c))];
  const sum = (c, m) => bkSum(L.filter(x => (!c || x.cat === c) && (!m || x.date.slice(0, 7) === m))), cell = v => v ? pm(v) : '<span class="z">–</span>';
  app.innerHTML = `${pagesNav('book/year')}
    <div class="bk-top"><button class="btn btn-ghost btn-sm" id="byP" aria-label="前一年">‹</button><b>${y} 年</b><button class="btn btn-ghost btn-sm" id="byN" aria-label="後一年">›</button><span class="sp"></span>${L.length ? '<button class="btn btn-ghost btn-sm" id="byC">⬇ CSV</button>' : ''}</div>${bkWhBar()}
    ${L.length ? `<div class="bk-scroll"><table class="table bk-year num"><thead><tr><th>項目</th><th>全年</th>${ms.map((_, i) => `<th>${i + 1} 月</th>`).join('')}</tr></thead><tbody>
      ${cats.map(c => `<tr style="cursor:default"><td>${esc(c)}</td><td><b>${pm(sum(c))}</b></td>${ms.map(m => `<td>${cell(sum(c, m))}</td>`).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><td>合計</td><td>${pm(sum(''))}</td>${ms.map(m => `<td>${cell(sum('', m))}</td>`).join('')}</tr>${bookW ? '' : [...bookD.settings.whs, ''].map(w => { const l = L.filter(x => (x.wh || '') === w); return !w && !l.length ? '' : `<tr class="sp"><td>　${esc(w || '未分')}</td><td>${pm(bkSum(l))}</td>${ms.map(m => `<td>${cell(bkSum(l.filter(x => x.date.slice(0, 7) === m)))}</td>`).join('')}</tr>`; }).join('')}</tfoot></table></div>` : '<div class="card empty">這一年還沒有記帳</div>'}`;
  bkWhBind();
  const go = n => { bookM = (y + n) + bkMonth().slice(4); bookRedraw(); };
  $('#byP').onclick = () => go(-1); $('#byN').onclick = () => go(1);
  if ($('#byC')) $('#byC').onclick = () => bookCsv(L.slice().sort((a, b) => a.date < b.date ? -1 : 1), y + (bookW ? '_' + bookW : ''));
}

/* ---------- 固定支出與項目 ---------- */
function bookSettingsPage() {
  const st = JSON.parse(JSON.stringify(bookD.settings));
  const draw = () => {
    app.innerHTML = `${pagesNav('book/settings')}
      <div class="card" style="margin-top:18px"><h3 style="margin:0">固定支出</h3><p class="small muted" style="margin:6px 0 10px">每個月（或每 2 個月）都要付的。金額不固定的（水費、電費）留空，記帳時再填。</p>
        ${st.fixed.map((f, i) => `<div class="bk-fix" data-fi="${i}"><label class="field"><span>名稱</span><input class="input" data-k="name" maxlength="20" value="${esc(f.name)}" placeholder="例：房租"></label>
          <label class="field"><span>總部／永和店</span><select class="input" data-k="wh"><option value="">請選擇</option>${st.whs.map(w => `<option ${w === f.wh ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
          <label class="field"><span>項目</span><select class="input" data-k="cat">${[...new Set([...st.cats, f.cat].filter(Boolean))].map(c => `<option ${c === f.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label class="field"><span>金額</span><input class="input num" data-k="amt" inputmode="numeric" value="${f.amt || ''}" placeholder="不固定"></label>
          <label class="field"><span>幾號</span><input class="input num" data-k="day" inputmode="numeric" maxlength="2" value="${esc(f.day)}"></label>
          <label class="field"><span>多久一次</span><select class="input" data-k="every"><option value="1">每月</option><option value="2" ${f.every === 2 ? 'selected' : ''}>每 2 個月</option></select></label>
          <label class="field"><span>付款方式</span><select class="input" data-k="pay"><option value="">—</option>${st.pays.map(p => `<option ${p === f.pay ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
          <button type="button" class="ph-del static" data-fd="${i}" aria-label="移除這筆固定支出">✕</button></div>`).join('')}
        <button type="button" class="btn btn-ghost btn-sm" id="bsF" style="margin-top:10px">＋ 新增固定支出</button></div>
      <div class="card"><h3 style="margin:0 0 8px">項目</h3><div style="display:flex;flex-wrap:wrap;gap:8px">${st.cats.map((c, i) => `<span class="chip-btn" style="cursor:default">${esc(c)} <button type="button" data-cd="${i}" aria-label="移除${esc(c)}" style="border:0;background:none;cursor:pointer;color:#8e8e93;padding:0 0 0 4px">✕</button></span>`).join('')}</div>
        <div style="display:flex;gap:8px;margin-top:12px"><input class="input" id="bsC" maxlength="12" placeholder="新增項目，例：保全" style="max-width:220px"><button type="button" class="btn btn-ghost" id="bsCA">新增</button></div><p class="small muted" style="margin:10px 0 0">移除項目不會影響以前記的帳。</p></div>
      <p class="err" id="bsE"></p><button class="btn btn-dark btn-block" id="bsOk">儲存設定</button>`;
    const keep = () => $$('[data-fi]').forEach(r => { const f = st.fixed[+r.dataset.fi]; $$('[data-k]', r).forEach(i => { const k = i.dataset.k; f[k] = k === 'amt' || k === 'day' || k === 'every' ? numv(i.value) : i.value.trim(); }); });
    $('#bsF').onclick = () => { keep(); st.fixed.push({ key: bkKey(), name: '', wh: '', cat: st.cats[0], amt: 0, day: 5, every: 1, pay: '' }); draw(); const l = $$('[data-k="name"]'); l[l.length - 1].focus(); };
    $$('[data-fd]').forEach(b => b.onclick = () => { keep(); st.fixed.splice(+b.dataset.fd, 1); draw(); });
    $$('[data-cd]').forEach(b => b.onclick = () => { keep(); const c = st.cats[+b.dataset.cd]; if (st.fixed.some(f => f.cat === c)) return toast(`固定支出還在用「${c}」，請先改掉`); st.cats.splice(+b.dataset.cd, 1); draw(); });
    $('#bsCA').onclick = () => { keep(); const v = $('#bsC').value.trim(); if (v && !st.cats.includes(v)) st.cats.splice(st.cats.includes('其他') ? st.cats.indexOf('其他') : st.cats.length, 0, v); draw(); };
    $('#bsOk').onclick = async e => {
      keep(); const btn = e.currentTarget;
      if (st.fixed.some(f => !f.name)) return ($('#bsE').textContent = '固定支出請填寫名稱');
      const nw = st.fixed.find(f => !f.wh); if (nw) return ($('#bsE').textContent = `「${nw.name}」請選擇總部或永和店`);
      if (st.fixed.some(f => f.day < 1 || f.day > 31)) return ($('#bsE').textContent = '「幾號」請填 1～31');
      btn.disabled = true;
      try { const r = await api('bookSettings', { settings: st }); if (bookD) bookD.settings = r.settings; toast('已儲存'); location.hash = '#book'; }
      catch (x) { if (x.auth) return start(); $('#bsE').textContent = x.message; btn.disabled = false; }
    };
  };
  draw();
}

/* ---------- 預覽（?mock=1）用的假後端 ---------- */
const mockBook = { items: [], settings: { cats: ['房租', '電費', '水費', '網路電話', '勞健保', '稅金規費', '會計記帳', '廣告行銷', '軟體訂閱', '設備修繕', '其他'], pays: ['轉帳', '現金', '刷卡', '自動扣款'], whs: ['總部', '永和店'], fixed: [] }, seq: 0 };
function mockBookApi(action, d, need) {
  const s = need('book'), M = mockBook, copy = x => JSON.parse(JSON.stringify(x));
  if (action === 'bookData') return { ok: true, year: +d.year, items: copy(M.items.filter(x => x.date >= (d.year - 1) + '-12-01' && x.date <= d.year + '-12-31')), settings: copy(M.settings) };
  if (action === 'bookSave') {
    let o = M.items.find(x => x.id === d.id);
    const pics = l => (l || []).map(u => { if (/^stg:/.test(u)) return u.slice(4); const k = 'bk' + Date.now() + Math.random().toString(36).slice(2, 6); mockPhotos[k] = u; return k; });
    if (o) Object.assign(o, { ...d.item, fix: o.fix, photos: (o.photos || []).filter(p => !d.photoDel.includes(p)).concat(pics(d.photoAdd)) }); else { o = { id: 'BK' + String(++M.seq).padStart(3, '0'), ...d.item, photos: pics(d.photoAdd), by: s.name, at: localDay() }; M.items.push(o); }
    return { ok: true, item: copy(o) };
  }
  if (action === 'bookDelete') { M.items = M.items.filter(x => x.id !== d.id); return { ok: true, id: d.id }; }
  M.settings = { ...M.settings, ...copy(d.settings) }; return { ok: true, settings: copy(M.settings) };
}
