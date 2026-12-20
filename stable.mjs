// 型態雷達：「穩定短線」策略每日檢查與推播（買進訊號、停利、停損、到期）
// 規則與 App 共用 engine.js 的 Engine.stable()
import fs from 'node:fs';
import './engine.js';
const Engine = globalThis.Engine;
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const row = r => { const [t, o, h, l, c, v] = r.split(','); return { t: t.slice(0, 10), o: +o, h: +h, l: +l, c: +c, v: +v }; };
const D = read('data.json', { stocks: {} }), WL = read('watchlist.json', { stocks: [] }), CH = read('chips.json', null), NM = read('names.json', { list: [] });
const ST = read('stable_state.json', { sent: {} });
const ELEC = new Map(NM.list.map(x => [x[0], x[3]]));
const bars = id => { const recent = (D.stocks[id]?.b || []).map(row), f0 = recent[0]?.t || '9999'; const old = (read(`hist/${id.replace(/\^/g, '_')}.json`, { rows: [] }).rows || []).map(row).filter(q => q.t < f0); return [...old, ...recent]; };
const MA = (c, n) => { let s = 0; return c.map((v, i) => { s += v; if (i >= n) s -= c[i - n]; return i < n - 1 ? null : s / n; }); };
const TW = bars('TAIEX'), twm = MA(TW.map(q => q.c), 60), TB = new Map(TW.map((q, i) => [q.t, twm[i] ? q.c > twm[i] : null]));
const fmt = p => p >= 1000 ? p.toFixed(0) : p >= 100 ? p.toFixed(1) : p.toFixed(2);
const msgs = [];
for (const w of WL.stocks) {
  const id = String(w.id); if (!/^\d{4,6}[A-Z]?$/.test(id)) continue;
  const b = bars(id); if (b.length < 80) continue;
  const inst = new Map((read(`hist/inst_${id}.json`, { I: [] }).I || []).map(x => [x[0], [x[1], x[2]]]));
  const cs = CH?.stocks?.[id]; if (cs) CH.dates.forEach((d, i) => inst.set(d, [cs.f[i] ?? 0, cs.t[i] ?? 0]));
  const T = Engine.stable(b, { mkt: b.map(q => TB.get(q.t) ?? null), inst: b.map(q => inst.get(q.t) || null) });
  const N = b.length, last = b[N - 1].t, nm = w.name || D.stocks[id]?.name || id, warn = ELEC.get(id) === 0 ? '（非電子股，回測效果差）' : '';
  for (const t of T) {
    if (t.i0 === N - 1) { const k = `${id}:${last}:buy`; if (!ST.sent[k]) { ST.sent[k] = 1; msgs.push(`🟥 ${nm} ${id} 穩定短線買進 ${fmt(b[t.i0].c)}${warn}\n停利 ${fmt(t.tg)}（+4%）・停損 ${fmt(t.st)}（−15%）・最多抱 40 個交易日`); } }
    if (t.i1 === N - 1) { const k = `${id}:${last}:${t.why}`; if (!ST.sent[k]) { ST.sent[k] = 1; msgs.push(`${t.why === 'tp' ? '✅' : t.why === 'sl' ? '⛔' : '⏱'} ${nm} ${id} 穩定短線${t.why === 'tp' ? '停利' : t.why === 'sl' ? '停損' : '到期'}出場 ${t.r >= 0 ? '+' : ''}${t.r.toFixed(1)}%（${b[t.i0].t.slice(5)} 買進）`); } }
  }
}
// 只保留 60 天內的紀錄
const cut = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
for (const k of Object.keys(ST.sent)) if (k.split(':')[1] < cut) delete ST.sent[k];
fs.writeFileSync('stable_state.json', JSON.stringify(ST, null, 1) + '\n');
console.log(msgs.join('\n') || 'stable: 今天沒有訊號');
if (msgs.length && process.env.NTFY_TOPIC) {
  const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: process.env.NTFY_TOPIC, title: '穩定短線訊號', message: msgs.join('\n\n'), tags: ['dart'], ...(process.env.APP_URL ? { click: process.env.APP_URL } : {}) }) });
  console.log('ntfy', r.status);
}
if (msgs.length && process.env.TG_TOKEN && process.env.TG_CHAT) {
  await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: process.env.TG_CHAT, text: '穩定短線訊號\n\n' + msgs.join('\n\n') }) });
}
