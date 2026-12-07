// 回測：逐日重跑型態辨識，找出「型態內 → 向上突破」的那一天，看之後 5 日、10 日漲跌
// 用法：node backtest.mjs   （讀 data.json，結果寫到 backtest.json）
import fs from 'node:fs';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('./engine.js');
const E = globalThis.Engine, OPT = { k: 3, look: 40 };
const D = JSON.parse(fs.readFileSync('data.json', 'utf8'));
const rows = [];
for (const [id, s] of Object.entries(D.stocks)) {
  const b = s.b.map(r => { const [t, o, h, l, c, v] = r.split(','); return { t, o: +o, h: +h, l: +l, c: +c, v: +v }; });
  let prev = null;
  for (let t = 40; t < b.length; t++) {
    const an = E.analyze(b.slice(0, t + 1), OPT);
    if (prev) for (const p of an.pats) {
      const o = prev.pats.find(x => x.nm === p.nm);
      if (o && o.st === 'in' && p.st === 'up') {
        const r5 = t + 5 < b.length ? b[t + 5].c / b[t].c - 1 : null, r10 = t + 10 < b.length ? b[t + 10].c / b[t].c - 1 : null;
        rows.push({ id, date: b[t].t, nm: p.nm, ok: p.ok && !an.conflict, vr: p.vr, r5, r10 });
      }
    }
    prev = an;
  }
}
const sum = (list, k) => { const x = list.filter(r => r[k] != null); return { n: x.length, win: x.filter(r => r[k] > 0).length, avg: x.length ? x.reduce((a, r) => a + r[k], 0) / x.length : null }; };
const by = {};
for (const r of rows) (by[r.nm] ||= []).push(r);
const out = { rows, total: { 有效: { d5: sum(rows.filter(r => r.ok), 'r5'), d10: sum(rows.filter(r => r.ok), 'r10') }, 量不足: { d5: sum(rows.filter(r => !r.ok), 'r5'), d10: sum(rows.filter(r => !r.ok), 'r10') } },
  byPattern: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { d5: sum(v, 'r5'), d10: sum(v, 'r10') }])) };
fs.writeFileSync('backtest.json', JSON.stringify(out, null, 1));
const pct = x => x == null ? '—' : (x * 100).toFixed(1) + '%';
const line = (k, s) => `${k}：5日 ${s.d5.win}/${s.d5.n} 上漲、平均 ${pct(s.d5.avg)}；10日 ${s.d10.win}/${s.d10.n} 上漲、平均 ${pct(s.d10.avg)}`;
console.log(line('量能確認的突破', out.total.有效));
console.log(line('量能不足的突破', out.total.量不足));
for (const [k, v] of Object.entries(out.byPattern)) console.log(line(k, v));
console.log('\n明細：'); rows.forEach(r => console.log(r.date, r.id, r.nm, r.ok ? '有效' : '量不足', 'vr', r.vr?.toFixed(2), '5日', pct(r.r5), '10日', pct(r.r10)));
