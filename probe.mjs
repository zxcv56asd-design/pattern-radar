const H={'User-Agent':'Mozilla/5.0','Accept':'application/json'};
const urls=[
 'https://www.tpex.org.tw/www/zh-tw/margin/balance?date=2026/12/11&response=json',
 'https://www.tpex.org.tw/web/stock/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&d=115/12/11',
 'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=2026/12/11&response=json',
 'https://www.tpex.org.tw/web/stock/aftertrading/daily_close_quotes/stk_quote_result.php?l=zh-tw&d=115/12/11',
 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_margin_balance',
];
for(const u of urls){try{const r=await fetch(u,{headers:H});const t=await r.text();console.log('\n=== ',u,r.status,t.length);let j;try{j=JSON.parse(t)}catch{console.log(t.slice(0,300));continue}
 const show=(o,d=0)=>{if(Array.isArray(o)){console.log(' '.repeat(d)+'[array '+o.length+'] first:',JSON.stringify(o[0]).slice(0,400),' second:',JSON.stringify(o[1]||'').slice(0,300))}else if(o&&typeof o==='object'){for(const k of Object.keys(o)){const v=o[k];if(Array.isArray(v)||typeof v==='object'){console.log(' '.repeat(d)+k+':');show(v,d+2)}else console.log(' '.repeat(d)+k+' = '+String(v).slice(0,200))}}};
 show(j)}catch(e){console.log(u,'ERR',e.message)}await new Promise(r=>setTimeout(r,1500))}
