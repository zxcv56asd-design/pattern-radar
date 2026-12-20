// 型態雷達：股票名稱清單（給 App 的「加入自選」搜尋用），每天更新一次
import fs from 'node:fs';
const get = async u => { for (let t = 0; t < 3; t++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } }); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 2000)); } return null; };
const out = new Map(), clean = s => String(s || '').replace(/[*＊]+$/, '').trim();
const tw = await get('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL');
for (const r of tw || []) if (r.Code && r.Name) out.set(r.Code, [r.Code, clean(r.Name), 1]);
const otc = await get('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes');
for (const r of otc || []) { const c = r.SecuritiesCompanyCode, n = r.CompanyName; if (c && n && !out.has(c)) out.set(c, [c, clean(n), 2]); }
// 常用美股與指數（中文名方便搜尋）
const US = [['^DJI', '道瓊工業'], ['^IXIC', '那斯達克'], ['^GSPC', '標普500'], ['^SOX', '費城半導體'], ['^VIX', 'VIX恐慌指數'], ['TSM', '台積電ADR'], ['NVDA', '輝達'], ['AAPL', '蘋果'], ['MSFT', '微軟'], ['GOOGL', 'Google'], ['AMZN', '亞馬遜'], ['META', 'Meta臉書'], ['TSLA', '特斯拉'], ['AVGO', '博通'], ['AMD', '超微'], ['INTC', '英特爾'], ['QCOM', '高通'], ['MU', '美光'], ['ARM', '安謀'], ['SMCI', '美超微'], ['ASML', '艾司摩爾'], ['NFLX', '網飛'], ['ORCL', '甲骨文'], ['PLTR', 'Palantir'], ['UMC', '聯電ADR'], ['ASX', '日月光ADR'], ['QQQ', '那斯達克100 ETF'], ['SPY', '標普500 ETF'], ['SOXX', '半導體 ETF']];
for (const [c, n] of US) out.set(c, [c, n, 3]);
if ((tw || []).length < 500) { console.log('names: TWSE 清單抓不到，保留舊檔'); process.exit(0); }
// 產業別（電子類標 1），給「穩定短線」策略判斷：回測只在電子股有效
const ELEC = new Set(['半導體業', '電腦及週邊設備業', '光電業', '通信網路業', '電子零組件業', '電子通路業', '資訊服務業', '其他電子業']);
const info = await get('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo');
const ind = new Map(); for (const r of info?.data || []) if (!ind.has(r.stock_id) || ELEC.has(r.industry_category)) ind.set(r.stock_id, r.industry_category);
// 電信業者（中華電、台灣大、遠傳、亞太電）官方分類在通信網路業，但走勢像傳產，回測歸在非電子
const TELCO = new Set(['2412', '3045', '4904', '3682']);
for (const x of out.values()) if (x[2] < 3) { const c = ind.get(x[0]); x.push(TELCO.has(x[0]) ? 0 : c ? (ELEC.has(c) ? 1 : 0) : null); }
// 只留股票、ETF、特別股；權證等衍生商品不列入
const keep = c => /^\d{4}$/.test(c) || /^00\d{2,4}[A-Z]?$/.test(c) || /^\d{4}[A-Z]$/.test(c) || /^[\^A-Z]/.test(c);
const arr = [...out.values()].filter(x => keep(x[0])).sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0]));
fs.writeFileSync('names.json', JSON.stringify({ updated: new Date().toISOString().slice(0, 10), list: arr }));
console.log(`names: ${arr.length} 檔`);
