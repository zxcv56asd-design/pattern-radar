const H={'User-Agent':'Mozilla/5.0','Accept':'application/json'},num=s=>parseFloat(String(s??'').replace(/,/g,'')),sl=ms=>new Promise(r=>setTimeout(r,ms));
for(const d of ['2026/11/19','2026/11/20','2026/11/23','2026/12/11','2026/12/10']){
 const m=await (await fetch(`https://www.tpex.org.tw/www/zh-tw/margin/balance?date=${d}&response=json`,{headers:H})).json();await sl(1500);
 const q=await (await fetch(`https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${d}&response=json`,{headers:H})).json();await sl(1500);
 const t=m.tables[0],A=num(t.summary.find(r=>String(r[1]).includes('融資金'))[6])*1000,bi=t.fields.indexOf('資餘額');
 const P=q.tables[0],pc=P.fields.indexOf('收盤'),cl=new Map(P.data.map(r=>[String(r[0]).trim(),num(r[pc])]));
 let V=0,VE=0,miss=0;for(const r of t.data){const lots=num(r[bi]);if(!(lots>0))continue;const c=cl.get(String(r[0]).trim());if(c>0){V+=lots*1000*c;if(/^00/.test(r[0]))VE+=lots*1000*c}else miss++}
 console.log('OTC',d,JSON.stringify({A:+(A/1e8).toFixed(2),V:+(V/1e8).toFixed(2),VE:+(VE/1e8).toFixed(2),miss}))}
