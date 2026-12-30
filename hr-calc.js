/* ============================== 人資計算（純函式，沒有讀寫資料） ==============================
 * 網站與後端（Google Apps Script）共用同一份：後端 gas/Code.gs 裡 HRC:BEGIN ～ HRC:END 之間是這個檔案的複本，
 * 修改後請執行 build-hr.py 同步，兩邊算出來的出勤、特休、薪資才會一致。
 * 日期一律用 'yyyy-MM-dd' 字串、時間用 'HH:mm'，不受時區影響。
 */
const HRC = (() => {
  /** 假別：pay＝給薪比例（1 全薪、0.5 半薪、0 不給薪）；maxDays＝每年上限（僅提醒） */
  const LEAVE_TYPES = {
    '特休': { pay: 1 }, '事假': { pay: 0, maxDays: 14 }, '病假': { pay: 0.5, maxDays: 30 }, '生理假': { pay: 0.5, maxDays: 12 },
    '婚假': { pay: 1, maxDays: 8 }, '喪假': { pay: 1 }, '公假': { pay: 1 }, '產假': { pay: 1 }, '陪產檢及陪產假': { pay: 1, maxDays: 7 },
    '補休': { pay: 1 }, '其他（不給薪）': { pay: 0 },
  };
  const OT_TYPES = ['平日', '休息日', '國定假日'];
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  const pad = n => String(n).padStart(2, '0');
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const parseD = s => { const p = String(s).slice(0, 10).split('-').map(Number); return { y: p[0], m: p[1], d: p[2] }; };
  const dayNum = s => { const p = parseD(s); return Date.UTC(p.y, p.m - 1, p.d) / 864e5; };
  const fromNum = n => { const t = new Date(n * 864e5); return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
  const weekday = s => new Date(dayNum(s) * 864e5).getUTCDay();
  const mins = hm => { const p = String(hm || '0:0').split(':').map(Number); return (p[0] || 0) * 60 + (p[1] || 0); };
  const tmin = at => mins(String(at).slice(11, 16));
  const addYM = (s, years, months) => {
    const p = parseD(s), t = new Date(Date.UTC(p.y + years, p.m - 1 + months, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, Math.min(p.d, last));
  };
  const daysInMonth = month => { const p = month.split('-').map(Number); return new Date(Date.UTC(p[0], p[1], 0)).getUTCDate(); };
  const r1 = v => Math.round(v * 10) / 10;
  const hm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
  const money = v => Math.round(v);

  /** 班別：上班日（0＝週日）、上下班時間、休息分鐘 */
  function shiftOf(p) {
    const st = mins(p.shiftStart || '10:00'), en = mins(p.shiftEnd || '19:00'), brk = Number(p.breakMin) || 0;
    return { st, en, brk, workMin: Math.max(0, en - st - brk), days: (p.workdays && p.workdays.length ? p.workdays : [1, 2, 3, 4, 5, 6]).map(Number) };
  }

  /** 當天的班：班表有排就照班表（班別名稱／休／特休），沒排就照每週固定班。S.shifts＝班別選項 [{name, start, end, brk}] */
  function dayShift(p, date, S) {
    const base = shiftOf(p), code = (p.roster && p.roster[date]) || '';
    if (!code) return Object.assign({}, base, { wd: base.days.indexOf(weekday(date)) >= 0, code: '' });
    if (code === '休') return Object.assign({}, base, { wd: false, code });
    const def = ((S && S.shifts) || []).filter(x => x.name === code)[0];
    const st = def ? mins(def.start) : base.st, en = def ? mins(def.end) : base.en, brk = def ? Number(def.brk) || 0 : base.brk;
    return { st, en, brk, workMin: Math.max(0, en - st - brk), days: base.days, wd: true, code, annual: code === '特休' };
  }
  /** 從 today 起 n 天的班（員工打卡頁「我的班表」）。leaves：已核准的請假 */
  function upcoming(p, leaves, S, today, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const d = fromNum(dayNum(today) + i), sh = dayShift(p, d, S);
      const lv = leaves.filter(l => splitOf(l)[d]).map(l => l.leaveType);
      if (sh.annual && lv.indexOf('特休') < 0) lv.push('特休');
      out.push({ date: d, w: WEEK[weekday(d)], wd: sh.wd, shift: sh.annual ? '' : sh.code, start: hm(sh.st), end: hm(sh.en), leave: lv.join('、') });
    }
    return out;
  }
  /** 班表上排的特休天數：只算 from～to 期間內、而且沒有特休申請單（covered）的日子，避免重複扣 */
  function rosterAnnualDays(roster, from, to, covered) {
    return Object.keys(roster || {}).filter(d => roster[d] === '特休' && d >= from && d <= to && !(covered && covered[d])).length;
  }

  /** 特休天數級距（勞基法第 38 條）：滿 6 個月 3 天、1 年 7 天、2 年 10 天、3 年 14 天、5 年 15 天、10 年起每年加 1 天，最多 30 天 */
  function annualDaysFor(years) {
    if (years < 1) return 3; if (years < 2) return 7; if (years < 3) return 10; if (years < 5) return 14; if (years < 10) return 15;
    return Math.min(30, 15 + (years - 9));
  }
  /** 特休（曆年制）：每年 1/1～12/31 一期，整年天數依「當年 1/1 的年資」。
   *  1/1 還沒滿 1 年的：滿 6 個月那天起 3 天；滿 1 年那天落在這一年，再加 7 天 ×（滿 1 年到 12/31 的天數 ÷ 365），以半天為單位 */
  function annualLeave(hire, asOf) {
    if (!hire) return null;
    const Y = String(asOf).slice(0, 4), jan1 = Y + '-01-01', dec31 = Y + '-12-31';
    const six = addYM(hire, 0, 6), one = addYM(hire, 1, 0);
    let n = 0;
    while (addYM(hire, n + 1, 0) <= jan1) n++;
    if (n >= 1) return { days: annualDaysFor(n), from: jan1, to: dec31, label: `${Y} 年度・1/1 滿 ${n} 年` };
    if (asOf < six) return { days: 0, from: hire > jan1 ? hire : jan1, to: fromNum(dayNum(six) - 1), label: '未滿 6 個月', next: six };
    let days = six >= jan1 ? 3 : 0;
    if (one >= jan1 && one <= dec31) days += Math.round(7 * (dayNum(dec31) - dayNum(one) + 1) / 365 * 2) / 2;
    return { days, from: six > jan1 ? six : jan1, to: dec31, label: `${Y} 年度・到職未滿 1 年（依比例）` };
  }
  /** 特休遞延（曆年制）：從系統開始記錄的那一年起，每年沒休完的天數全部加進下一年（一直累積）。
   *  adj＝{ 期別起日: 調整天數 }（主管在員工資料調整的天數，只算那一期）；usedOf(a)＝那一期已休天數（已核准＋班表） */
  const ANNUAL_CARRY_FROM = '2026-12-04'; // 系統開始記錄特休的日子；更早的期別沒有請假資料，不算遞延
  function annualChain(hire, asOf, adj, usedOf) {
    const cur = annualLeave(hire, asOf);
    if (!cur) return null;
    adj = adj || {};
    let a = annualLeave(hire, hire > ANNUAL_CARRY_FROM ? hire : ANNUAL_CARRY_FROM), carry = 0, n = 0;
    while (a && a.from < cur.from && n++ < 80) {
      const total = a.days + carry + (Number(adj[a.from]) || 0);
      carry = Math.max(0, Math.round((total - usedOf(a)) * 100) / 100);
      a = annualLeave(hire, fromNum(dayNum(a.to) + 1));
    }
    const adjust = Number(adj[cur.from]) || 0;
    return Object.assign({}, cur, { carry, adjust, total: Math.round((cur.days + carry + adjust) * 100) / 100 });
  }
  /** 員工資料裡的特休調整：新格式是 { 期別起日: 天數 }；舊資料只有一個數字＝算在目前這一期 */
  function adjMapOf(p, curFrom) {
    let m = p && p.leaveAdjMap;
    if (typeof m === 'string') { try { m = m ? JSON.parse(m) : null; } catch (e) { m = null; } }
    if (m && typeof m === 'object') return m;
    const n = Number(p && p.leaveAdjust) || 0;
    return n && curFrom ? { [curFrom]: n } : {};
  }
  /** 年資：「3 年 4 個月」 */
  function seniority(hire, asOf) {
    if (!hire || asOf < hire) return '';
    let m = 0;
    while (addYM(hire, 0, m + 1) <= asOf) m++;
    return (m >= 12 ? Math.floor(m / 12) + ' 年 ' : '') + (m % 12) + ' 個月';
  }

  /** 請假每天幾小時：{ 'yyyy-MM-dd': 小時 }。全天＝每個上班日 dayHours；半天＝dayHours/2；時數＝指定 */
  function leaveSplit(req, p, S) {
    const dh = Number(S.dayHours) || 8, out = {};
    if (req.unit === '時數') { out[req.start] = Math.min(dh, Math.max(0.5, Number(req.hours) || 0)); return out; }
    if (req.unit === '上半天' || req.unit === '下半天') { out[req.start] = dh / 2; return out; }
    for (let n = dayNum(req.start), e = dayNum(req.end || req.start); n <= e && n - dayNum(req.start) < 62; n++) {
      const d = fromNum(n);
      if (dayShift(p, d, S).wd) out[d] = dh; // 照班表：排休的日子不扣假
    }
    return out;
  }
  const splitOf = r => { if (r.split && typeof r.split === 'object') return r.split; try { return JSON.parse(r.split || '{}'); } catch (e) { return {}; } };

  /** 單日出勤。clocks：當天打卡 [{type:'上班'|'下班', at:'yyyy-MM-dd HH:mm:ss'}]；leaves：已核准的請假 */
  function dayAttendance(p, date, clocks, leaves, S, today) {
    const sh = dayShift(p, date, S), wd = sh.wd, grace = Number(S.grace) || 0;
    const ins = clocks.filter(c => c.type === '上班').map(c => c.at).sort(), outs = clocks.filter(c => c.type === '下班').map(c => c.at).sort();
    const tin = ins[0] || '', tout = outs.length ? outs[outs.length - 1] : '';
    const lv = leaves.map(l => ({ type: l.leaveType, h: splitOf(l)[date] || 0 })).filter(x => x.h);
    if (sh.annual && !lv.some(x => x.type === '特休')) lv.push({ type: '特休', h: Number(S.dayHours) || 8, roster: true }); // 班表排特休＝全天特休
    const leaveHours = lv.reduce((t, x) => t + x.h, 0);
    let workedMin = 0, lateMin = 0, earlyMin = 0;
    if (tin && tout && tout > tin) {
      const a = Math.max(tmin(tin), sh.st), b = Math.min(tmin(tout), sh.en), raw = Math.max(0, b - a);
      workedMin = Math.max(0, raw - (raw > 300 ? sh.brk : 0));
    }
    if (wd && !leaveHours) {
      if (tin && tmin(tin) - sh.st > grace) lateMin = tmin(tin) - sh.st;
      if (tout && date < today && sh.en - tmin(tout) > 0) earlyMin = sh.en - tmin(tout);
    }
    const past = date < today && !(S.since && date < S.since) && !(p.hireDate && date < p.hireDate); // 開始使用前、到職前不算曠職／缺卡
    const absent = wd && past && !tin && !tout && !leaveHours; // 有請假（含半天）就不算曠職
    const missing = wd && past && !absent && !leaveHours && (!tin || !tout);
    let status = !wd ? (tin || tout ? '休假日出勤' : '休') : leaveHours ? lv.map(x => x.type).join('、') : absent ? '曠職' : missing ? '缺卡' : lateMin ? '遲到' : earlyMin ? '早退' : tin ? '正常' : '';
    if (wd && leaveHours && (tin || tout)) status += '＋出勤';
    return { date, w: WEEK[weekday(date)], wd, shift: sh.code, start: hm(sh.st), end: hm(sh.en), in: tin.slice(11, 16), out: tout.slice(11, 16), workedMin, lateMin, earlyMin, leaveHours, leaves: lv, absent, missing, status };
  }

  /** 整月出勤。reqs：這個人「已核准」的申請（請假、加班） */
  function monthAttendance(p, month, clocks, reqs, S, today) {
    const leaves = reqs.filter(r => r.kind === '請假'), ots = reqs.filter(r => r.kind === '加班' && String(r.start).slice(0, 7) === month);
    const days = [];
    for (let d = 1; d <= daysInMonth(month); d++) {
      const date = month + '-' + pad(d);
      days.push(dayAttendance(p, date, clocks.filter(c => c.date === date), leaves, S, today));
    }
    const sum = { workDays: 0, attended: 0, workedMin: 0, lateCount: 0, lateMin: 0, earlyCount: 0, earlyMin: 0, absentDays: 0, missing: 0, leaveHours: {}, otHours: {} };
    days.forEach(x => {
      if (x.wd && x.date < today) sum.workDays++;
      if (x.in || x.out) sum.attended++;
      sum.workedMin += x.workedMin;
      if (x.lateMin) { sum.lateCount++; sum.lateMin += x.lateMin; }
      if (x.earlyMin) { sum.earlyCount++; sum.earlyMin += x.earlyMin; }
      if (x.absent) sum.absentDays++;
      if (x.missing) sum.missing++;
      x.leaves.forEach(l => { sum.leaveHours[l.type] = r1((sum.leaveHours[l.type] || 0) + l.h); });
    });
    ots.forEach(o => { sum.otHours[o.otType] = r1((sum.otHours[o.otType] || 0) + Number(o.hours)); });
    return { month, days, sum };
  }

  /** 加班費倍率（勞基法第 24、39 條）：平日前 2 小時 1.34、再 2 小時 1.67；休息日 2/6/其後 1.34/1.67/2.67；國定假日加倍 */
  function otFactor(type, h, hourly) {
    if (type === '休息日') return Math.min(h, 2) * 1.34 + Math.min(Math.max(h - 2, 0), 6) * 1.67 + Math.max(h - 8, 0) * 2.67;
    if (type === '國定假日') return h * (hourly ? 2 : 1);
    return Math.min(h, 2) * 1.34 + Math.max(h - 2, 0) * 1.67;
  }

  /** 薪資計算表的欄位：[代號, 名稱, earn 加項｜deduct 扣項] */
  const PAY_COLS = [['base', '本薪', 'earn'], ['allow', '全勤獎金', 'earn'], ['ot', '加班費', 'earn'], ['sale', '銷售獎金', 'earn'], ['bonus', '獎金', 'earn'], ['otherEarn', '其他加項', 'earn'],
    ['leave', '請假扣薪', 'deduct'], ['late', '遲到扣薪', 'deduct'], ['labor', '勞保', 'deduct'], ['health', '健保', 'deduct'], ['pension', '勞退自提', 'deduct'], ['otherDeduct', '其他扣項', 'deduct']];
  /** 薪資。回傳明細行 [{name, amount, kind:'earn'|'deduct', note, cat}] 與應發、應扣、實發。
   *  sale：門市銷售獎金 { n 台數, rate 每台金額, note }
   *  overrides：計算表上手動填的金額 { 欄位代號: 金額 }，會取代自動算的那一欄；cols＝各欄金額、auto＝自動算的各欄金額 */
  function computePay(p, month, att, reqs, S, adjustments, overrides, sale) {
    const hourly = p.payType === '時薪', salary = Number(p.salary) || 0;
    const rate = hourly ? salary : salary / 240; // 月薪換算時薪＝月薪 ÷ 30 ÷ 8
    const lines = [], add = (name, amount, kind, note, cat) => { amount = money(amount); if (amount) lines.push({ name, amount, kind, note: note || '', cat }); };
    const workedH = r1(att.sum.workedMin / 60);
    if (hourly) add('時薪', workedH * rate, 'earn', `${workedH} 小時 × ${salary}`, 'base');
    else add('本薪', salary, 'earn', '', 'base');
    (p.allowances || []).forEach(a => add(a.name || '加給', Number(a.amount) || 0, 'earn', '', 'allow'));
    // 請假：月薪扣除不給薪部分；時薪補發給薪部分
    Object.keys(att.sum.leaveHours).forEach(t => {
      const h = att.sum.leaveHours[t], pay = (LEAVE_TYPES[t] || { pay: 0 }).pay;
      if (hourly) { if (pay > 0) add(`${t}（${pay === 1 ? '全薪' : '半薪'}）`, h * rate * pay, 'earn', `${h} 小時`, 'base'); }
      else if (pay < 1) add(`${t}${pay ? '（半薪）' : ''}扣薪`, h * rate * (1 - pay), 'deduct', `${h} 小時`, 'leave');
    });
    // 加班（已核准）
    let otH = 0;
    reqs.filter(r => r.kind === '加班' && String(r.start).slice(0, 7) === month).forEach(r => {
      const h = Number(r.hours) || 0; otH += h;
      add(`加班費（${r.otType} ${String(r.start).slice(5, 10)}）`, rate * otFactor(r.otType, h, hourly), 'earn', `${h} 小時`, 'ot');
    });
    if (S.lateDeduct && !hourly && att.sum.lateMin) add('遲到扣薪', att.sum.lateMin * rate / 60, 'deduct', `${att.sum.lateMin} 分鐘`, 'late');
    add('勞保自付', Number(p.laborIns) || 0, 'deduct', '', 'labor');
    add('健保自付', Number(p.healthIns) || 0, 'deduct', '', 'health');
    const pensionBase = hourly ? lines.filter(l => l.kind === 'earn').reduce((t, l) => t + l.amount, 0) : salary;
    if (Number(p.pensionPct)) add(`勞退自提 ${p.pensionPct}%`, pensionBase * Number(p.pensionPct) / 100, 'deduct', '', 'pension');
    if (sale && sale.n) add('銷售獎金', sale.n * sale.rate, 'earn', `${sale.note || sale.n + ' 台'} × ${sale.rate}`, 'sale');
    (adjustments || []).forEach(a => { const v = Number(a.amount) || 0; if (v) add(a.name || (v > 0 ? '其他加項' : '其他扣項'), Math.abs(v), v > 0 ? 'earn' : 'deduct', a.note, v > 0 ? 'otherEarn' : 'otherDeduct'); });
    const sumBy = () => { const o = {}; lines.forEach(l => { o[l.cat] = (o[l.cat] || 0) + l.amount; }); return o; };
    const auto = sumBy(), ov = {};
    PAY_COLS.forEach(([c, label, kind]) => { // 計算表上手動填的欄位：取代自動算的金額
      const raw = overrides && overrides[c];
      if (raw == null || raw === '') return;
      const v = money(Math.abs(Number(raw) || 0));
      ov[c] = v;
      for (let i = lines.length - 1; i >= 0; i--) if (lines[i].cat === c) lines.splice(i, 1);
      if (v) lines.push({ name: label, amount: v, kind, note: '手動填寫', cat: c });
    });
    const cols = sumBy();
    const gross = lines.filter(l => l.kind === 'earn').reduce((t, l) => t + l.amount, 0);
    const deduct = lines.filter(l => l.kind === 'deduct').reduce((t, l) => t + l.amount, 0);
    return { lines, cols, auto, overrides: ov, gross, deduct, net: gross - deduct, rate: r1(rate), workedHours: workedH, otHours: r1(otH), absentDays: att.sum.absentDays, lateMin: att.sum.lateMin };
  }

  return { LEAVE_TYPES, OT_TYPES, WEEK, PAY_COLS, dayShift, rosterAnnualDays, upcoming, annualLeave, annualChain, adjMapOf, annualDaysFor, seniority, leaveSplit, splitOf, dayAttendance, monthAttendance, computePay, otFactor, shiftOf, weekday, daysInMonth, addYM, dayNum, fromNum, mins };
})();
