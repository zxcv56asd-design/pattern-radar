// 型態雷達：即時報價伺服器（在你家裡一直開著的 Windows 主機上執行）
// 盤中每幾秒抓一次：證交所/櫃買中心即時報價、期交所台指期（日盤與夜盤）、Yahoo 美股
// App 透過 https://你的主機網址/quotes 讀取
// 需要 Node.js 18 以上。啟動：node live.mjs
import http from 'node:http';

const PORT = +(process.env.PORT || 8787);
const REPO = process.env.REPO || 'zxcv56asd-design/pattern-radar';
const TW_EVERY = 5000, US_EVERY = 20000, FUT_EVERY = 5000, LIST_EVERY = 5 * 60000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => { const x = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : null; };
const log = (...a) => console.log(new Date().toLocaleTimeString('zh-TW', { hour12: false }), ...a);
const tw = () => new Date(Date.now() + (new Date().getTimezoneOffset() + 480) * 60000);   // 台北時間
const hm = () => { const t = tw(); return t.getHours() * 60 + t.getMinutes(); };
const weekday = () => { const d = tw().getDay(); return d >= 1 && d <= 5; };

const Q = {};                 // id → { p, chg, pct, o, h, l, v, y, time, src }
let FUT = null, LIST = { tw: [], us: [] }, MKT = {}, errors = {};

// ---- 自選股清單：從你的 GitHub 專案讀 ----
async function loadList() {
  try {
    const [w, d] = await Promise.all([
      fetch(`https://raw.githubusercontent.com/${REPO}/main/watchlist.json?t=${Date.now()}`).then(r => r.json()),
      fetch(`https://raw.githubusercontent.com/${REPO}/main/data.json?t=${Date.now()}`).then(r => r.json()).catch(() => null)]);
    const ids = (w.stocks || []).map(s => String(s.id));
    const isUS = id => /^\^?[A-Z][A-Z0-9.\-]{0,9}$/.test(id) && id !== 'TAIEX';
    LIST = { tw: ids.filter(id => !isUS(id)), us: ids.filter(isUS) };
    if (!LIST.tw.includes('TAIEX')) LIST.tw.unshift('TAIEX');
    for (const id of LIST.tw) MKT[id] = d?.stocks?.[id]?.mkt === 'otc' ? 'otc' : 'tse';
    log(`清單：台股 ${LIST.tw.length} 檔、美股 ${LIST.us.length} 檔`);
  } catch (e) { log('讀取清單失敗：', e.message); }
}

// ---- 證交所 / 櫃買即時報價（基本市況報導網站） ----
let cookie = '';
async function misCookie() {
  try { const r = await fetch('https://mis.twse.com.tw/stock/index.jsp', { headers: { 'User-Agent': UA } });
    cookie = (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; '); } catch { }
}
async function pollTW() {
  if (!LIST.tw.length) return;
  const keys = LIST.tw.map(id => id === 'TAIEX' ? 'tse_t00.tw' : `${MKT[id] || 'tse'}_${id}.tw`);
  for (let i = 0; i < keys.length; i += 40) {
    const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(keys.slice(i, i + 40).join('|'))}&json=1&delay=0&_=${Date.now()}`;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://mis.twse.com.tw/stock/index.jsp', Cookie: cookie } });
      const j = await r.json();
      for (const m of j.msgArray || []) {
        const id = m.c === 't00' ? 'TAIEX' : m.c, y = num(m.y), old = Q[id];
        // z 是最新成交價；沒有新成交時是 "-"，改用最佳買價或沿用上一筆
        let p = num(m.z); if (p == null) p = num(String(m.b || '').split('_')[0]) ?? old?.p ?? y;
        if (p == null || y == null) continue;
        Q[id] = { p, y, chg: +(p - y).toFixed(2), pct: +((p / y - 1) * 100).toFixed(2), o: num(m.o), h: num(m.h), l: num(m.l), v: num(m.v), time: `${m.d} ${m.t}`, name: m.n, src: 'twse' };
      }
      delete errors.tw;
    } catch (e) { errors.tw = e.message; await misCookie(); }
    await sleep(300);
  }
}

// ---- 期交所台指期（近月）：日盤 08:45–13:45、夜盤 15:00–05:00 ----
async function pollFut() {
  const t = hm(), night = t >= 15 * 60 || t < 5 * 60 + 5;
  const body = { MarketType: night ? '1' : '0', SymbolType: 'F', KindID: '1', CID: 'TXF', ExpireMonth: '', RowSize: '全部', PageNo: '', SortColumn: '', AscDesc: 'A' };
  try {
    const r = await fetch('https://mis.taifex.com.tw/futures/api/getQuoteList', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Referer: 'https://mis.taifex.com.tw/futures/' }, body: JSON.stringify(body) });
    const j = await r.json(), L = j?.RtData?.QuoteList || [];
    // 近月合約：成交量最大、名稱不含「/」（排除價差）
    const c = L.filter(x => num(x.CLastPrice) && !String(x.DispCName || '').includes('/')).sort((a, b) => (num(b.CTotalVolume) || 0) - (num(a.CTotalVolume) || 0))[0];
    if (c) {
      const p = num(c.CLastPrice), ref = num(c.CRefPrice);
      FUT = { session: night ? 'night' : 'day', name: c.DispCName, p, ref, chg: num(c.CDiff) ?? +(p - ref).toFixed(0), pct: num(c.CDiffRate) ?? +((p / ref - 1) * 100).toFixed(2), o: num(c.COpenPrice), h: num(c.CHighPrice), l: num(c.CLowPrice), v: num(c.CTotalVolume), time: c.CTime };
      delete errors.fut;
    } else if (!errors.fut) { errors.fut = '期交所回應格式不同'; log('期交所回應：', JSON.stringify(j).slice(0, 300)); }
  } catch (e) { errors.fut = e.message; }
}

// ---- 美股：Yahoo Finance ----
async function pollUS() {
  for (const id of LIST.us) {
    try {
      const j = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(id)}?range=1d&interval=1m`, { headers: { 'User-Agent': UA } }).then(r => r.json());
      const m = j?.chart?.result?.[0]?.meta; if (!m) continue;
      const p = m.regularMarketPrice, y = m.chartPreviousClose ?? m.previousClose;
      Q[id] = { p, y, chg: +(p - y).toFixed(2), pct: +((p / y - 1) * 100).toFixed(2), h: m.regularMarketDayHigh, l: m.regularMarketDayLow, v: m.regularMarketVolume, time: new Date(m.regularMarketTime * 1000).toISOString(), src: 'yahoo' };
      delete errors.us;
    } catch (e) { errors.us = e.message; }
    await sleep(400);
  }
}

// ---- 排程：只在交易時段抓 ----
const twOpen = () => weekday() && hm() >= 8 * 60 + 55 && hm() <= 13 * 60 + 40;
const futOpen = () => { const t = hm(), d = tw().getDay(); return (d >= 1 && d <= 5 && t >= 8 * 60 + 40 && t <= 13 * 60 + 50) || (d >= 1 && d <= 5 && t >= 14 * 60 + 55) || (d >= 2 && d <= 6 && t < 5 * 60 + 5); };
const usOpen = () => { const t = hm(), d = tw().getDay(); return (d >= 1 && d <= 5 && t >= 21 * 60 + 25) || (d >= 2 && d <= 6 && t < 5 * 60 + 5); };   // 夏令/冬令都涵蓋
async function loop(fn, every, open) { for (;;) { const t0 = Date.now(); if (open()) await fn(); await sleep(Math.max(500, every - (Date.now() - t0))); } }

await misCookie(); await loadList();
// 啟動時不論時段先抓一次，讓收盤後也有最後價格
await Promise.all([pollTW(), pollFut(), pollUS()]);
setInterval(loadList, LIST_EVERY);
loop(pollTW, TW_EVERY, twOpen); loop(pollFut, FUT_EVERY, futOpen); loop(pollUS, US_EVERY, usOpen);

http.createServer((req, res) => {
  const h = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
  if (req.url.startsWith('/quotes')) { res.writeHead(200, h); res.end(JSON.stringify({ t: Date.now(), open: { tw: twOpen(), fut: futOpen(), us: usOpen() }, q: Q, fut: FUT, errors })); return; }
  res.writeHead(200, h); res.end(JSON.stringify({ ok: true, name: '型態雷達即時報價', 台股: LIST.tw.length, 美股: LIST.us.length, errors }));
}).listen(PORT, () => log(`即時報價伺服器已啟動：http://localhost:${PORT}/quotes`));
setInterval(() => log(`台股 ${Object.keys(Q).filter(k => Q[k].src === 'twse').length} 檔、美股 ${Object.keys(Q).filter(k => Q[k].src === 'yahoo').length} 檔`, FUT ? `台指期 ${FUT.p}（${FUT.session === 'night' ? '夜盤' : '日盤'}）` : '', Object.keys(errors).length ? '錯誤：' + JSON.stringify(errors) : ''), 60000);
