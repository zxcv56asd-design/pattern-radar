import fs from 'node:fs';fs.mkdirSync('tmp/fm',{recursive:true});
const ids=process.env.IDS.split(',');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(ds,id){for(let t=0;t<3;t++){try{const r=await fetch(`https://api.finmindtrade.com/api/v4/data?dataset=${ds}&data_id=${id}&start_date=2021-06-01`);const j=await r.json();if(j.status===200)return j.data;console.log(id,ds,j.status,j.msg);}catch(e){console.log(id,ds,'err',e.message)}await sleep(5000)}return null}
for(const id of ids){const m=await get('TaiwanStockMarginPurchaseShortSale',id);await sleep(1500);const ins=await get('TaiwanStockInstitutionalInvestorsBuySell',id);await sleep(1500);
 const M=(m||[]).map(x=>[x.date,x.MarginPurchaseTodayBalance,x.ShortSaleTodayBalance]);
 const I={};for(const x of ins||[]){const k=x.date;I[k]=I[k]||[0,0,0];const n=x.buy-x.sell;if(/Foreign/.test(x.name))I[k][0]+=n;else if(/Investment_Trust/.test(x.name))I[k][1]+=n;else I[k][2]+=n}
 fs.writeFileSync(`tmp/fm/${id}.json`,JSON.stringify({M,I:Object.entries(I).map(([d,v])=>[d,...v.map(x=>Math.round(x/1000))])}));console.log(id,M.length,Object.keys(I).length)}
