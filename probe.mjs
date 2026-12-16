const H={'User-Agent':'Mozilla/5.0','Accept':'application/json'},sl=ms=>new Promise(r=>setTimeout(r,ms));
const show=(name,j)=>{console.log('\n### '+name, j?Object.keys(j).join(','):'null');if(!j)return;const T=j.tables||[];T.forEach((t,i)=>{console.log(' table',i,t.title,'| fields',JSON.stringify(t.fields),'| rows',t.data?.length,'| first',JSON.stringify(t.data?.[0]),'| summary',JSON.stringify(t.summary||'').slice(0,300))});if(!T.length)console.log(JSON.stringify(j).slice(0,800))};
const g=async u=>{try{const r=await fetch(u,{headers:H});const t=await r.text();try{return JSON.parse(t)}catch{console.log('nonjson',u,t.slice(0,150));return null}}catch(e){console.log('err',u,e.message);return null}};
show('T86',await g('https://www.twse.com.tw/rwd/zh/fund/T86?date=20261216&selectType=ALLBUT0999&response=json'));await sl(2500);
show('BFI82U',await g('https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=20261216&response=json'));await sl(2500);
show('TPEx insti',await g('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=AL&date=2026/12/16&response=json'));await sl(1500);
show('TPEx insti sum',await g('https://www.tpex.org.tw/www/zh-tw/insti/summary?type=Daily&date=2026/12/16&response=json'));await sl(1500);
show('MI_MARGN',await g('https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=20261216&selectType=ALL&response=json'));
