const H={'User-Agent':'Mozilla/5.0','Accept':'*/*'};
const urls=['https://stooq.com/q/d/l/?s=nvda.us&i=d','https://stooq.com/q/d/l/?s=^spx&i=d','https://stooq.com/q/d/l/?s=^ndq&i=d','https://stooq.com/q/d/l/?s=^sox&i=d',
'https://query1.finance.yahoo.com/v8/finance/chart/NVDA?range=6mo&interval=1d','https://query1.finance.yahoo.com/v8/finance/chart/%5ESOX?range=5d&interval=1d',
'https://openapi.taifex.com.tw/v1/DailyMarketReportFut'];
for(const u of urls){try{const c=new AbortController();setTimeout(()=>c.abort(),40000);const r=await fetch(u,{headers:H,signal:c.signal});const t=await r.text();console.log('\n### ',u,r.status,t.length);
 let j=null;try{j=JSON.parse(t)}catch{}
 if(Array.isArray(j)){console.log('array',j.length,JSON.stringify(j[0]));const tx=j.filter(x=>x.Contract==='TX');console.log('TX rows',tx.length,JSON.stringify(tx.slice(0,4)))}
 else if(j)console.log(JSON.stringify(j).slice(0,700));else console.log(t.slice(0,300),'...',t.slice(-200))}catch(e){console.log(u,'ERR',e.message)}}
