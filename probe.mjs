// 試算「依每檔估計融資成本」的維持率：每天用融資買進張數與收盤價更新平均成本
import fs from 'node:fs';
const H={'User-Agent':'Mozilla/5.0','Accept':'application/json'},num=s=>parseFloat(String(s??'').replace(/,/g,'')),sl=ms=>new Promise(r=>setTimeout(r,ms));
async function gj(u){for(let i=0;i<3;i++){try{const r=await fetch(u,{headers:H});if(r.ok){const t=await r.text();try{return JSON.parse(t)}catch{}}}catch{}await sl(4000*(i+1))}return null}
const D=JSON.parse(fs.readFileSync('data.json','utf8'));const dates=D.stocks.TAIEX.b.map(r=>r.slice(0,10)).slice(-118);
const S=new Map();const out=[];
for(const iso of dates){const ymd=iso.replace(/-/g,'');
 const m=await gj(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${ymd}&selectType=ALL&response=json`);await sl(2500);
 const p=await gj(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`);await sl(2500);
 if(!m?.tables||!p?.tables){console.log(iso,'skip');continue}
 const st=m.tables.find(t=>t.fields?.includes('代號')&&t.fields.includes('今日餘額')),sum=m.tables.find(t=>t.data?.some(r=>String(r[0]).includes('融資金額')));
 const P=p.tables.find(t=>t.fields?.includes('證券代號')&&t.fields.includes('收盤價'));if(!st||!P||!sum){console.log(iso,'fmt');continue}
 const amt=num(sum.data.find(r=>String(r[0]).includes('融資金額'))[sum.fields.indexOf('今日餘額')])*1000;
 const cl=new Map(P.data.map(r=>[String(r[P.fields.indexOf('證券代號')]).trim(),num(r[P.fields.indexOf('收盤價')])]));
 const f=st.fields,iB=f.indexOf('買進'),iT=f.indexOf('今日餘額');
 let Vn=0,Cn=0,Va=0,Ca=0;
 for(const r of st.data){const code=String(r[0]).trim(),L=num(r[iT]),B=num(r[iB]);let c=cl.get(code);const s=S.get(code);
  if(!(c>0)){c=s?.c;if(!c)continue}
  let P0;if(!s||s.L<=0)P0=c;else{const keep=Math.max(0,L-B);P0=L>0?(s.P*keep+c*Math.min(B,L))/L:s.P}
  S.set(code,{L,P:P0,c});if(!(L>0))continue;
  const v=L*1000*c,cost=L*1000*P0*0.6;Va+=v;Ca+=cost;if(!/^00/.test(code)){Vn+=v;Cn+=cost}}
 const row={d:iso,ex:+(Vn/Cn*100).toFixed(2),all:+(Va/Ca*100).toFixed(2),estAmt:+(Ca/1e8).toFixed(0),realAmt:+(amt/1e8).toFixed(0)};out.push(row);console.log('ROW',JSON.stringify(row))}
