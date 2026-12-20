// 型態雷達：自選台股的外資、投信每日買賣超（張），給「穩定短線」策略用
// 第一次抓 2021 年起的全部資料（FinMind 公開資料），之後每次只補最近幾天，存在 hist/inst_<代號>.json
import fs from 'node:fs';
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const WL = read('watchlist.json', { stocks: [] });
const ONLY = (process.env.ONLY || '').split(',').map(s => s.trim()).filter(Boolean);
const ids = WL.stocks.map(w => String(w.id)).filter(id => /^\d{4,6}[A-Z]?$/.test(id) && (!ONLY.length || ONLY.includes(id)));
fs.mkdirSync('hist', { recursive: true });
async function get(id, start) {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInstitutionalInvestorsBuySell&data_id=${id}&start_date=${start}`);
      const j = await r.json(); if (j.status === 200) return j.data; console.log(id, j.status, j.msg);
    } catch (e) { console.log(id, e.message); }
    await sleep(4000);
  }
  return null;
}
for (const id of ids) {
  const f = `hist/inst_${id}.json`, old = read(f, null), rows = new Map((old?.I || []).map(x => [x[0], x]));
  const last = old?.I?.at(-1)?.[0];
  const start = last ? new Date(Date.parse(last) - 10 * 864e5).toISOString().slice(0, 10) : '2021-06-01';
  const data = await get(id, start); await sleep(1200);
  if (!data) continue;
  const day = {};
  for (const x of data) { const d = day[x.date] ||= [0, 0, 0]; const n = (x.buy - x.sell) / 1000; if (/Foreign/.test(x.name)) d[0] += n; else if (/Investment_Trust/.test(x.name)) d[1] += n; else d[2] += n; }
  for (const [d, v] of Object.entries(day)) rows.set(d, [d, ...v.map(Math.round)]);
  const I = [...rows.values()].sort((a, b) => a[0] < b[0] ? -1 : 1);
  fs.writeFileSync(f, JSON.stringify({ id, I }));
  console.log(`inst ${id}: ${I.length} 天（到 ${I.at(-1)?.[0]}）`);
}
