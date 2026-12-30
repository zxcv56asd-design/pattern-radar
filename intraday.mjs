// 型態雷達：盤中快照（給 Claude 盤中分析用）
// 抓自選台股、智能選股候選股、加權/櫃買指數（證交所基本市況報導）與台指期（期交所），
// 把「今天到目前為止」當成一根K棒接在日K後面，算出策略狀態與技術指標，寫到 intraday.json
import fs from 'node:fs';
import './engine.js';
const Engine = globalThis.Engine;
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return isFinite(v) ? v : null; };
const UA = 'Mozilla/5.0 (pattern-radar intraday)';
const tw = new Date(Date.now() + 8 * 3600e3), TODAY = tw.toISOString().slice(0, 10), HM = tw.toISOString().slice(11, 16), MIN = tw.getUTCHours() * 60 + tw.getUTCMinutes();
const row = r => { const [t, o, h, l, c, v] = r.split(','); return { t: t.slice(0, 10), o: +o, h: +h, l: +l, c: +c, v: +v }; };
const D = read('data.json', { stocks: {} }), WL = read('watchlist.json', { stocks: [] }), SC = read('scan.json', {}), NM = read('names.json', { list: [] }), CC = read('chips_cache.json', { days: {} }), CACHE = read('scan_cache.json', null);
const NI = new Map(NM.list.map(x => [x[0], x]));
// ---- 名單 ----
const U = new Map(); // id -> {src:[...]}
const add = (id, src) => { if (!/^\d{4,6}[A-Z]?$/.test(id)) return; const x = U.get(id) || { src: [] }; if (!x.src.includes(src)) x.src.push(src); U.set(id, x); };
for (const w of WL.stocks) add(String(w.id), '自選');
for (const x of SC.pre || []) add(x.id, '明天可能出現');
for (const x of SC.list || []) if (x.st2 === 'open' || x.days <= 1) add(x.id, '策略訊號');
for (const x of (SC.noMkt || []).filter(x => x.st2 === 'open' && x.el !== 0 && x.v20 >= 1000).slice(0, 15)) add(x.id, '參考訊號（不看大盤）');
const mktOf = id => (NI.get(id)?.[2] === 2 || D.stocks[id]?.mkt === 'otc') ? 'otc' : 'tse';
// ---- 即時報價 ----
let cookie = '';
try { const r = await fetch('https://mis.twse.com.tw/stock/index.jsp', { headers: { 'User-Agent': UA } }); cookie = (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; '); } catch { }
const keys = ['tse_t00.tw', 'otc_o00.tw', ...[...U.keys()].map(id => `${mktOf(id)}_${id}.tw`)], Q = {};
for (let i = 0; i < keys.length; i += 40) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(keys.slice(i, i + 40).join('|'))}&json=1&delay=0&_=${Date.now()}`, { headers: { 'User-Agent': UA, Referer: 'https://mis.twse.com.tw/stock/index.jsp', Cookie: cookie } });
      const j = await r.json();
      for (const m of j.msgArray || []) {
        const id = m.c === 't00' ? 'TAIEX' : m.c === 'o00' ? 'TPEX' : m.c, y = num(m.y);
        let p = num(m.z); if (p == null) p = num(String(m.b || '').split('_')[0]) ?? num(m.pz) ?? y;
        if (p == null || y == null) continue;
        Q[id] = { p, y, o: num(m.o) ?? p, h: num(m.h) ?? p, l: num(m.l) ?? p, v: num(m.v) ?? 0, d: `${m.d?.slice(0, 4)}-${m.d?.slice(4, 6)}-${m.d?.slice(6, 8)}`, t: m.t, name: m.n };
      }
      break;
    } catch (e) { await sleep(1500); }
  }
  await sleep(400);
}
// 測試用：MOCK=1 時用最近一天收盤假裝成今天盤中
if (process.env.MOCK) { const lastOf = id => { const b = (D.stocks[id]?.b || []).map(row); return b.at(-1) && b.at(-2) ? [b.at(-1), b.at(-2)] : null; };
  for (const id of ['TAIEX', ...U.keys()]) { const x = lastOf(id); if (x) Q[id] = { p: x[0].c, y: x[1].c, o: x[0].o, h: x[0].h, l: x[0].l, v: x[0].v * .6, d: TODAY, t: '11:00:00', name: id }; } }
const T0 = Q.TAIEX, open = !!T0 && T0.d === TODAY && (process.env.MOCK || (MIN >= 540 && MIN <= 14 * 60 + 40));
if (!open) { fs.writeFileSync('intraday.json', JSON.stringify({ date: TODAY, time: HM, open: false, note: T0 ? `報價日期 ${T0.d}，今天可能休市` : '抓不到報價' })); console.log('intraday: 休市或抓不到報價', T0?.d); process.exit(0); }
// ---- 台指期 ----
let FUT = null;
try {
  const r = await fetch('https://mis.taifex.com.tw/futures/api/getQuoteList', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Referer: 'https://mis.taifex.com.tw/futures/' }, body: JSON.stringify({ MarketType: '0', SymbolType: 'F', KindID: '1', CID: 'TXF', ExpireMonth: '', RowSize: '全部', PageNo: '', SortColumn: '', AscDesc: 'A' }) });
  const L = (await r.json())?.RtData?.QuoteList || [];
  const c = L.filter(x => num(x.CLastPrice) && !String(x.DispCName || '').includes('/')).sort((a, b) => (num(b.CTotalVolume) || 0) - (num(a.CTotalVolume) || 0))[0];
  if (c) { const p = num(c.CLastPrice), ref = num(c.CRefPrice); FUT = { name: c.DispCName, p, chg: +(p - ref).toFixed(0), pct: +((p / ref - 1) * 100).toFixed(2), basis: +(p - T0.p).toFixed(0), v: num(c.CTotalVolume), time: c.CTime }; }
} catch { }
// ---- 日K：快取（全市場 150 天）優先，其次 data.json＋hist ----
const histBars = id => { const rec = (D.stocks[id]?.b || []).map(row), f0 = rec[0]?.t || '9'; return [...(read(`hist/${id}.json`, { rows: [] }).rows || []).map(row).filter(q => q.t < f0), ...rec]; };
const cacheBars = id => { if (!CACHE) return []; const ds = Object.keys(CACHE.days).sort(), b = []; for (const d of ds) { const q = CACHE.days[d].q[id]; if (q && q[3] > 0) b.push({ t: d, o: q[0], h: q[1], l: q[2], c: q[3], v: q[4] }); } return b; };
const withToday = (b, q) => { const x = b.filter(k => k.t < TODAY); x.push({ t: TODAY, o: q.o, h: q.h, l: q.l, c: q.p, v: q.v, partial: 1 }); return x; };
const MA = (c, n) => { let s = 0; return c.map((v, i) => { s += v; if (i >= n) s -= c[i - n]; return i < n - 1 ? null : s / n; }); };
const EMA = (c, n) => { const k = 2 / (n + 1); let e = null; return c.map(v => e = e == null ? v : v * k + e * (1 - k)); };
const RSI = (c, n) => { let up = 0, dn = 0; return c.map((v, i) => { if (!i) return null; const ch = v - c[i - 1]; if (i <= n) { up += Math.max(ch, 0); dn += Math.max(-ch, 0); return i < n ? null : 100 - 100 / (1 + up / (dn || 1e-9)); } up = (up * (n - 1) + Math.max(ch, 0)) / n; dn = (dn * (n - 1) + Math.max(-ch, 0)) / n; return 100 - 100 / (1 + up / (dn || 1e-9)); }); };
const r1 = x => x == null || !isFinite(x) ? null : +x.toFixed(1), r2 = x => x == null || !isFinite(x) ? null : +x.toFixed(2);
// 大盤（含今天）
const TWB = withToday(histBars('TAIEX'), T0), twc = TWB.map(q => q.c), twm20 = MA(twc, 20), twm60 = MA(twc, 60), TBm = new Map(TWB.map((q, i) => [q.t, twm60[i] ? q.c > twm60[i] : null]));
const twE26 = EMA(twc, 26), twDif = EMA(twc, 12).map((v, i) => v - twE26[i]), twDea = EMA(twDif, 9), NT = TWB.length;
const market = { taiex: { p: T0.p, chg: r2(T0.p - T0.y), pct: r2((T0.p / T0.y - 1) * 100), h: T0.h, l: T0.l, ma20: r1(twm20[NT - 1]), ma60: r1(twm60[NT - 1]), aboveMA60: twc[NT - 1] > twm60[NT - 1], aboveMA20: twc[NT - 1] > twm20[NT - 1], wasAboveMA60Yesterday: twc[NT - 2] > twm60[NT - 2], macdOsc: r1(twDif[NT - 1] - twDea[NT - 1]), regime: Engine.market(TWB.map(q => ({ ...q, t: new Date(q.t) })))?.label },
  tpex: Q.TPEX ? { p: Q.TPEX.p, pct: r2((Q.TPEX.p / Q.TPEX.y - 1) * 100) } : null, fut: FUT };
const pat = Engine.analyze(TWB.map(q => ({ ...q, t: new Date(q.t) })), { k: 3, look: 40 });
market.taiex.patterns = pat.pats.map(p => ({ nm: p.nm, st: p.st, U: r1(p.U), D: r1(p.D) }));
market.taiex.levels = pat.lv.map(l => ({ k: l.k === 'R' ? '壓力' : '支撐', p: r1(l.p) }));
// 盤中時間進度（估計全日量用；台股 9:00–13:30）
const frac = Math.min(1, Math.max(0.05, (MIN - 540) / 270));
const alertsOf = id => (WL.stocks.find(w => String(w.id) === id)?.alerts || []);
const stocks = [];
for (const [id, info] of U) {
  const q = Q[id]; if (!q || q.d !== TODAY) continue;
  let b = cacheBars(id); if (b.length < 90) b = histBars(id); if (b.length < 60) continue;
  b = withToday(b, q); const N = b.length, c = b.map(k => k.c), v = b.map(k => k.v);
  const inst = b.map(k => { const x = CC.days?.[k.t]?.T?.[id]; return x ? [x[0], x[1]] : null; });
  const ST = Engine.stable(b, { mkt: b.map(k => TBm.get(k.t) ?? null), inst });
  const mp = b.map(k => (k.h + k.l) / 2), SM = n => { let s = null, acc = 0; return mp.map((x, i) => { if (i < n - 1) { acc += x; return null; } if (i === n - 1) { acc += x; s = acc / n; return s; } s = (s * (n - 1) + x) / n; return s; }); };
  const jaw = SM(13), teeth = SM(8), lips = SM(5), J = jaw[N - 9], T = teeth[N - 6], L = lips[N - 4];
  const al = i => jaw[i - 8] != null && lips[i - 3] > teeth[i - 5] && teeth[i - 5] > jaw[i - 8]; let run = 0; for (let i = N - 1; i > N - 60 && al(i); i--) run++;
  const e26 = EMA(c, 26), dif = EMA(c, 12).map((x, i) => x - e26[i]), dea = EMA(dif, 9), osc = dif.map((x, i) => x - dea[i]), rsi = RSI(c, 14), m20 = MA(c, 20), m60 = MA(c, 60), v20 = MA(v.slice(0, -1), 20).at(-1);
  const an = Engine.analyze(b.map(k => ({ ...k, t: new Date(k.t) })), { k: 3, look: 40 }), anY = Engine.analyze(b.slice(0, -1).map(k => ({ ...k, t: new Date(k.t) })), { k: 3, look: 40 });
  const brk = an.pats.filter(p => p.st !== 'in' && !anY.pats.some(o => o.nm === p.nm && o.st === p.st)).map(p => `${p.nm}${p.st === 'up' ? '向上突破' : '向下跌破'}`);
  const last = ST.at(-1), openT = ST.find(t => t.i1 == null), todaySig = ST.some(t => t.i0 === N - 1), exitToday = ST.find(t => t.i1 === N - 1);
  const preY = ST.pre?.(N - 2);
  const sum5 = k => { let s = 0, n = 0; for (let j = N - 6; j < N - 1; j++) if (inst[j]) { s += inst[j][k]; n++; } return n ? s : null; };
  stocks.push({ id, nm: NI.get(id)?.[1] || q.name || id, src: info.src, elec: NI.get(id)?.[3] ?? null,
    p: q.p, y: q.y, pct: r2((q.p / q.y - 1) * 100), o: q.o, h: q.h, l: q.l, time: q.t,
    volEstRatio: v20 ? r2(q.v / frac / v20) : null, v: q.v, v20: v20 ? Math.round(v20) : null,
    gator: { aligned: run > 0, days: run, lips: r1(L), teeth: r1(T), jaw: r1(J), aboveLips: q.p > L },
    macd: { difPct: r2(dif[N - 1] / q.p * 100), osc: r2(osc[N - 1]), oscPrev: r2(osc[N - 2]), turnedRed: osc[N - 1] > 0 && osc[N - 2] <= 0, turnedGreen: osc[N - 1] < 0 && osc[N - 2] >= 0 },
    rsi14: r1(rsi[N - 1]), ma20: r1(m20[N - 1]), ma60: r1(m60[N - 1]),
    inst5: { foreign: sum5(0), trust: sum5(1) },
    stable: { signalIfCloseHere: todaySig, yesterdayWasPre: !!preY,
      open: openT && openT.i0 < N - 1 ? { since: b[openT.i0].t, entry: c[openT.i0], tp: r2(openT.tg), sl: r2(openT.st), now: r2((q.p / c[openT.i0] - 1) * 100), daysLeft: openT.left } : null,
      exitToday: exitToday ? { why: exitToday.why, r: r2(exitToday.r), since: b[exitToday.i0].t } : null },
    patterns: an.pats.map(p => ({ nm: p.nm, st: p.st, U: r1(p.U), D: r1(p.D) })), breakoutsToday: brk,
    levels: an.lv.map(l => ({ k: l.k === 'R' ? '壓力' : '支撐', p: r1(l.p), gap: r2((l.p / q.p - 1) * 100) })).sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap)).slice(0, 3),
    alerts: alertsOf(id).map(a => ({ ...a, hit: a.dir === 'up' ? q.h >= a.p : q.l <= a.p })) });
}
fs.writeFileSync('intraday.json', JSON.stringify({ date: TODAY, time: HM, open: true, progress: r2(frac), market, stocks }));
console.log(`intraday: ${TODAY} ${HM} 大盤 ${T0.p}（${market.taiex.pct}%），${stocks.length} 檔`);
