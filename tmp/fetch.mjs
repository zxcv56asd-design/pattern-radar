import fs from 'node:fs';fs.mkdirSync('tmp/h',{recursive:true});
const ids=process.env.IDS.split(',');const pad=n=>String(n).padStart(2,'0');
for(const id of ids){try{const r=await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${id}.TW?range=6y&interval=1d`,{headers:{'User-Agent':'Mozilla/5.0'}});const x=(await r.json())?.chart?.result?.[0];if(!x?.timestamp){console.log(id,'fail');continue}
 const q=x.indicators.quote[0],off=x.meta.gmtoffset*1000,rows=[];x.timestamp.forEach((t,i)=>{const[o,h,l,c]=[q.open[i],q.high[i],q.low[i],q.close[i]];if(![o,h,l,c].every(v=>v>0))return;const d=new Date(t*1000+off);rows.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())},${+o.toFixed(2)},${+h.toFixed(2)},${+l.toFixed(2)},${+c.toFixed(2)},${Math.round((q.volume[i]||0)/1000)}`)});
 fs.writeFileSync(`tmp/h/${id}.json`,JSON.stringify({rows}));console.log(id,rows.length)}catch(e){console.log(id,'err',e.message)}await new Promise(r=>setTimeout(r,400))}
