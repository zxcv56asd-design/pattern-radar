const H={'User-Agent':'Mozilla/5.0','Accept':'application/json'};
const r=await fetch('https://www.tpex.org.tw/www/zh-tw/margin/balance?date=2026/12/11&response=json',{headers:H});const j=await r.json();
const t=j.tables[0];console.log('table keys',Object.keys(t));for(const k of Object.keys(t))if(k!=='data')console.log(k,JSON.stringify(t[k]).slice(0,600));
console.log('last rows',JSON.stringify(t.data.slice(-3)));
for(const u of ['https://www.tpex.org.tw/www/zh-tw/margin/sum?date=2026/12/11&response=json','https://www.tpex.org.tw/www/zh-tw/margin/summary?date=2026/12/11&response=json','https://www.tpex.org.tw/openapi/v1/tpex_margin_trading_summary']){try{const x=await fetch(u,{headers:H});const s=await x.text();console.log('\n',u,x.status,s.slice(0,700))}catch(e){console.log(u,e.message)}}
