// 型態雷達：即時報價伺服器（在你家裡一直開著的 Windows 主機上執行）
// 盤中每幾秒抓一次：證交所/櫃買中心即時報價（含五檔、成交明細、當日走勢）、
// 期交所台指期（日盤與夜盤）、Yahoo 美股
// App 讀取：/quotes（全部報價＋走勢小圖）、/intraday?id=3711（單檔當日走勢、五檔、明細）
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
const today = () => { const t = tw(); return `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`; };
const weekday = () => { const d = tw().getDay(); return d >= 1 && d <= 5; };

const Q = {};                 // id → 最新報價
const SER = {};               // id → { day, pts: [[分鐘, 價, 累積量]] }  當日分鐘走勢
const TICK = {};              // id → 最近 80 筆成交 [時間, 價, 量, 買價, 賣價]
const BOOK = {};              // id → { b: [[價, 量]...5], a: [[價, 量]...5] }
let FUT = null, LIST = { tw: [], us: [] }, MKT = {}, errors = {};

function addPoint(id, minute, p, v, day) {
  let s = SER[id]; if (!s || s.day !== day) s = SER[id] = { day, pts: [] };
  const last = s.pts[s.pts.length - 1];
  if (last && last[0] === minute) { last[1] = p; if (v != null) last[2] = v; } else s.pts.push([minute, p, v ?? null]);
}

// ---- 自選股清單：從你的 GitHub 專案讀 ----
async function loadList() {
  try {
    const [w, d] = await Promise.all([
      fetch(`https://raw.githubusercontent.com/${REPO}/main/watchlist.json?t=${Date.now()}`).then(r => r.json()),
      fetch(`https://raw.githubusercontent.com/${REPO}/main/data.json?t=${Date.now()}`).then(r => r.json()).catch(() => null)]);
    const ids = (w.stocks || []).map(s => String(s.id));
    const isUS = id => /^\^?[A-Z][A-Z0-9.\-]{0,9}$/.test(id) && !['TAIEX', 'TPEX'].includes(id);
    LIST = { tw: ids.filter(id => !isUS(id)), us: ids.filter(isUS) };
    for (const x of ['TPEX', 'TAIEX']) if (!LIST.tw.includes(x)) LIST.tw.unshift(x);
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
const keyOf = id => id === 'TAIEX' ? 'tse_t00.tw' : id === 'TPEX' ? 'otc_o00.tw' : `${MKT[id] || 'tse'}_${id}.tw`;
const idOf = c => c === 't00' ? 'TAIEX' : c === 'o00' ? 'TPEX' : c;
const levels = (ps, vs) => { const P = String(ps || '').split('_').filter(Boolean).map(num), V = String(vs || '').split('_').filter(Boolean).map(num); return P.slice(0, 5).map((p, i) => [p, V[i] ?? null]); };
async function pollTW() {
  if (!LIST.tw.length) return;
  const keys = LIST.tw.map(keyOf);
  for (let i = 0; i < keys.length; i += 40) {
    const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(keys.slice(i, i + 40).join('|'))}&json=1&delay=0&_=${Date.now()}`;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://mis.twse.com.tw/stock/index.jsp', Cookie: cookie } });
      const j = await r.json();
      for (const m of j.msgArray || []) {
        const id = idOf(m.c), y = num(m.y), old = Q[id];
        // z 是最新成交價；沒有新成交時是 "-"，改用最佳買價或沿用上一筆
        let p = num(m.z); if (p == null) p = num(String(m.b || '').split('_')[0]) ?? old?.p ?? y;
        if (p == null || y == null) continue;
        const v = num(m.v), t = String(m.t || ''), [hh, mm] = t.split(':').map(Number), minute = hh * 60 + mm - 540;
        Q[id] = { p, y, chg: +(p - y).toFixed(2), pct: +((p / y - 1) * 100).toFixed(2), o: num(m.o), h: num(m.h), l: num(m.l), v, time: `${m.d} ${t}`, name: m.n, src: 'twse', up: num(m.u), dn: num(m.w) };
        if (Number.isFinite(minute) && minute >= 0 && minute <= 275) addPoint(id, minute, p, v, m.d);
        if (m.a || m.b) BOOK[id] = { b: levels(m.b, m.g), a: levels(m.a, m.f) };
        // 成交明細：累積量增加就記一筆
        if (v != null && old?.v != null && v > old.v && num(m.z) != null) {
          const L = TICK[id] ||= []; L.unshift([t, p, Math.round(v - old.v), num(String(m.b || '').split('_')[0]), num(String(m.a || '').split('_')[0])]); if (L.length > 80) L.length = 80;
        }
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
    const c = L.filter(x => num(x.CLastPrice) && !String(x.DispCName || '').includes('/')).sort((a, b) => (num(b.CTotalVolume) || 0) - (num(a.CTotalVolume) || 0))[0];
    if (c) {
      const p = num(c.CLastPrice), ref = num(c.CRefPrice), id = night ? 'TXN' : 'TXF';
      FUT = { session: night ? 'night' : 'day', name: c.DispCName, p, ref, chg: num(c.CDiff) ?? +(p - ref).toFixed(0), pct: num(c.CDiffRate) ?? +((p / ref - 1) * 100).toFixed(2), o: num(c.COpenPrice), h: num(c.CHighPrice), l: num(c.CLowPrice), v: num(c.CTotalVolume), time: c.CTime };
      Q[id] = { ...FUT, y: ref, src: 'taifex' };
      // 分鐘序列：日盤從 08:45 起算，夜盤從 15:00 起算
      const now = hm(), minute = night ? (now >= 900 ? now - 900 : now + 540) : now - 525, day = night && now < 900 ? 'n' + today() : (night ? 'n' : 'd') + today();
      if (minute >= 0) addPoint(id, minute, p, FUT.v, day);
      delete errors.fut;
    } else if (!errors.fut) { errors.fut = '期交所回應格式不同'; log('期交所回應：', JSON.stringify(j).slice(0, 300)); }
  } catch (e) { errors.fut = e.message; }
}

// ---- 美股：Yahoo Finance ----
async function pollUS() {
  for (const id of LIST.us) {
    try {
      const j = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(id)}?range=1d&interval=5m`, { headers: { 'User-Agent': UA } }).then(r => r.json());
      const R = j?.chart?.result?.[0], m = R?.meta; if (!m) continue;
      const p = m.regularMarketPrice, y = m.chartPreviousClose ?? m.previousClose;
      Q[id] = { p, y, chg: +(p - y).toFixed(2), pct: +((p / y - 1) * 100).toFixed(2), h: m.regularMarketDayHigh, l: m.regularMarketDayLow, v: m.regularMarketVolume, time: new Date(m.regularMarketTime * 1000).toISOString(), src: 'yahoo' };
      const c = R.indicators?.quote?.[0]?.close || [], t0 = R.timestamp?.[0];
      if (t0) SER[id] = { day: 'us', pts: R.timestamp.map((t, i) => [Math.round((t - t0) / 60), c[i], null]).filter(x => x[1] != null) };
      delete errors.us;
    } catch (e) { errors.us = e.message; }
    await sleep(400);
  }
}

// ---- 排程：只在交易時段抓 ----
const twOpen = () => weekday() && hm() >= 8 * 60 + 55 && hm() <= 13 * 60 + 40;
const futOpen = () => { const t = hm(), d = tw().getDay(); return (d >= 1 && d <= 5 && t >= 8 * 60 + 40 && t <= 13 * 60 + 50) || (d >= 1 && d <= 5 && t >= 14 * 60 + 55) || (d >= 2 && d <= 6 && t < 5 * 60 + 5); };
const usOpen = () => { const t = hm(), d = tw().getDay(); return (d >= 1 && d <= 5 && t >= 21 * 60 + 25) || (d >= 2 && d <= 6 && t < 5 * 60 + 5); };
async function loop(fn, every, open) { for (;;) { const t0 = Date.now(); if (open()) await fn(); await sleep(Math.max(500, every - (Date.now() - t0))); } }

// 程式中途才啟動時，用 Yahoo 的一分鐘線補上當天已經過去的走勢
async function seedTW() {
  for (const id of LIST.tw) {
    if (SER[id]?.pts?.length > 5) continue;
    const sym = id === 'TAIEX' ? '^TWII' : id === 'TPEX' ? '^TWOII' : id + (MKT[id] === 'otc' ? '.TWO' : '.TW');
    try {
      const j = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1m`, { headers: { 'User-Agent': UA } }).then(r => r.json());
      const R = j?.chart?.result?.[0]; if (!R?.timestamp) continue;
      const c = R.indicators.quote[0].close, v = R.indicators.quote[0].volume, off = 8 * 3600;
      const d0 = new Date((R.timestamp[0] + off) * 1000), day = `${d0.getUTCFullYear()}${String(d0.getUTCMonth() + 1).padStart(2, '0')}${String(d0.getUTCDate()).padStart(2, '0')}`;
      if (day !== today()) continue;
      let cum = 0; const pts = [];
      R.timestamp.forEach((t, i) => { if (c[i] == null) return; const d = new Date((t + off) * 1000), m = d.getUTCHours() * 60 + d.getUTCMinutes() - 540; cum += (v[i] || 0) / 1000; if (m >= 0 && m <= 275) pts.push([m, +c[i].toFixed(2), id === 'TAIEX' || id === 'TPEX' ? null : Math.round(cum)]); });
      if (pts.length) SER[id] = { day, pts };
    } catch { }
    await sleep(300);
  }
}
await misCookie(); await loadList(); await seedTW();
await Promise.all([pollTW(), pollFut(), pollUS()]);   // 啟動時先抓一次，收盤後也有最後價格
setInterval(async () => { await loadList(); await seedTW(); }, LIST_EVERY);
loop(pollTW, TW_EVERY, twOpen); loop(pollFut, FUT_EVERY, futOpen); loop(pollUS, US_EVERY, usOpen);

// 列表用的走勢小圖：每 5 分鐘取一點
const spark = id => { const s = SER[id]; if (!s) return null; const out = []; let k = -1; for (const [m, p] of s.pts) { const b = Math.floor(m / 5); if (b !== k) { out.push([m, p]); k = b; } else out[out.length - 1] = [m, p]; } return out; };

http.createServer((req, res) => {
  const h = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/quotes') {
    const q = {}; for (const [id, x] of Object.entries(Q)) q[id] = { ...x, s: spark(id) };
    res.writeHead(200, h); res.end(JSON.stringify({ t: Date.now(), open: { tw: twOpen(), fut: futOpen(), us: usOpen() }, q, fut: FUT, errors })); return;
  }
  if (u.pathname === '/intraday') {
    const id = u.searchParams.get('id') || 'TAIEX';
    res.writeHead(200, h); res.end(JSON.stringify({ id, q: Q[id] || null, pts: SER[id]?.pts || [], ticks: TICK[id] || [], book: BOOK[id] || null })); return;
  }
  res.writeHead(200, h); res.end(JSON.stringify({ ok: true, name: '型態雷達即時報價', 台股: LIST.tw.length, 美股: LIST.us.length, errors }));
}).listen(PORT, () => log(`即時報價伺服器已啟動：http://localhost:${PORT}/quotes`));
setInterval(() => log(`台股 ${Object.keys(Q).filter(k => Q[k].src === 'twse').length} 檔、美股 ${Object.keys(Q).filter(k => Q[k].src === 'yahoo').length} 檔`, FUT ? `台指期 ${FUT.p}（${FUT.session === 'night' ? '夜盤' : '日盤'}）` : '', Object.keys(errors).length ? '錯誤：' + JSON.stringify(errors) : ''), 60000);
