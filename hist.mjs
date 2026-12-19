// 型態雷達：長期日K（給 K 線圖縮小看好幾年用）
// 每檔第一次加入時向 Yahoo Finance 抓最近 5 年日K，存在 hist/<代號>.json；之後每 30 天重抓一次。
// App 會把這些舊K棒接在 data.json 最近的K棒前面。
import fs from 'node:fs';
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const isUS = id => /^\^?[A-Z][A-Z0-9.\-]{0,9}$/.test(id) && !['TAIEX', 'TPEX'].includes(id);
export const histFile = id => `hist/${id.replace(/\^/g, '_')}.json`;
const today = new Date().toISOString().slice(0, 10);
const WL = read('watchlist.json', { stocks: [] }), D = read('data.json', { stocks: {} }), IDX = read('hist/index.json', {});
const ONLY = (process.env.ONLY || '').split(',').map(s => s.trim()).filter(Boolean);
fs.mkdirSync('hist', { recursive: true });

async function yahoo(sym) {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) return null; const j = await r.json(), x = j?.chart?.result?.[0]; if (!x?.timestamp) return null;
    const q = x.indicators.quote[0], off = (x.meta.gmtoffset || 0) * 1000, out = [];
    x.timestamp.forEach((t, i) => {
      const [o, h, l, c] = [q.open[i], q.high[i], q.low[i], q.close[i]]; if (![o, h, l, c].every(v => v > 0)) return;
      const d = new Date(t * 1000 + off), iso = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
      const rd = v => +v.toFixed(v >= 1000 ? 2 : v >= 10 ? 2 : 3);
      out.push(`${iso},${rd(o)},${rd(h)},${rd(l)},${rd(c)},${sym === '^TWII' ? 0 : Math.round((q.volume[i] || 0) / 1000)}`);
    });
    return out.length > 30 ? out : null;
  } catch { return null; }
}
const ids = [...new Set(['TAIEX', '^SOX', ...WL.stocks.map(w => String(w.id)).filter(id => id !== 'TAIEX')])];
for (const id of ids) {
  if (ONLY.length && !ONLY.includes(id)) continue;
  const last = IDX[id], age = last ? (Date.parse(today) - Date.parse(last)) / 864e5 : 1e9;
  if (fs.existsSync(histFile(id)) && age < (id === '^SOX' ? 1 : 30)) continue; // 費半每天更新（SAR 策略的過濾條件要用）
  const syms = id === 'TAIEX' ? ['^TWII'] : isUS(id) ? [id] : D.stocks[id]?.mkt === 'otc' ? [id + '.TWO', id + '.TW'] : [id + '.TW', id + '.TWO'];
  let rows = null; for (const s of syms) { rows = await yahoo(s); if (rows) break; await sleep(600); }
  if (!rows) { console.log(`hist ${id}: 抓不到`); continue; }
  fs.writeFileSync(histFile(id), JSON.stringify({ id, src: 'yahoo', rows }));
  IDX[id] = today; console.log(`hist ${id}: ${rows.length} 根（${rows[0].slice(0, 10)} 起）`);
  await sleep(800);
}
fs.writeFileSync('hist/index.json', JSON.stringify(IDX, null, 1) + '\n');
