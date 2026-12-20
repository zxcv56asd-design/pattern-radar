/* 型態雷達：型態辨識引擎（App 與每日排程共用） */
(function(g){
const BIAS={'上升三角形':1,'下降三角形':-1,'對稱三角形':0,'上升楔形':-1,'下降楔形':1,'上升通道':1,'下降通道':-1,'箱型整理':0,'平行通道':0,'擴散喇叭形':0,'上升趨勢':1,'下降趨勢':-1,'收斂整理':0,'雙重頂（M頭）':-1,'雙重底（W底）':1,'頭肩頂':-1,'頭肩底':1};
const DESC={'上升趨勢':'高低點都在墊高、但振幅擴大的上升走勢。','下降趨勢':'高低點都在下移、跌勢加速，突破下降趨勢線只代表跌深反彈。','上升三角形':'壓力水平、低點墊高，買盤逐步推進。','下降三角形':'支撐水平、高點下移，賣壓逐步加重。','對稱三角形':'高點降低、低點墊高，多空收斂等待表態。','上升楔形':'兩線同步上揚但下緣較陡，漲勢動能衰退。','下降楔形':'兩線同步下跌但上緣較陡，跌勢趨緩。','上升通道':'高低點平行墊高的上升趨勢。','下降通道':'高低點平行下移的下降趨勢。','箱型整理':'在水平區間內來回，等待突破。','平行通道':'上下緣大致平行的區間走勢。','擴散喇叭形':'高點更高、低點更低，波動放大、方向不明。','收斂整理':'波動收窄，方向尚未明確。','雙重頂（M頭）':'兩次觸及相近高點後回落，跌破頸線確認。','雙重底（W底）':'兩次觸及相近低點後反彈，站上頸線確認。','頭肩頂':'中間高點最高、兩肩相近，跌破頸線確認。','頭肩底':'中間低點最低、兩肩相近，站上頸線確認。'};
function atr(b,n=14){let s=0,m=0;for(let i=Math.max(1,b.length-n);i<b.length;i++){const p=b[i-1].c;s+=Math.max(b[i].h-b[i].l,Math.abs(b[i].h-p),Math.abs(b[i].l-p));m++}return s/Math.max(m,1)}
function pivots(b,k,from){const H=[],L=[];for(let i=Math.max(k,from);i<b.length-k;i++){let h=1,l=1;for(let j=i-k;j<=i+k;j++){if(b[j].h>b[i].h)h=0;if(b[j].l<b[i].l)l=0}if(h)H.push({i,p:b[i].h});if(l)L.push({i,p:b[i].l})}return{H,L}}
function fit(P){const n=P.length;let sx=0,sy=0,sxx=0,sxy=0;for(const q of P){sx+=q.i;sy+=q.p;sxx+=q.i*q.i;sxy+=q.i*q.p}const d=n*sxx-sx*sx,m=d?(n*sxy-sx*sy)/d:0,c=(sy-m*sx)/n;return{m,c,at:i=>m*i+c}}
const ext=(b,i0,i1,dir)=>{let best=null;for(let i=i0;i<=i1;i++){const p=dir>0?b[i].l:b[i].h;if(!best||dir*(best.p-p)>0)best={i,p}}return best};
function hsF(P,dir){if(P.length<3)return null;const h=[...P].sort((a,b)=>dir*(b.p-a.p))[0],L=P.filter(q=>h.i-q.i>=6),R=P.filter(q=>q.i-h.i>=6);if(!L.length||!R.length)return null;
 const pick=a=>a.reduce((m,q)=>dir*(q.p-m.p)>0?q:m),a=pick(L),z=pick(R);if(dir*(h.p-a.p)/h.p<.03||dir*(h.p-z.p)/h.p<.03||Math.abs(a.p-z.p)/h.p>.04)return null;return[a,h,z]}
function classic(b,pv,out,c){const N=b.length;const tr=out.pats.find(p=>p.type==='tr'),strong=tr&&tr.conf>=85&&!/擴散|收斂整理/.test(tr.nm);
 for(const dir of[1,-1]){const P=dir>0?pv.H:pv.L,h3=hsF(P,dir);
  if(h3){const[a,h,z]=h3,n1=ext(b,a.i,h.i,dir),n2=ext(b,h.i,z.i,dir),m=(n2.p-n1.p)/((n2.i-n1.i)||1),cc=n1.p-m*n1.i,neck={m,c:cc,at:i=>m*i+cc},nv=neck.at(N-1);
   if(!b.slice(z.i+1).some(q=>dir*(q.c-h.p)>0)){out.pats.unshift({type:'hs',dir,nm:dir>0?'頭肩頂':'頭肩底',pts:[a,n1,h,n2,z],neck,x0:a.i,st:dir*(c-nv)<0?(dir>0?'dn':'up'):'in',U:dir>0?h.p:nv,D:dir>0?nv:h.p});continue}}
  if(strong)continue;
  const s=[...P].sort((x,y)=>dir*(y.p-x.p));if(!s.length)continue;const o=s.find(q=>Math.abs(q.i-s[0].i)>=8);if(!o)continue;
  const[a,z]=[s[0],o].sort((x,y)=>x.i-y.i),avg=(a.p+z.p)/2;if(Math.abs(a.p-z.p)/avg>=.025)continue;
  if(P.filter(q=>Math.abs(q.p-avg)/avg<.025).length>2)continue;
  const n=ext(b,a.i,z.i,dir),pk=dir>0?Math.max(a.p,z.p):Math.min(a.p,z.p);if(dir*(avg-n.p)/n.p<.035)continue;
  if(b.slice(z.i+1).some(q=>dir*(q.c-pk*(1+dir*.01))>0))continue;
  out.pats.unshift({type:'dt',dir,nm:dir>0?'雙重頂（M頭）':'雙重底（W底）',pts:[a,n,z],neck:{m:0,c:n.p,at:()=>n.p},x0:a.i,st:dir*(c-n.p)<0?(dir>0?'dn':'up'):'in',U:dir>0?pk:n.p,D:dir>0?n.p:pk})}}
function analyze(b,o){const S=o||{k:3,look:40};const N=b.length;if(N<20)return{pats:[],lv:[],pv:{H:[],L:[]},A:0};const c=b[N-1].c,A=atr(b);const pv=pivots(b,S.k,Math.max(0,N-S.look)),out={pats:[],lv:[],pv,A},hs=pv.H.slice(-4),ls=pv.L.slice(-4);
 if(hs.length>=2&&ls.length>=2){const u=fit(hs),l=fit(ls),x0=Math.min(hs[0].i,ls[0].i),x1=N-1,w0=u.at(x0)-l.at(x0),w1=u.at(x1)-l.at(x1);
  if(w0>0&&w1>0){const su=u.m/c*100,sl=l.m/c*100,f=.05,uF=Math.abs(su)<f,lF=Math.abs(sl)<f,ra=w1/w0;let nm;
   if(ra<.72)nm=uF&&sl>f?'上升三角形':lF&&su<-f?'下降三角形':su<-f&&sl>f?'對稱三角形':su>0&&sl>0?'上升楔形':su<0&&sl<0?'下降楔形':'收斂整理';
   else if(ra>1.35)nm=su>f&&sl<-f?'擴散喇叭形':su<0&&sl<0?'下降趨勢':su>0&&sl>0?'上升趨勢':'擴散喇叭形';else nm=su>f&&sl>f?'上升通道':su<-f&&sl<-f?'下降通道':uF&&lF?'箱型整理':'平行通道';
   const res=[...hs.map(q=>Math.abs(q.p-u.at(q.i))),...ls.map(q=>Math.abs(q.p-l.at(q.i)))].reduce((a,v)=>a+v,0)/(hs.length+ls.length)/A;
   const conf=Math.round(Math.max(30,Math.min(95,100-res*45-(hs.length+ls.length<6?12:0)))),U=u.at(x1),D=l.at(x1),ap=u.m!==l.m?(l.c-u.c)/(u.m-l.m):Infinity;
   if(conf>=55&&D>0&&U<c*1.35&&D>c*.65)out.pats.push({type:'tr',nm,u,l,x0,hs,ls,U,D,conf,st:c>U+.15*A?'up':c<D-.15*A?'dn':'in',pos:(c-D)/(U-D),apex:ra<.72&&ap>x1&&ap<x1+200?Math.round(ap-x1):null})}}
 classic(b,pv,out,c);
 // 成交量確認：當天量 ÷ 前 20 日均量（指數沒有成交量則不檢查）
 const vs=b.slice(Math.max(0,N-21),N-1).map(q=>q.v).filter(v=>v>0),va=vs.length?vs.reduce((a,v)=>a+v,0)/vs.length:0;
 out.vr=va&&b[N-1].v>0?b[N-1].v/va:null;
 for(const p of out.pats){p.vr=out.vr;p.ok=p.st!=='in'&&(out.vr==null||out.vr>=1.3)}
 // 同一檔同時有向上突破與向下跌破 → 訊號矛盾，不推播
 const ds=new Set(out.pats.filter(p=>p.st!=='in').map(p=>p.st));out.conflict=ds.has('up')&&ds.has('dn');
 const all=pivots(b,S.k,0),ps=[...all.H,...all.L].map(q=>q.p).sort((x,y)=>x-y),tol=Math.max(A*.6,c*.006),cl=[];
 for(const p of ps){const g=cl[cl.length-1];if(g&&p-g.last<=tol){g.s+=p;g.n++;g.last=p}else cl.push({s:p,n:1,last:p})}
 const lv=cl.filter(g=>g.n>=2).map(g=>({p:g.s/g.n,n:g.n}));
 out.lv=[...lv.filter(x=>x.p>c).sort((a,b)=>a.p-b.p).slice(0,2).map(x=>({...x,k:'R'})),...lv.filter(x=>x.p<=c).sort((a,b)=>b.p-a.p).slice(0,2).map(x=>({...x,k:'S'}))];
 return out}

const STT=p=>p.st==='up'?(p.type==='tr'?'向上突破':'站上頸線'):p.st==='dn'?(p.type==='tr'?'向下跌破':'跌破頸線'):'';
/* 比較前後兩次分析，找出值得通知的事件 */
function events(prev,an,pc,c,alerts){const E=[],f=x=>x>=1000?x.toFixed(0):x>=100?x.toFixed(1):x.toFixed(2);
 const vt=an.vr!=null?`，量增 ${an.vr.toFixed(1)} 倍`:'';
 if(prev){for(const p of an.pats){const o=prev.pats&&prev.pats[p.nm];if(o==='in'&&p.st!=='in'&&p.ok&&!an.conflict){let x='';if(p.st==='up'){const h=Math.abs(p.U-p.D),stop=p.type==='tr'?p.D:Math.min(p.U,p.D);x=p.type==='tr'?`；跌破 ${f(stop)} 型態失效`:`；目標約 ${f(p.U+h)}，跌破頸線 ${f(p.U)} 失效`}E.push({st:p.st,kind:'pat',nm:p.nm,msg:`${p.nm}${STT(p)}，收 ${f(c)}${vt}${x}`})}}
  for(const l of prev.lv||[]){if(l.k==='R'&&pc<=l.p&&c>l.p&&(an.vr==null||an.vr>=1.3))E.push({st:'up',kind:'lv',msg:`突破壓力 ${f(l.p)}（觸及 ${l.n} 次）${vt}`});if(l.k==='S'&&pc>=l.p&&c<l.p)E.push({st:'dn',kind:'lv',msg:`跌破支撐 ${f(l.p)}（觸及 ${l.n} 次）`})}}
 for(const a of alerts||[]){const hit=a.dir==='up'?(pc==null||pc<a.p)&&c>=a.p:(pc==null||pc>a.p)&&c<=a.p;if(hit)E.push({st:a.dir,kind:'alert',msg:`價位提醒：${a.dir==='up'?'向上':'向下'}觸及 ${f(a.p)}`})}
 return E}
/* 大盤多空：收盤價、月線（20日）、季線（60日）與月線方向 */
function market(b){const N=b.length;if(N<60)return null;const ma=(n,e=N)=>{let x=0;for(let i=e-n;i<e;i++)x+=b[i].c;return x/n};
 const c=b[N-1].c,m20=ma(20),m60=ma(60),m20p=ma(20,N-5),up=m20>m20p;let regime,why;
 if(c>m20&&m20>m60&&up){regime='bull';why='站上月線與季線，月線上揚'}
 else if(c<m20&&m20<m60&&!up){regime='bear';why='跌破月線與季線，月線下彎'}
 else{regime='range';why=c>m20?'站上月線，但均線尚未轉多':'跌破月線，但尚未確認空頭'}
 return{regime,why,c,m20,m60,date:String(b[N-1].t).slice(0,10),label:{bull:'多頭',bear:'空頭',range:'盤整'}[regime]}}
/* 相對強弱：個股近 n 日漲跌 − 大盤近 n 日漲跌（依日期對齊） */
function rs(b,mb,n=20){if(!mb||b.length<n+1)return null;const k=x=>x.t instanceof Date?`${x.t.getFullYear()}-${String(x.t.getMonth()+1).padStart(2,'0')}-${String(x.t.getDate()).padStart(2,'0')}`:String(x.t).slice(0,10),m=new Map(mb.map(q=>[k(q),q.c]));
 const e=b[b.length-1],s=b[b.length-1-n],me=m.get(k(e)),ms=m.get(k(s));if(!me||!ms)return null;return(e.c/s.c-me/ms)*100}
const snap=an=>({pats:Object.fromEntries(an.pats.map(p=>[p.nm,p.st])),lv:an.lv.map(l=>({k:l.k,p:l.p,n:l.n}))});
// 穩定短線策略（鱷魚張口隔天確認）：59 檔 5 年回測，電子股＋大盤季線上，勝率約 85%、每筆平均 +1～2%
// b：日K [{t,o,h,l,c,v}]；opt.mkt：每根K是否大盤站上季線（true/false/null）；opt.inst：每根K的 [外資, 投信] 買賣超（張，null＝沒資料）
// 規則：鱷魚多頭排列第 2 天、兩天收盤都在唇線上、今天收盤比昨天高、DIF/股價 ≥ 1%、大盤季線上、前 5 日外資或投信買超
//       收盤買進；盤中碰到停利（預設 +4%）或停損（預設 -15%）出場，最多抱 40 個交易日
function stable(b,opt={}){const tp=opt.tp??4,sl=opt.sl??15,H=opt.H??40,useInst=opt.useInst!==false,N=b.length,c=b.map(q=>q.c);
 const mp=b.map(q=>(q.h+q.l)/2),SM=n=>{let s=null,acc=0;return mp.map((x,i)=>{if(i<n-1){acc+=x;return null}if(i===n-1){acc+=x;s=acc/n;return s}s=(s*(n-1)+x)/n;return s})};
 const jaw=SM(13),teeth=SM(8),lips=SM(5),J=i=>i>=8?jaw[i-8]:null,T=i=>i>=5?teeth[i-5]:null,L=i=>i>=3?lips[i-3]:null;
 const E=(n)=>{const k=2/(n+1);let e=null;return c.map(v=>e=e==null?v:v*k+e*(1-k))},e26=E(26),e12=E(12),dif=c.map((_,i)=>e12[i]-e26[i]);
 const al=i=>J(i)!=null&&T(i)!=null&&L(i)!=null&&L(i)>T(i)&&T(i)>J(i);
 const instOK=i=>{if(!useInst)return true;const I=opt.inst;if(!I)return false;let f=0,t=0,n=0;for(let j=i-5;j<i;j++){if(j<0||!I[j])continue;f+=I[j][0];t+=I[j][1];n++}return n>=3&&(f>0||t>0)};
 const sig=i=>i>=40&&al(i)&&al(i-1)&&!al(i-2)&&c[i]>L(i)&&c[i-1]>L(i-1)&&c[i]>c[i-1]&&dif[i]/c[i]>=.01&&(!opt.mkt||opt.mkt[i]===true)&&instOK(i);
 const T2=[];let busy=-1;
 for(let i=40;i<N;i++){if(i<=busy||!sig(i))continue;const p=c[i],tg=p*(1+tp/100),st=p*(1-sl/100);let done=null;
  for(let k=i+1;k<N&&k<=i+H;k++){const q=b[k];if(q.l<=st){done={i1:k,r:(Math.min(q.o,st)/p-1)*100,why:'sl'};break}if(q.h>=tg){done={i1:k,r:(Math.max(q.o,tg)/p-1)*100,why:'tp'};break}if(k===i+H){done={i1:k,r:(q.c/p-1)*100,why:'time'};break}}
  if(done){T2.push({i0:i,...done,tg,st});busy=done.i1}else{T2.push({i0:i,i1:null,r:(c[N-1]/p-1)*100,tg,st,left:i+H-(N-1)});break}}
 T2.sig=sig;T2.pre=i=>i>=40&&al(i)&&!al(i-1)&&c[i]>L(i)&&dif[i]/c[i]>=.01&&(!opt.mkt||opt.mkt[i]===true)&&instOK(i+1);return T2}
g.Engine={analyze,events,snap,market,rs,BIAS,DESC,stable};
})(typeof window!=='undefined'?window:globalThis);
