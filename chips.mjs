// 籌碼資料：個股三大法人買賣超、融資融券增減，大盤法人買賣金額
// 來源：證交所 T86、BFI82U、MI_MARGN；櫃買中心三大法人明細、融資融券餘額
// 全市場原始資料存在 chips_cache.json（只給排程用），App 讀的 chips.json 只放自選股
import fs from 'node:fs';

const DAYS = 60;
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = s => parseFloat(String(s ?? '').replace(/,/g, ''));
const lots = s => Math.round(num(s) / 1000) || 0;               // 股 → 張
const HDR = { 'User-Agent': 'Mozilla/5.0 (pattern-radar daily job)', Accept: 'application/json' };
async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const c = new AbortController(), to = setTimeout(() => c.abort(), 60000);
      const r = await fetch(url, { headers: HDR, signal: c.signal }); clearTimeout(to);
      if (r.ok) { const t = await r.text(); try { return JSON.parse(t); } catch { } }
    } catch { }
    await sleep(5000 * (i + 1));
  }
  return null;
}
const tablesOf = j => Array.isArray(j?.tables) ? j.tables : j?.fields && j?.data ? [{ fields: j.fields, data: j.data }] : [];
const code = s => String(s).trim();

async function oneDay(iso) {
  const ymd = iso.replace(/-/g, ''), slash = iso.replace(/-/g, '/'), day = { T: {}, M: {}, mk: null };
  // 上市三大法人（張）：外資(不含外資自營商)、投信、自營商
  const t86 = tablesOf(await getJSON(`https://www.twse.com.tw/rwd/zh/fund/T86?date=${ymd}&selectType=ALLBUT0999&response=json`))[0];
  if (t86) { const f = t86.fields, iF = f.indexOf('外陸資買賣超股數(不含外資自營商)'), iT = f.indexOf('投信買賣超股數'), iD = f.indexOf('自營商買賣超股數');
    for (const r of t86.data) day.T[code(r[0])] = [lots(r[iF]), lots(r[iT]), lots(r[iD])]; }
  await sleep(2500);
  // 大盤法人買賣金額（億元）
  const bfi = tablesOf(await getJSON(`https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=${ymd}&response=json`))[0];
  if (bfi) { const v = k => bfi.data.filter(r => String(r[0]).startsWith(k)).reduce((a, r) => a + num(r[3]), 0) / 1e8;
    day.mk = [+v('外資及陸資').toFixed(2), +v('投信').toFixed(2), +v('自營商').toFixed(2)]; }
  await sleep(2500);
  // 上市融資融券：[融資餘額, 融資增減, 融券餘額, 融券增減]（張）
  const mt = tablesOf(await getJSON(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${ymd}&selectType=ALL&response=json`)).find(t => t.fields?.includes('代號'));
  if (mt) for (const r of mt.data) { const mb = num(r[6]), sb = num(r[12]); day.M[code(r[0])] = [mb, mb - num(r[5]), sb, sb - num(r[11])]; }
  await sleep(2500);
  // 上櫃三大法人
  const ot = tablesOf(await getJSON(`https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=${slash}&response=json`))[0];
  if (ot) for (const r of ot.data) day.T[code(r[0])] = [lots(r[4]), lots(r[13]), lots(r[22])];
  await sleep(2000);
  // 上櫃融資融券
  const om = tablesOf(await getJSON(`https://www.tpex.org.tw/www/zh-tw/margin/balance?date=${slash}&response=json`))[0];
  if (om) { const f = om.fields, a = f.indexOf('資餘額'), ap = f.indexOf('前資餘額(張)'), b = f.indexOf('券餘額'), bp = f.indexOf('前券餘額(張)');
    for (const r of om.data) { const mb = num(r[a]), sb = num(r[b]); day.M[code(r[0])] = [mb, mb - num(r[ap]), sb, sb - num(r[bp])]; } }
  await sleep(2000);
  day.tse = !!t86 && t86.data.length > 100; day.otc = !!ot && ot.data.length > 100; day.mt = !!mt; day.om = !!om;
  const ok = day.tse || day.otc;
  console.log(iso, `法人 ${Object.keys(day.T).length} 檔、融資融券 ${Object.keys(day.M).length} 檔`, day.mk ? `大盤法人 ${day.mk.join(' / ')} 億` : '');
  return ok ? day : null;
}

const D = read('data.json', { stocks: {} });
const W = read('watchlist.json', { stocks: [] });
const CC = read('chips_cache.json', { days: {} });
const dates = (D.stocks.TAIEX?.b || []).map(r => r.slice(0, 10)).slice(-DAYS);
// 證交所法人資料常在下午才公布：當天只抓到一半的，下次會補抓
const done = x => x && x.tse && x.otc && x.mt && x.om;
const todo = dates.filter(d => !done(CC.days[d]));
console.log(`籌碼：要抓 ${todo.length} 天`);
for (const d of todo) { const x = await oneDay(d); if (x) { const o = CC.days[d]; if (o && !x.tse && o.tse) { Object.assign(o.T, x.T); continue; } CC.days[d] = x; } }
for (const d of Object.keys(CC.days)) if (!dates.includes(d)) delete CC.days[d];
fs.writeFileSync('chips_cache.json', JSON.stringify(CC));

// 給 App 的精簡版：自選股每檔 20 日序列
const ids = [...new Set((W.stocks || []).map(w => String(w.id)).filter(id => id !== 'TAIEX' && /^\d/.test(id)))];   // 只有台股有籌碼
const have = dates.filter(d => CC.days[d]);
const out = { dates: have, mk: have.map(d => CC.days[d].mk), stocks: {} };
for (const id of ids) {
  const s = { f: [], t: [], d: [], mb: [], m: [], sb: [], s: [] };
  for (const d of have) {
    const T = CC.days[d].T[id] || [0, 0, 0], M = CC.days[d].M[id] || [null, 0, null, 0];
    s.f.push(T[0]); s.t.push(T[1]); s.d.push(T[2]); s.mb.push(M[0]); s.m.push(M[1]); s.sb.push(M[2]); s.s.push(M[3]);
  }
  out.stocks[id] = s;
}
fs.writeFileSync('chips.json', JSON.stringify(out));
console.log(`chips.json：${ids.length} 檔、${have.length} 天`);
