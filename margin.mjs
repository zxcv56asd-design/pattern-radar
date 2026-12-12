// 大盤融資維持率（上市，估算）
// 算法：Σ(各股融資今日餘額 × 收盤價) ÷ 融資金額今日餘額
// 資料：證交所「融資融券彙總」MI_MARGN、「每日收盤行情」MI_INDEX
// 注意：這是常見的「估算口徑」，數字會比官方「全市場信用交易整戶擔保維持率」低，兩者不能直接比。
import fs from 'node:fs';

const TH = +(process.env.MARGIN_TH || 130);     // 進場門檻（%）
const MAX_NEW = +(process.env.MARGIN_MAX || 130); // 一次最多回補幾天
// 籌碼K線口徑（扣除 ETF）：用使用者提供的 11/19、11/20、11/23 數字校正，誤差約 ±2 個百分點
const CAL = +(process.env.MARGIN_CAL || 0.9305);
const ckOf = x => x.vE != null ? +(CAL * (x.value - x.vE) / x.amount * 100).toFixed(2) : null;
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => parseFloat(String(s ?? '').replace(/,/g, ''));
const fmt = x => x.toFixed(2);
const HDR = { 'User-Agent': 'Mozilla/5.0 (pattern-radar daily job)', Accept: 'application/json' };
async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: HDR }); if (r.ok) { const t = await r.text(); try { return JSON.parse(t); } catch { } } } catch { }
    await sleep(5000 * (i + 1));
  }
  return null;
}
// 新舊兩種回應格式都轉成 [{title, fields, data}]
const tablesOf = j => {
  if (!j) return [];
  if (Array.isArray(j.tables)) return j.tables;
  const out = [];
  for (let i = 1; i < 12; i++) if (j['fields' + i] && j['data' + i]) out.push({ title: j['subtitle' + i] || '', fields: j['fields' + i], data: j['data' + i] });
  if (j.fields && j.data) out.push({ title: j.title || '', fields: j.fields, data: j.data });
  return out;
};

async function oneDay(iso) {
  const ymd = iso.replace(/-/g, '');
  const m = await getJSON(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${ymd}&selectType=ALL&response=json`);
  if (!m || m.stat !== 'OK') { console.log(iso, '融資資料：', m?.stat || '抓不到'); return null; }
  const T = tablesOf(m);
  const sumT = T.find(t => t.data?.some(r => String(r[0]).includes('融資金額')));
  const stkT = T.find(t => t.fields?.includes('代號') && t.fields.includes('今日餘額'));
  if (!sumT || !stkT) { console.log(iso, '融資表格格式不同：', T.map(t => t.fields?.slice(0, 7).join('/')).join(' | ')); return null; }
  const amtRow = sumT.data.find(r => String(r[0]).includes('融資金額'));
  const amount = num(amtRow[sumT.fields.indexOf('今日餘額')]) * 1000;            // 元
  const ci = stkT.fields.indexOf('代號'), bi = stkT.fields.indexOf('今日餘額');  // 第一個「今日餘額」是融資
  await sleep(3000);
  const p = await getJSON(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`);
  const P = tablesOf(p).find(t => t.fields?.includes('證券代號') && t.fields.includes('收盤價'));
  if (!P) { console.log(iso, '收盤行情：', p?.stat || '抓不到'); return null; }
  const pc = P.fields.indexOf('證券代號'), pp = P.fields.indexOf('收盤價'), close = new Map();
  for (const r of P.data) { const c = num(r[pp]); if (c > 0) close.set(String(r[pc]).trim(), c); }
  let value = 0, vE = 0, miss = 0;
  for (const r of stkT.data) {
    const lots = num(r[bi]); if (!(lots > 0)) continue;
    const code = String(r[ci]).trim(), c = close.get(code);
    if (c) { value += lots * 1000 * c; if (/^00/.test(code)) vE += lots * 1000 * c; } else miss++;
  }
  if (!(amount > 0) || !(value > 0)) return null;
  return { d: iso, ratio: +(value / amount * 100).toFixed(2), value: +(value / 1e8).toFixed(2), vE: +(vE / 1e8).toFixed(2), amount: +(amount / 1e8).toFixed(2), miss };
}

const D = read('data.json', { stocks: {} });
const M = read('margin.json', { series: [] });
const ST = read('state.json', {});
const have = new Set(M.series.map(x => x.d));
const dates = (D.stocks.TAIEX?.b || []).map(r => r.slice(0, 10)).slice(-120);
const hasE = new Set(M.series.filter(x => x.vE != null).map(x => x.d));
const todo = dates.filter(d => !hasE.has(d)).slice(-MAX_NEW);   // 沒有 ETF 市值欄位的舊資料也重算
console.log(`融資維持率：要補 ${todo.length} 天`);
for (const d of todo) {
  const x = await oneDay(d);
  if (x) { M.series = M.series.filter(y => y.d !== x.d); M.series.push(x); console.log(d, `${x.ratio}%`, `融資市值 ${x.value} 億 / 融資金額 ${x.amount} 億`, x.miss ? `（${x.miss} 檔無收盤價）` : ''); }
  await sleep(3000);
}
M.series.sort((a, b) => a.d < b.d ? -1 : 1);
M.series = M.series.slice(-260);
M.series.forEach(x => { x.ck = ckOf(x); });
M.method = '籌碼K線口徑估算（上市、扣除 ETF，依實際數字校正，誤差約 ±2%）';
M.method2 = '含 ETF：Σ(融資餘額×收盤價)÷融資金額（與 TEJ 相同）';
const val = x => x.ck ?? x.ratio;
M.threshold = TH;

// 歷史對照：低於門檻那幾天之後，加權指數 5／10／20 日表現
const tx = new Map((D.stocks.TAIEX?.b || []).map(r => { const a = r.split(','); return [a[0], +a[4]]; })), td = [...tx.keys()];
M.below = M.series.filter(x => val(x) < TH).map(x => {
  const i = td.indexOf(x.d), f = n => i >= 0 && i + n < td.length ? +((tx.get(td[i + n]) / tx.get(x.d) - 1) * 100).toFixed(2) : null;
  return { d: x.d, ratio: val(x), r5: f(5), r10: f(10), r20: f(20) };
});
fs.writeFileSync('margin.json', JSON.stringify(M));

// 推播：跌破門檻的第一天通知一次；回到門檻上方後重置
const last = M.series.at(-1);
if (last) {
  const st = ST.__margin || {};
  let msg = null;
  const v = val(last);
  if (v < TH && !st.below) { msg = `大盤融資維持率約 ${fmt(v)}%，跌破 ${TH}%（${last.d}，${M.method}；含 ETF 為 ${fmt(last.ratio)}%）。你的進場條件成立，可留意強勢股的做多訊號。`; st.below = true; }
  else if (v >= TH + 5 && st.below) { st.below = false; }
  st.last = last.d; ST.__margin = st;
  fs.writeFileSync('state.json', JSON.stringify(ST));
  if (msg && !process.env.ONLY) {
    console.log(msg);
    const topic = process.env.NTFY_TOPIC, tg = process.env.TG_TOKEN, chat = process.env.TG_CHAT;
    if (topic) await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, title: '型態雷達：融資維持率進場訊號', message: msg, priority: 5, tags: ['rotating_light'], ...(process.env.APP_URL ? { click: process.env.APP_URL } : {}) }) });
    if (tg && chat) await fetch(`https://api.telegram.org/bot${tg}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: `融資維持率進場訊號\n${msg}` }) });
  }
  console.log(`最新：${last.d} 籌碼K線口徑約 ${val(last)}%，含 ETF ${last.ratio}%`);
}
