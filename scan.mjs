// 型態雷達：智能選股（全市場掃描「穩定短線」策略）
// 每天抓上市、上櫃全部股票的日K（證交所 MI_INDEX、櫃買中心每日收盤行情），保留最近 150 個交易日在 scan_cache.json（用 Actions cache 保存，不進版控）
// 法人買賣超用 chips_cache.json（chips.mjs 抓的全市場 T86／櫃買三大法人）
// 結果寫到 scan.json 給 App 的「智能選股」分頁
import fs from 'node:fs';
import './engine.js';
const Engine = globalThis.Engine;
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return isFinite(v) ? v : null; };
const HDR = { 'User-Agent': 'Mozilla/5.0 (pattern-radar daily job)', Accept: 'application/json' };
async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const c = new AbortController(), to = setTimeout(() => c.abort(), 60000); const r = await fetch(url, { headers: HDR, signal: c.signal }); clearTimeout(to); if (r.ok) { const t = await r.text(); try { return JSON.parse(t); } catch { } } } catch { }
    await sleep(4000 * (i + 1));
  }
  return null;
}
const tablesOf = j => Array.isArray(j?.tables) ? j.tables : j?.fields && j?.data ? [{ fields: j.fields, data: j.data }] : [];
const col = (f, ...names) => f.findIndex(x => names.some(n => String(x).replace(/\s/g, '').includes(n)));
const KEEP = 150;
const row = r => { const [t, o, h, l, c, v] = r.split(','); return { t: t.slice(0, 10), o: +o, h: +h, l: +l, c: +c, v: +v }; };
const D = read('data.json', { stocks: {} });
const TW = [...(read('hist/TAIEX.json', { rows: [] }).rows || []).map(row), ...(D.stocks.TAIEX?.b || []).map(row)];
const twMap = new Map(TW.map(q => [q.t, q])); const twBars = [...twMap.values()].sort((a, b) => a.t < b.t ? -1 : 1);
const dates = twBars.map(q => q.t).slice(-KEEP);
const C = read('scan_cache.json', { days: {} });
// 1) 補齊缺的交易日
let fetched = 0;
for (const d of dates) {
  if (C.days[d]?.tse && C.days[d]?.otc) continue;
  const ymd = d.replace(/-/g, ''), slash = d.replace(/-/g, '/');
  const day = C.days[d] || { q: {} };
  if (!day.tse) {
    const j = await getJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`);
    const t = tablesOf(j).find(t => t.fields && col(t.fields, '證券代號') >= 0 && col(t.fields, '收盤價') >= 0);
    if (t) { const f = t.fields, ic = col(f, '證券代號'), io = col(f, '開盤價'), ih = col(f, '最高價'), il = col(f, '最低價'), icl = col(f, '收盤價'), iv = col(f, '成交股數');
      for (const r of t.data) { const c = num(r[icl]); if (c == null) continue; day.q[String(r[ic]).trim()] = [num(r[io]) ?? c, num(r[ih]) ?? c, num(r[il]) ?? c, c, Math.round((num(r[iv]) || 0) / 1000)]; }
      day.tse = 1; }
    await sleep(2500);
  }
  if (!day.otc) {
    const j = await getJSON(`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${slash}&type=EW&response=json`);
    const t = tablesOf(j).find(t => t.fields && col(t.fields, '代號') >= 0 && col(t.fields, '收盤') >= 0);
    if (t) { const f = t.fields, ic = col(f, '代號'), io = col(f, '開盤'), ih = col(f, '最高'), il = col(f, '最低'), icl = col(f, '收盤'), iv = col(f, '成交股數');
      for (const r of t.data) { const c = num(r[icl]); if (c == null) continue; const k = String(r[ic]).trim(); if (!day.q[k]) day.q[k] = [num(r[io]) ?? c, num(r[ih]) ?? c, num(r[il]) ?? c, c, Math.round((num(r[iv]) || 0) / 1000)]; }
      day.otc = 1; }
    await sleep(2500);
  }
  C.days[d] = day; fetched++;
  if (fetched % 20 === 0) { console.log('scan: 已補', fetched, '天'); fs.writeFileSync('scan_cache.json', JSON.stringify(C)); }
}
for (const d of Object.keys(C.days)) if (!dates.includes(d)) delete C.days[d];
fs.writeFileSync('scan_cache.json', JSON.stringify(C));
const have = dates.filter(d => C.days[d]?.tse);
console.log(`scan: 快取 ${have.length}/${dates.length} 天，本次補 ${fetched} 天`);
if (have.length < 90) { console.log('scan: 資料不足 90 天，下次再掃'); process.exit(0); }
// 2) 掃描
const CC = read('chips_cache.json', { days: {} }), NM = read('names.json', { list: [] });
const NI = new Map(NM.list.map(x => [x[0], x]));
const MA = (c, n) => { let s = 0; return c.map((v, i) => { s += v; if (i >= n) s -= c[i - n]; return i < n - 1 ? null : s / n; }); };
const twAll = twBars.map(q => q.c), twm = MA(twAll, 60), TB = new Map(twBars.map((q, i) => [q.t, twm[i] ? q.c > twm[i] : null]));
const mktNow = TB.get(have.at(-1));
const codes = new Set(); for (const d of have) for (const k of Object.keys(C.days[d].q)) codes.add(k);
const out = [], outNoMkt = [], pre = [];let scanned = 0;
for (const id of codes) {
  if (!/^[1-9]\d{3}$/.test(id)) continue;                    // 只看一般股票（排除 ETF、權證、特別股）
  const b = []; for (const d of have) { const q = C.days[d].q[id]; if (q && q[3] > 0) b.push({ t: d, o: q[0], h: q[1], l: q[2], c: q[3], v: q[4] }); }
  if (b.length < 90 || b.at(-1).t !== have.at(-1)) continue;
  scanned++;
  const N = b.length, inst = b.map(q => { const x = CC.days?.[q.t]?.T?.[id]; return x ? [x[0], x[1]] : null; });
  const v20 = b.slice(-20).reduce((s, q) => s + q.v, 0) / 20, info = NI.get(id);
  const base = { id, nm: info?.[1] || id, mk: info?.[2] || null, el: info?.[3] ?? null, c: b[N - 1].c, chg: (b[N - 1].c / b[N - 2].c - 1) * 100, v20: Math.round(v20) };
  for (const [useMkt, list] of [[true, out], [false, outNoMkt]]) {
    const T = Engine.stable(b, { mkt: useMkt ? b.map(q => TB.get(q.t) ?? null) : null, inst });
    for (const t of T) if (t.i0 >= N - 10) list.push({ ...base, d: b[t.i0].t, days: N - 1 - t.i0, p0: b[t.i0].c, tg: +t.tg.toFixed(2), st: +t.st.toFixed(2), st2: t.i1 == null ? 'open' : t.why, d1: t.i1 != null ? b[t.i1].t : null, r: +t.r.toFixed(2), left: t.left ?? null });
    if (useMkt && T.pre?.(N - 1)) pre.push(base);
  }
}
const sortFn = (a, b) => a.days - b.days || (b.el ?? 0) - (a.el ?? 0) || b.v20 - a.v20;
out.sort(sortFn); outNoMkt.sort(sortFn); pre.sort((a, b) => (b.el ?? 0) - (a.el ?? 0) || b.v20 - a.v20);
fs.writeFileSync('scan.json', JSON.stringify({ date: have.at(-1), mkt: mktNow, n: scanned, list: out, noMkt: mktNow ? [] : outNoMkt.slice(0, 80), pre: pre.slice(0, 60) }));
console.log(`scan: ${have.at(-1)} 大盤${mktNow ? '季線上' : '季線下'}，掃描 ${scanned} 檔，近 10 日訊號 ${out.length} 檔（不看大盤 ${outNoMkt.length}），準備中 ${pre.length}`);
