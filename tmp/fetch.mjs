import fs from 'node:fs';
const ids=(process.env.IDS||'2344.TW').split(',');
for(const s of ids){const r=await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=6y&interval=1d`,{headers:{'User-Agent':'Mozilla/5.0'}});const j=await r.json();fs.writeFileSync(`tmp/${s.replace('^','_')}.json`,JSON.stringify(j));console.log(s,r.status)}
