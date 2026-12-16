// 型態雷達：每天收盤後由 GitHub Actions 執行
// 1. 讀 watchlist.json  2. 向臺灣證券交易所抓日K（缺的會自動回補）
// 3. 用 engine.js 辨識型態  4. 有突破/跌破/到價就推播  5. 寫回 data.json、state.json
import fs from 'node:fs';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('./engine.js');
const E = globalThis.Engine;

const MONTHS = +(process.env.MONTHS || 6);      // 回補幾個月
const KEEP = 260;                               // 每檔最多保留幾根K棒
const OPT = { k: 3, look: 40 };
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => parseFloat(String(s ?? '').replace(/,/g, ''));
const pad = n => String(n).padStart(2, '0');
const rocToIso = s => { const [y, m, d] = s.split('/').map(Number); return `${y + 1911}-${pad(m)}-${pad(d)}`; };
const fmt = x => x >= 1000 ? x.toFixed(0) : x >= 100 ? x.toFixed(1) : x.toFixed(2);
const HDR = { 'User-Agent': 'Mozilla/5.0 (pattern-radar daily job)', Accept: 'application/json' };

async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: HDR });
      if (r.ok) { const t = await r.text(); try { return JSON.parse(t); } catch { /* 被擋時會回 HTML */ } }
    } catch { /* 網路錯誤，稍後重試 */ }
    await sleep(5000 * (i + 1));
  }
  return null;
}

const W = read('watchlist.json', { stocks: [] });
const D = read('data.json', { updated: null, stocks: {} });
const ST = read('state.json', {});
const isUS = id => /^\^?[A-Z][A-Z0-9.\-]{0,9}$/.test(id) && id !== 'TAIEX';   // 美股代號或指數（如 NVDA、^SOX）
const watch = (W.stocks || []).slice().filter(w => /^([0-9A-Z]{2,8}|TAIEX)$/.test(String(w.id)) || isUS(String(w.id)));
watch.forEach(w => { w.id = String(w.id); });
// App 新增股票時只抓那幾檔（ONLY=2881,6274），其餘不動，速度快很多
const ONLY = new Set(String(process.env.ONLY || '').split(',').map(x => x.trim()).filter(Boolean));
if (!watch.some(w => w.id === 'TAIEX')) watch.unshift({ id: 'TAIEX', name: '加權指數', hidden: true });  // 大盤一定要抓，用來判斷多空
const todo = ONLY.size ? watch.filter(w => ONLY.has(w.id)) : watch;
const GAP = ONLY.size ? 1200 : 3500;
const rowsOf = id => {
  const m = new Map();
  for (const r of (D.stocks[id]?.b || [])) m.set(r.slice(0, 10), r);
  return m;
};

// 一個月的日K（證交所 STOCK_DAY；加權指數用 MI_5MINS_HIST）
async function month(id, y, m) {
  if (id === 'TAIEX') {
    const j = await getJSON(`https://www.twse.com.tw/indicesReport/MI_5MINS_HIST?response=json&date=${y}${pad(m)}01`);
    if (!j || j.stat !== 'OK' || !Array.isArray(j.data)) return [];
    return j.data.map(r => [rocToIso(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4])])
      .filter(r => r.slice(1).every(Number.isFinite) && r[4] > 0).map(r => `${r.join(',')},0`);
  }
  const j = await getJSON(`https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=${y}${pad(m)}01&stockNo=${id}`);
  if (!j || j.stat !== 'OK' || !Array.isArray(j.data)) return [];
  const out = [];
  for (const r of j.data) {
    const o = num(r[3]), h = num(r[4]), l = num(r[5]), c = num(r[6]), v = Math.round(num(r[1]) / 1000);
    if ([o, h, l, c].every(Number.isFinite) && c > 0) out.push(`${rocToIso(r[0])},${o},${h},${l},${c},${v || 0}`);
  }
  return out;
}

// 上櫃股票（櫃買中心）：先試新版網址，失敗再試舊版
async function monthOTC(id, y, m) {
  let j = await getJSON(`https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=${id}&date=${y}/${pad(m)}/01&response=json`, 2);
  let rows = j?.tables?.[0]?.data, src = 'new';
  if (!Array.isArray(rows)) {
    j = await getJSON(`https://www.tpex.org.tw/web/stock/aftertrading/daily_trading_info/st43_result.php?l=zh-tw&d=${y - 1911}/${pad(m)}&stkno=${id}`, 2);
    rows = j?.aaData; src = 'old';
  }
  if (!Array.isArray(rows)) { console.log(`  ${id} 櫃買 ${y}/${m}: 沒有資料`, j ? Object.keys(j).join(',') : 'null'); return []; }
  const out = [];
  for (const r of rows) {
    const ds = String(r[0]).replace(/[^\d/]/g, ''); if (!/^\d{2,3}\/\d{1,2}\/\d{1,2}$/.test(ds)) continue;
    const o = num(r[3]), h = num(r[4]), l = num(r[5]), c = num(r[6]), v = Math.round(num(r[1]));
    if ([o, h, l, c].every(Number.isFinite) && c > 0) out.push(`${rocToIso(ds)},${o},${h},${l},${c},${v || 0}`);
  }
  console.log(`  ${id} 櫃買(${src}) ${y}/${m}: ${out.length} 根`);
  return out;
}

const now = new Date(Date.now() + 8 * 3600e3); // 台北時間
const log = [];
// 美股：Yahoo Finance 日K（一年），一次請求
async function usBars(id) {
  const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(id)}?range=1y&interval=1d`);
  const r = j?.chart?.result?.[0]; if (!r?.timestamp) return null;
  const q = r.indicators.quote[0], off = (r.meta.gmtoffset || 0) * 1000, out = [];
  const reg = r.meta.currentTradingPeriod?.regular, live = reg && Date.now() / 1000 < reg.end;   // 美股盤中：最後一根還沒收盤，不採用
  r.timestamp.forEach((t, i) => {
    if (live && t >= reg.start) return;
    const [o, h, l, c] = [q.open[i], q.high[i], q.low[i], q.close[i]]; if (![o, h, l, c].every(x => x > 0)) return;
    const d = new Date(t * 1000 + off), iso = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const rd = x => +x.toFixed(x >= 1000 ? 2 : 3);
    out.push(`${iso},${rd(o)},${rd(h)},${rd(l)},${rd(c)},${Math.round((q.volume[i] || 0) / 1000)}`);
  });
  return { rows: out, name: r.meta.shortName || r.meta.longName || id };
}
for (const w of todo) {
  const id = String(w.id), rows = rowsOf(id);
  if (isUS(id)) {
    const x = await usBars(id); await sleep(800);
    if (x) { x.rows.forEach(r => rows.set(r.slice(0, 10), r)); }
    log.push(`${id}（美股）: 抓到 ${x ? x.rows.length : 0} 根`);
    D.stocks[id] = { name: (w.name && w.name !== id ? w.name : '') || D.stocks[id]?.name || x?.name || id, b: [...rows.values()].sort().slice(-KEEP), mkt: 'us' };
    continue;
  }
  const months = [];
  const n = rows.size < 60 ? MONTHS : 1;             // 資料少就回補，否則只更新本月
  for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); months.push([d.getUTCFullYear(), d.getUTCMonth() + 1]); }
  // 本月初的前幾天也順便補上個月月底
  if (n === 1 && now.getUTCDate() <= 5) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)); months.unshift([d.getUTCFullYear(), d.getUTCMonth() + 1]); }
  let got = 0, mkt = D.stocks[id]?.mkt || 'tse';
  if (mkt === 'tse') {
    for (const [y, m] of months) {
      const list = await month(id, y, m);
      list.forEach(r => rows.set(r.slice(0, 10), r)); got += list.length;
      await sleep(GAP);                               // 證交所會擋太密集的請求
    }
    if (!got && !rows.size && id !== 'TAIEX') mkt = 'otc';   // 上市查不到，改試上櫃
  }
  if (mkt === 'otc') {
    const ms = rows.size < 60 ? (() => { const a = []; for (let i = MONTHS - 1; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); a.push([d.getUTCFullYear(), d.getUTCMonth() + 1]); } return a; })() : months;
    for (const [y, m] of ms) {
      const list = await monthOTC(id, y, m);
      list.forEach(r => rows.set(r.slice(0, 10), r)); got += list.length;
      await sleep(GAP);
    }
  }
  log.push(`${id}${mkt === 'otc' ? '（上櫃）' : ''}: 抓到 ${got} 根`);
  const b = [...rows.values()].sort().slice(-KEEP);
  const nm = (w.name && w.name !== id ? w.name : '') || D.stocks[id]?.name || id;
  D.stocks[id] = { name: nm, b, ...(mkt === 'otc' && b.length ? { mkt } : {}) };
}

// 備援：整個市場當日收盤（一次請求），補上 STOCK_DAY 沒抓到的最新一天
const all = ONLY.size ? null : await getJSON('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
if (Array.isArray(all)) {
  for (const q of all) {
    const s = D.stocks[q.Code]; if (!s || !watch.some(w => String(w.id) === q.Code)) continue;
    const ds = String(q.Date), iso = `${+ds.slice(0, ds.length - 4) + 1911}-${ds.slice(-4, -2)}-${ds.slice(-2)}`;
    const o = num(q.OpeningPrice), h = num(q.HighestPrice), l = num(q.LowestPrice), c = num(q.ClosingPrice), v = Math.round(num(q.TradeVolume) / 1000);
    if (![o, h, l, c].every(Number.isFinite) || c <= 0) continue;
    if (!s.b.some(r => r.startsWith(iso))) { s.b.push(`${iso},${o},${h},${l},${c},${v || 0}`); s.b.sort(); }
    if (!s.name || s.name === q.Code) s.name = q.Name;
  }
}
// 台指期（近月）日盤與夜盤：期交所 OpenAPI
const fut = ONLY.size ? null : await getJSON('https://openapi.taifex.com.tw/v1/DailyMarketReportFut', 2);
if (Array.isArray(fut)) {
  const tx = fut.filter(x => x.Contract === 'TX' && /^\d{6}$/.test(String(x['ContractMonth(Week)']).trim()));
  const mon = tx.map(x => String(x['ContractMonth(Week)']).trim()).sort()[0];
  const pick = s => { const x = tx.find(y => String(y['ContractMonth(Week)']).trim() === mon && y.TradingSession === s); if (!x) return null;
    return { o: num(x.Open), h: num(x.High), l: num(x.Low), c: num(x.Last), chg: num(x.Change), pct: num(String(x['%']).replace('%', '')), date: x.Date }; };
  if (mon) { D.fut = { month: mon, day: pick('一般'), night: pick('盤後') }; console.log('台指期', mon, JSON.stringify(D.fut)); }
}
const needName = watch.filter(w => D.stocks[w.id]?.mkt === 'otc' && D.stocks[w.id].name === String(w.id));
if (needName.length) {
  const q = await getJSON('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', 2);
  if (Array.isArray(q)) for (const w of needName) { const r = q.find(x => x.SecuritiesCompanyCode === String(w.id)); if (r?.CompanyName) D.stocks[w.id].name = r.CompanyName; }
}
for (const w of watch) {
  const s = D.stocks[w.id]; if (!s) continue;
  s.name = String(s.name).replace(/[*＊]+$/, '').trim() || String(w.id);
  if (!w.name || w.name === String(w.id) || /[*＊]$/.test(w.name)) w.name = s.name;   // 清單也補上正確名稱
}

// 分析與通知
const toBars = s => s.b.map(r => { const [t, o, h, l, c, v] = r.split(','); return { t, o: +o, h: +h, l: +l, c: +c, v: +v }; });
const MB = D.stocks.TAIEX ? toBars(D.stocks.TAIEX) : null, MK = MB ? E.market(MB) : null;
const FILTER = process.env.MARKET_FILTER !== 'off';
const msgs = [], head = [];
if (MK) {
  D.market = MK;
  const was = ST.__market?.regime;
  if (was && was !== MK.regime) head.push(`大盤轉為「${MK.label}」：${MK.why}（加權 ${fmt(MK.c)}）`);
  ST.__market = { regime: MK.regime, date: MK.date };
}
for (const w of watch) {
  const id = String(w.id), s = D.stocks[id]; if (!s || !s.b.length) continue;
  const bars = toBars(s);
  const N = bars.length, c = bars[N - 1].c, pc = N > 1 ? bars[N - 2].c : null;
  s.prev = pc;
  const an = E.analyze(bars, OPT), prev = ST[id];
  const lastSeen = prev?.date, today = bars[N - 1].t;
  if (lastSeen !== today) {                            // 同一天重跑不重複通知
    const ev = E.events(prev, an, prev?.c ?? pc, c, w.alerts);
    // 預設只推播做多訊號（向上突破、站上頸線、突破壓力）＋你自己設的價位提醒；NOTIFY_MODE=all 會連跌破也推播
    // 偏空型態（上升楔形、M頭、下降通道…）的向上突破不算做多訊號
    const sendEv = process.env.NOTIFY_MODE === 'all' ? ev : ev.filter(e => e.kind === 'alert' || (e.st === 'up' && (e.kind !== 'pat' || (E.BIAS[e.nm] ?? 0) >= 0)));
    const r = id === 'TAIEX' || isUS(id) ? null : E.rs(bars, MB);
    const rsT = r == null ? '' : `；${r >= 0 ? '強於' : '弱於'}大盤 ${r >= 0 ? '+' : ''}${r.toFixed(1)}%`;
    // 大盤空頭時暫停做多訊號（價位提醒照常）；盤整時照推但加註
    const longEv = sendEv.filter(e => e.kind !== 'alert' && e.st === 'up'), other = sendEv.filter(e => !longEv.includes(e));
    const blocked = FILTER && MK?.regime === 'bear' && id !== 'TAIEX' && !isUS(id);   // 美股不受台股大盤過濾
    if (blocked && longEv.length) console.log(`${id} 有 ${longEv.length} 則做多訊號，但大盤空頭，暫不推播`);
    (blocked ? other : sendEv).forEach(e => msgs.push(`${e.st === 'up' ? '▲ 做多訊號' : '▼'} ${id} ${s.name}：${e.msg}${e.kind !== 'alert' ? rsT : ''}${MK?.regime === 'range' && e.kind !== 'alert' && e.st === 'up' ? '（大盤盤整，建議降低部位）' : ''}`));
    // 到價提醒觸發後移除，避免每天重複
    if (w.alerts?.length) w.alerts = w.alerts.filter(a => !ev.some(e => e.msg.includes(`觸及 ${fmt(a.p)}`)));
  }
  ST[id] = { ...E.snap(an), c, date: today };
}
for (const id of Object.keys(D.stocks)) if (id !== 'TAIEX' && !watch.some(w => String(w.id) === id)) delete D.stocks[id];
D.updated = D.stocks.TAIEX?.b.at(-1)?.slice(0, 10) || Object.values(D.stocks).filter(s => s.mkt !== 'us').map(s => s.b.at(-1)?.slice(0, 10)).filter(Boolean).sort().at(-1) || D.updated;

fs.writeFileSync('data.json', JSON.stringify(D));
fs.writeFileSync('state.json', JSON.stringify(ST));
W.stocks = (W.stocks || []).filter(w => !w.hidden);
fs.writeFileSync('watchlist.json', JSON.stringify(W, null, 1) + '\n');
console.log(log.join('\n'));

async function notify(title, text) {
  const topic = process.env.NTFY_TOPIC, tg = process.env.TG_TOKEN, chat = process.env.TG_CHAT;
  if (topic) {
    const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title, message: text, tags: ['chart_with_upwards_trend'], ...(process.env.APP_URL ? { click: process.env.APP_URL } : {}) }) });
    console.log('ntfy', r.status);
  }
  if (tg && chat) {
    const r = await fetch(`https://api.telegram.org/bot${tg}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: `${title}\n${text}` }) });
    console.log('telegram', r.status);
  }
}
const mkLine = MK ? `大盤${MK.label}（加權 ${fmt(MK.c)}，${MK.why}）` : '';
if (ONLY.size) console.log('只抓新增股票，不推播');
else if (msgs.length || head.length) await notify(`型態雷達 ${D.updated}：${msgs.length} 則訊號`, [...head, mkLine, ...msgs].filter(Boolean).join('\n'));
else if (process.env.NOTIFY_QUIET === '1') await notify(`型態雷達 ${D.updated}`, `${mkLine}\n今天沒有新的做多訊號。`);
console.log(msgs.length ? msgs.join('\n') : '沒有新訊號');
