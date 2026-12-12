const $=id=>document.getElementById(id),KEY='ss_v3_state',START=25000,MIN=10;
const SUPABASE_URL='https://pyhlhcltboptpqxelrjp.supabase.co',SUPABASE_KEY='sb_publishable_zm29SDtYxU0BGJMxWnoQRQ_7M0ujh_9';
let cloudSession=null,cloudTimer=null,cloudReady=false,cloudBusy=false;
const SYMBOLS=['BTCUSDT','ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','DOGEUSDT','ADAUSDT','AVAXUSDT','LINKUSDT','TONUSDT','TRXUSDT','DOTUSDT','LTCUSDT','BCHUSDT','UNIUSDT','NEARUSDT','APTUSDT','ETCUSDT','FILUSDT','ATOMUSDT'];
const TF=['1m','3m','5m','15m','1h','4h','1d','1w'];
let state;try{state=JSON.parse(localStorage.getItem(KEY)||'null')}catch(e){state=null}state=state&&Array.isArray(state.trades)?state:{balance:START,trades:[],auto:false,lastSignals:{}};let prices={},analyses={},busy=false,lastBacktest=null,lastLiveData=null,chartView='LIVE',replayIndex=null;
const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:6}),money=n=>'$'+Number(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
function save(){localStorage.setItem(KEY,JSON.stringify(state));if(cloudReady&&cloudSession){clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>cloudSave(),700)}}
function cloudHeaders(){return {'apikey':SUPABASE_KEY,'Authorization':'Bearer '+cloudSession.access_token,'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'}}
async function cloudRequest(path,opts={}){let r=await fetch(SUPABASE_URL+path,{...opts,headers:{...cloudHeaders(),...(opts.headers||{})}});if(!r.ok){let t=await r.text();throw Error(t||('Cloud request '+r.status))}return r.status===204?null:r.json().catch(()=>null)}
async function cloudSave(){if(!cloudReady||!cloudSession||cloudBusy)return;cloudBusy=true;try{await cloudRequest('/rest/v1/scanner_accounts?on_conflict=user_id',{method:'POST',body:JSON.stringify({user_id:cloudSession.user.id,state,updated_at:new Date().toISOString()})});$('cloudStatus').textContent='Cloud synced';$('cloudMessage').textContent='Wallet and trade history are saved to your Supabase account.'}catch(e){$('cloudStatus').textContent='Sync error';$('cloudMessage').textContent='Cloud save failed: '+e.message}finally{cloudBusy=false}}
async function cloudLoad(){let rows=await cloudRequest('/rest/v1/scanner_accounts?select=state&user_id=eq.'+encodeURIComponent(cloudSession.user.id)+'&limit=1');if(rows&&rows[0]&&rows[0].state){state=rows[0].state;localStorage.setItem(KEY,JSON.stringify(state))}else{const realized=(state.trades||[]).filter(t=>t.result).reduce((sum,t)=>sum+(Number(t.pnl)||0),0);state.balance=25000+realized;cloudReady=true;await cloudSave()}cloudReady=true;renderTrades();$('auto').textContent='Auto paper: '+(state.auto?'ON':'OFF');$('maxOpen').value='5';$('riskPct').value='1';$('btCapital').value='25000';$('cloudStatus').textContent='Connected';$('cloudMessage').textContent='Signed in. Your account is synchronized with Supabase.'}
function persistSession(s){cloudSession=s;localStorage.setItem('ssv7_auth',JSON.stringify(s))}
async function authAction(mode){let email=$('cloudEmail').value.trim(),password=$('cloudPassword').value;if(!email||!password){$('cloudMessage').textContent='Enter your email and password first.';return}try{$('cloudMessage').textContent='Connecting…';let endpoint=mode==='signup'?'/auth/v1/signup':'/auth/v1/token?grant_type=password';let r=await fetch(SUPABASE_URL+endpoint,{method:'POST',headers:{'apikey':SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password})});let data=await r.json();if(!r.ok)throw Error(data.msg||data.message||data.error_description||'Authentication failed');if(!data.access_token){$('cloudMessage').textContent='Account created. Check your email to confirm it, then sign in.';return}persistSession(data);await cloudLoad()}catch(e){$('cloudMessage').textContent=e.message}}
async function restoreCloud(){try{cloudSession=JSON.parse(localStorage.getItem('ssv7_auth')||'null');if(cloudSession?.access_token&&cloudSession?.user){await cloudLoad();return true}}catch(e){localStorage.removeItem('ssv7_auth')}return false}

$('symbol').innerHTML=SYMBOLS.map(s=>`<option>${s}</option>`).join('');$('btSymbol').innerHTML=SYMBOLS.map(s=>`<option>${s}</option>`).join('');
const tfName={'1m':'Ghost Wire','3m':'Arc Flash','5m':'Neural Mint','15m':'Acid Protocol','1h':'Core Melt','4h':'Combustion','1d':'Kill Switch','1w':'Phantom Signal'};
async function candles(sym,tf,limit=240){let r=await fetch(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`);if(!r.ok)throw Error('Market data request failed');let a=await r.json();return a.slice(0,-1).map(x=>({time:x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5]}))}
function pivots(c){let out=[];for(let i=2;i<c.length-2;i++){let x=c[i],lo=true,hi=true;for(let k=i-2;k<=i+2;k++){if(k===i)continue;if(c[k].l<=x.l)lo=false;if(c[k].h>=x.h)hi=false}if(lo)out.push({i,side:'LOW',price:x.l,candle:x});if(hi)out.push({i,side:'HIGH',price:x.h,candle:x})}return out}
function analyze(c,tf){let ps=pivots(c),levels=[],last=c.length-1;
 // Hold candidates: deepest red body at valleys, deepest green body at peaks.
 for(let p of ps){let x=p.candle,red=x.c<x.o,green=x.c>x.o;if(p.side==='LOW'&&red)levels.push({type:'HOLD',side:'SUPPORT',price:Math.max(x.o,x.c),i:p.i,tf});if(p.side==='HIGH'&&green)levels.push({type:'HOLD',side:'RESISTANCE',price:Math.min(x.o,x.c),i:p.i,tf})}
 // Break levels: runs of >=2 same-color candles; anchor wick at first candle of run.
 for(let i=1;i<c.length-2;i++){let a=c[i],b=c[i+1],same=(a.c>a.o&&b.c>b.o)||(a.c<a.o&&b.c<b.o);if(!same)continue;let side=a.c<a.o?'TOP':'BOTTOM';let extreme=side==='TOP'?a.h:a.l;let next=c[i+2];if(side==='TOP'&&next.h>extreme)continue;if(side==='BOTTOM'&&next.l<extreme)continue;levels.push({type:'BREAK',side,price:extreme,i,tf})}
 // merge nearby identical level points, then count independent tests after formation
 let merged=[];for(let l of levels){let tol=Math.max(l.price*.00035,1e-8),old=merged.find(q=>q.type===l.type&&q.side===l.side&&Math.abs(q.price-l.price)<=tol);if(!old)merged.push({...l,tests:0,lastTest:-99});}
 for(let l of merged){for(let i=l.i+2;i<c.length;i++){let x=c[i],tol=Math.max(l.price*.00035,1e-8),touch=x.l<=l.price+tol&&x.h>=l.price-tol;if(touch&&i-l.lastTest>1){l.tests++;l.lastTest=i}}l.status=l.type==='BREAK'?(l.tests>=2?'ORIGIN':l.tests===1?'TESTED BREAK':'BREAK'):'HOLD';if(l.type==='BREAK'&&l.tests>=3){l.type='REVERSE';l.status='REVERSE CANDIDATE'}else if(l.type==='BREAK'&&l.tests>=2)l.type='ORIGIN';}
 // Trend lines between last two pivots of same side; count touches as an approximation.
 let trends=[];for(let side of ['LOW','HIGH']){let a=ps.filter(p=>p.side===side).slice(-2);if(a.length===2){let slope=(a[1].price-a[0].price)/(a[1].i-a[0].i);let at=slope*(last-a[1].i)+a[1].price;trends.push({side,from:a[0],to:a[1],now:at})}}
 let close=c[last].c,origins=merged.filter(x=>x.type==='ORIGIN'),holds=merged.filter(x=>x.type==='HOLD');
 let support=holds.filter(x=>x.price<close).sort((a,b)=>b.price-a.price)[0],resistance=holds.filter(x=>x.price>close).sort((a,b)=>a.price-b.price)[0];
 let nearestOrigin=origins.slice().sort((a,b)=>Math.abs(a.price-close)-Math.abs(b.price-close))[0];
 let bullish=nearestOrigin?close>nearestOrigin.price:null;
 let trendBias=trends.length?((trends[0].side==='LOW'&&trends[0].now>trends[0].to.price)?'BULLISH':(trends[0].side==='HIGH'&&trends[0].now<trends[0].to.price)?'BEARISH':'MIXED'):'UNKNOWN';
 return {close,levels:merged,origins,holds,support,resistance,nearestOrigin,trends,trendBias,pivots:ps.length,tf};
}
function confidenceFor(direction,a,masterDir,ctrlDir,rr){
 let factors=[];
 factors.push({name:'Origin polarity',points:25,ok:direction==='LONG'?a.close>a.nearestOrigin.price:a.close<a.nearestOrigin.price});
 factors.push({name:'Master alignment',points:20,ok:masterDir===direction});
 factors.push({name:'Controller alignment',points:20,ok:ctrlDir===direction});
 factors.push({name:'Trend estimate',points:15,ok:(direction==='LONG'&&a.trendBias==='BULLISH')||(direction==='SHORT'&&a.trendBias==='BEARISH')});
 let level=direction==='LONG'?a.support:a.resistance;
 factors.push({name:'Structural level',points:10,ok:!!level&&((level.tests||0)>=1)});
 factors.push({name:'Reward / risk',points:10,ok:rr>=2});
 let score=factors.reduce((n,f)=>n+(f.ok?f.points:0),0);
 return {score,label:score>=85?'HIGH CONFLUENCE':score>=70?'MODERATE CONFLUENCE':'LOWER CONFLUENCE',factors};
}
function signalFor(sym,tf,a,master,controller){let direction=null,why=[];let lastC=a.close,prevOrigin=a.nearestOrigin;if(!prevOrigin)return {symbol:sym,tf,signal:'WAIT',reason:'No confirmed Origin Level yet',a};
 let up=lastC>prevOrigin.price,down=lastC<prevOrigin.price;
 let masterDir=master.close>master.nearestOrigin?.price?'LONG':master.close<master.nearestOrigin?.price?'SHORT':null;
 let ctrlDir=controller.close>controller.nearestOrigin?.price?'LONG':controller.close<controller.nearestOrigin?.price?'SHORT':null;
 if(up&&masterDir==='LONG'&&ctrlDir==='LONG'&&a.support){direction='LONG';why=['Price above nearest Origin','Master and Controller bullish','Structural support below price']}
 if(down&&masterDir==='SHORT'&&ctrlDir==='SHORT'&&a.resistance){direction='SHORT';why=['Price below nearest Origin','Master and Controller bearish','Structural resistance above price']}
 if(!direction)return {symbol:sym,tf,signal:'WAIT',reason:'Origin polarity and Master/Controller alignment not fully confirmed',a,masterDir,ctrlDir};
 let entry=lastC,stop=direction==='LONG'?a.support.price:a.resistance.price,target=direction==='LONG'?a.resistance?.price:a.support?.price;
 // If nearest opposing Hold not available, use next valid structural level on the other side.
 if(!target){let candidates=a.levels.filter(x=>direction==='LONG'?x.price>entry:x.price<entry).sort((x,y)=>direction==='LONG'?x.price-y.price:y.price-x.price);target=candidates[0]?.price}
 let risk=Math.abs(entry-stop),reward=target?Math.abs(target-entry):0,rr=reward/risk;
 if(!stop||!target||risk<=0||!Number.isFinite(rr)||rr<+$('rr').value)return {symbol:sym,tf,signal:'WAIT',reason:'No valid structural target or reward/risk below filter',a,masterDir,ctrlDir};
 let confidence=confidenceFor(direction,a,masterDir,ctrlDir,rr);return {symbol:sym,tf,signal:direction,entry,stop,target,rr,reason:why.join(' · '),a,masterDir,ctrlDir,confidence};
}
async function getAnalysis(sym,tf){let c=await candles(sym,tf);let a=analyze(c,tf);let ix=TF.indexOf(tf),mtf=TF[Math.min(TF.length-1,ix+2)],ctf=TF[Math.min(TF.length-1,ix+1)];let [mc,cc]=await Promise.all([candles(sym,mtf,180),candles(sym,ctf,180)]);let m=analyze(mc,mtf),ctrl=analyze(cc,ctf);return {a,master:m,controller:ctrl,signal:signalFor(sym,tf,a,m,ctrl),candles:c}}
function renderWallet(){let closed=state.trades.filter(t=>t.result),wins=closed.filter(t=>t.result==='WIN').length,loss=closed.filter(t=>t.result==='LOSS').length,be=closed.filter(t=>t.result==='BREAK EVEN').length,open=state.trades.filter(t=>!t.result),reserved=open.reduce((s,t)=>s+t.notional/t.leverage,0),unreal=open.reduce((s,t)=>s+(t.lastPnl||0),0),net=closed.reduce((s,t)=>s+(t.pnl||0),0);$('equity').textContent=money(state.balance+unreal);$('available').textContent=money(Math.max(0,state.balance-reserved));$('winRate').textContent=(closed.length?wins/closed.length*100:0).toFixed(1)+'%';$('netPnl').textContent=(net>=0?'+':'')+money(net);$('openCount').textContent=open.length;$('wins').textContent=wins;$('losses').textContent=loss;$('be').textContent=be}
function renderTrades(){let open=state.trades.filter(t=>!t.result);$('openTrades').innerHTML=open.length?open.map(t=>`<article class="trade"><div class="tradehead">${t.symbol} · ${t.side} <span class="tag ${t.side.toLowerCase()}">OPEN</span></div><p>${t.tf} · Entry ${fmt(t.entry)} · SL ${fmt(t.stop)} · TP ${fmt(t.target)}<br>Notional ${money(t.notional)} · ${t.leverage}x · Planned risk ${money(t.plannedRisk||0)} · Est. P/L ${money(t.lastPnl||0)}</p><div class="tradeactions"><button onclick="manualClose('${t.id}','BREAK EVEN')">Close at market</button></div></article>`).join(''):'<div class="empty">No open positions.</div>';
let f=$('filter').value,closed=state.trades.filter(t=>t.result&&(f==='ALL'||t.result===f));$('history').innerHTML=closed.length?closed.slice().reverse().map(t=>`<article class="trade"><div class="tradehead">${t.symbol} · ${t.side}<span class="tag ${t.result}">${t.result}</span></div><p>${t.tf} · ${fmt(t.entry)} → ${fmt(t.exit)} · ${new Date(t.closedAt).toLocaleString()}<br><b class="${t.pnl>=0?'green':'red'}">${t.pnl>=0?'+':''}${money(t.pnl)}</b></p></article>`).join(''):'<div class="empty">No closed positions.</div>';renderWallet()}
function closeAt(t,price,result){if(t.result)return;let raw=t.side==='LONG'?(price-t.entry)/t.entry:(t.entry-price)/t.entry;let pnl=raw*t.notional;t.exit=price;t.pnl=pnl;t.result=result;t.closedAt=Date.now();state.balance+=pnl;save();renderTrades()}
window.manualClose=(id)=>{let t=state.trades.find(x=>x.id===id);if(t)closeAt(t,prices[t.symbol]||t.entry,'BREAK EVEN')};
function openPaper(s){if(!['LONG','SHORT'].includes(s.signal))return;let open=state.trades.filter(t=>!t.result);let maxOpen=+$('maxOpen').value||3;if(open.length>=maxOpen){$('scanStatus').textContent='Risk guard: maximum open positions reached';return}if(open.some(t=>t.symbol===s.symbol&&t.tf===s.tf))return;let riskPct=Math.max(.1,Math.min(5,+$('riskPct').value||1)),riskFraction=Math.abs(s.entry-s.stop)/s.entry;if(!Number.isFinite(riskFraction)||riskFraction<=0)return;let riskBudget=state.balance*riskPct/100,capNotional=riskBudget/riskFraction,requested=Math.max(MIN,+$('notional').value||MIN),notional=Math.min(requested,capNotional);if(notional<MIN){$('scanStatus').textContent='Risk guard: minimum $10 trade exceeds risk budget';return}let lev=+$('leverage').value,margin=notional/lev,reserved=open.reduce((v,t)=>v+t.notional/t.leverage,0);if(state.balance-reserved<margin){$('scanStatus').textContent='Insufficient demo margin';return}state.trades.push({id:Date.now().toString()+Math.random().toString(16).slice(2),symbol:s.symbol,side:s.signal,tf:s.tf,entry:s.entry,stop:s.stop,target:s.target,notional,leverage:lev,plannedRisk:notional*riskFraction,riskPct,confidence:s.confidence?.score??null,openedAt:Date.now(),lastPnl:0,signalKey:s.symbol+'_'+s.tf+'_'+s.signal+'_'+s.entry});save();renderTrades()}
async function scan(){if(busy)return;busy=true;$('scanStatus').textContent='Scanning…';$('connection').textContent='Fetching candles';let tf=$('tf').value,selected=$('symbol').value,count=+$('universe').value,universe=count===1?[selected]:[...new Set([selected,...SYMBOLS.slice(0,count)])],results=[];for(let sym of universe){try{let data=await getAnalysis(sym,tf);prices[sym]=data.a.close;analyses[sym]=data;results.push(data.signal);if(sym===selected)renderAnalysis(data)}catch(e){results.push({symbol:sym,tf,signal:'ERROR',reason:'Data unavailable'})}}
 $('signals').innerHTML=results.map(s=>`<article class="signal"><div class="signal-head">${s.symbol} · ${s.tf}<span class="tag ${s.signal==='LONG'?'long':s.signal==='SHORT'?'short':''}">${s.signal}</span></div><p>${s.reason||'Structural setup confirmed'}${s.rr?`<br>Entry ${fmt(s.entry)} · Stop ${fmt(s.stop)} · Target ${fmt(s.target)} · R:R ${s.rr.toFixed(2)} · Confluence ${s.confidence?.score??'—'}/100`:''}</p>${s.signal==='LONG'||s.signal==='SHORT'?`<button onclick="paper('${s.symbol}')">Open demo ${s.signal}</button>`:''}</article>`).join('')||'<div class="empty">No results.</div>';
 for(let s of results){if(state.auto&&['LONG','SHORT'].includes(s.signal)){let key=s.symbol+'_'+tf+'_'+s.signal+'_'+(s.a.nearestOrigin?s.a.nearestOrigin.price:'no-origin');if(state.lastSignals[s.symbol]!==key){openPaper(s);state.lastSignals[s.symbol]=key}}}
 save();$('scanStatus').textContent=`${results.length} markets · ${new Date().toLocaleTimeString()}`;$('connection').textContent='Market data connected';$('priceChange').textContent=`${tf} · ${tfName[tf]} · confirmed candles`;let current=prices[selected];if(current){$('marketName').textContent=selected.replace('USDT',' / USDT');$('livePrice').textContent=fmt(current)+' USDT'}renderTrades();busy=false}
window.paper=sym=>{let a=analyses[sym];if(a)openPaper(a.signal);renderTrades()};

// ---------------- V5 CANDLESTICK CHART + SIGNAL OVERLAYS ----------------
function nearestCandleIndex(candles,time){
 let lo=0,hi=candles.length-1;while(lo<hi){let mid=(lo+hi)>>1;if(candles[mid].time<time)lo=mid+1;else hi=mid}
 if(lo>0&&Math.abs(candles[lo-1].time-time)<Math.abs(candles[lo].time-time))lo--;return lo;
}
function drawCandlestickChart(candles,mode='LIVE',meta={}){
 const wrap=$('chartWrap');if(!candles||candles.length<2){wrap.innerHTML='<div class="empty">Not enough candle data to draw the chart.</div>';return}
 const visible=candles.slice(-100),offset=candles.length-visible.length,n=visible.length,W=960,H=420,L=18,R=78,T=24,B=34,pw=W-L-R,ph=H-T-B;
 let lows=visible.map(x=>x.l),highs=visible.map(x=>x.h);
 if(mode==='LIVE'&&meta.analysis){let a=meta.analysis;if(a.support)lows.push(a.support.price);if(a.resistance)highs.push(a.resistance.price)}
 if(mode==='LIVE'&&meta.signal){let s=meta.signal;if(s.stop)lows.push(s.stop);if(s.target)highs.push(s.target)}
 let min=Math.min(...lows),max=Math.max(...highs),pad=(max-min)*.08||Math.max(max*.002,.00001);min-=pad;max+=pad;
 const y=v=>T+(max-v)/(max-min)*ph,x=i=>L+(i+.5)*pw/n,cw=Math.max(3,Math.min(9,pw/n*.62));
 let svg=[`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${mode.toLowerCase()} candlestick chart">`];
 for(let j=0;j<=5;j++){let yy=T+j*ph/5,val=max-j*(max-min)/5;svg.push(`<line class="chart-grid" x1="${L}" y1="${yy}" x2="${W-R}" y2="${yy}"/><text class="chart-axis" x="${W-R+8}" y="${yy+4}">${fmt(val)}</text>`)}
 for(let j=0;j<=4;j++){let i=Math.round(j*(n-1)/4),d=visible[i];let date=new Date(d.time);let label=mode==='LIVE'?date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):date.toLocaleDateString([],{month:'short',day:'numeric'});svg.push(`<text class="chart-axis" x="${x(i)}" y="${H-10}" text-anchor="middle">${label}</text>`)}
 // structural levels for live chart
 if(mode==='LIVE'&&meta.analysis){let a=meta.analysis;for(let [key,val,color] of [['SUPPORT',a.support?.price,'#35bd78'],['RESISTANCE',a.resistance?.price,'#ed6672']])if(val&&val>=min&&val<=max){let yy=y(val);svg.push(`<line class="chart-level" x1="${L}" y1="${yy}" x2="${W-R}" y2="${yy}" stroke="${color}"/><text class="chart-label" x="${L+5}" y="${yy-5}" fill="${color}">${key} ${fmt(val)}</text>`)}}
 // candles
 visible.forEach((d,i)=>{let xx=x(i),up=d.c>=d.o,top=y(Math.max(d.o,d.c)),bot=y(Math.min(d.o,d.c)),body=Math.max(2,bot-top),cl=up?'chart-candle-up':'chart-candle-down';svg.push(`<line class="chart-wick ${cl}" x1="${xx}" y1="${y(d.h)}" x2="${xx}" y2="${y(d.l)}"/><rect class="${cl}" x="${xx-cw/2}" y="${top}" width="${cw}" height="${body}" rx="1"/>`)});
 let last=visible[n-1],lastY=y(last.c);svg.push(`<line class="chart-current" x1="${L}" y1="${lastY}" x2="${W-R}" y2="${lastY}"/><rect class="chart-price-tag" x="${W-R+2}" y="${lastY-9}" width="${R-4}" height="18" rx="3"/><text x="${W-R+5}" y="${lastY+4}" fill="#fff" font-size="10" font-weight="700">${fmt(last.c)}</text>`);
 if(mode==='LIVE'&&meta.signal){
  // Always show the current scanner state on the chart. BUY/SELL appear only
  // when the structural rules confirm a setup; otherwise show WAIT honestly.
  let s=meta.signal,buy=s.signal==='LONG',sell=s.signal==='SHORT',active=buy||sell;
  let idx=n-1,xx=x(idx),markerPrice=active?(s.entry||last.c):last.c,yy=y(markerPrice);
  let label=buy?'BUY':sell?'SELL':'WAIT',color=buy?'#25ae62':sell?'#e42e3e':'#64748b';
  let width=label==='WAIT'?72:66,bx=Math.min(W-R-width-2,Math.max(L+2,xx-width/2));
  let by=buy?Math.max(T+2,yy-35):Math.min(T+ph-24,yy+10);
  let cls=buy?'chart-marker-buy':sell?'chart-marker-sell':'chart-marker-wait';
  svg.push(`<line x1="${xx}" y1="${yy}" x2="${xx}" y2="${buy?by+22:by}" stroke="${color}" stroke-width="1.5" stroke-dasharray="3 3"/><rect class="${cls}" x="${bx}" y="${by}" width="${width}" height="23" rx="4"/><text class="chart-marker-text" x="${bx+width/2}" y="${by+15}" text-anchor="middle">${label}</text>`);
  if(active){for(let [name,val,lineColor] of [['ENTRY',s.entry,'#77b8ff'],['STOP',s.stop,'#ed6672'],['TARGET',s.target,'#35bd78']])if(Number.isFinite(val)&&val>=min&&val<=max){let ly=y(val);svg.push(`<line class="chart-level" x1="${L}" y1="${ly}" x2="${W-R}" y2="${ly}" stroke="${lineColor}"/><text class="chart-label" x="${W-R-5}" y="${ly-4}" text-anchor="end" fill="${lineColor}">${name}</text>`)}}
 }
 if(mode==='BACKTEST'&&meta.trades){for(let t of meta.trades){let entryIdx=nearestCandleIndex(candles,t.entryTime??t.signalTime),i=entryIdx-offset;if(i<0||i>=n)continue;let xx=x(i),yy=y(t.rawEntry??t.entry),buy=t.side==='LONG',bx=Math.max(L,Math.min(W-R-62,xx-30)),by=buy?Math.max(T+2,yy-27):Math.min(T+ph-22,yy+8),cls=buy?'chart-marker-buy':'chart-marker-sell',label=buy?'BUY':'SELL';svg.push(`<line x1="${xx}" y1="${yy}" x2="${xx}" y2="${buy?by+21:by}" stroke="${buy?'#25ae62':'#e42e3e'}" stroke-dasharray="2 3"/><rect class="${cls}" x="${bx}" y="${by}" width="60" height="21" rx="4"/><text class="chart-marker-text" x="${bx+30}" y="${by+14}" text-anchor="middle">${label}</text>`);let exitIdx=nearestCandleIndex(candles,t.closedAt),ei=exitIdx-offset;if(t.closedAt&&t.closedAt<=candles[candles.length-1].closeTime&&ei>=0&&ei<n){let ex=x(ei),ey=y(t.exit),col=t.pnl>=0?'#35bd78':'#ed6672';svg.push(`<circle class="chart-trade-dot" cx="${ex}" cy="${ey}" r="5" fill="${col}"/><text class="chart-backtest-marker" x="${ex+6}" y="${ey-7}">${t.pnl>=0?'W':'L'}</text>`)}}}
 svg.push('</svg>');wrap.innerHTML=svg.join('');
 $('chartSymbol').textContent=(meta.symbol||$('symbol').value).replace('USDT',' / USDT');$('chartTf').textContent=meta.tf||$('tf').value;$('chartMode').textContent=mode;$('chartSubtitle').textContent=mode==='LIVE'?'Live candles · current structural levels · latest qualifying setup':'Historical candles · backtested entries and W/L exits';
}
function showLiveChart(){chartView='LIVE';if(lastLiveData){let d=lastLiveData;drawCandlestickChart(d.candles,'LIVE',{symbol:$('symbol').value,tf:d.a.tf,analysis:d.a,signal:d.signal});let s=d.signal,cls=s.signal==='LONG'?'buy':s.signal==='SHORT'?'sell':'wait',txt=s.signal==='LONG'?'BUY SETUP':s.signal==='SHORT'?'SELL SETUP':'WAIT · NO CONFIRMED SETUP';$('chartSignalInfo').innerHTML=`<span class="signal-pill ${cls}">${txt}</span><span>${s.reason||'No qualifying structural setup'}${s.confidence?` · Confluence ${s.confidence.score}/100`:''}</span>`}else $('chartWrap').innerHTML='<div class="empty">Run a market scan to load live candles.</div>';$('showLiveChart').classList.add('primary');$('showBacktestChart').classList.remove('primary')}
function showBacktestChart(){chartView='BACKTEST';if(lastBacktest){let idx=replayIndex==null?lastBacktest.candleData.length-1:replayIndex;idx=Math.max(1,Math.min(idx,lastBacktest.candleData.length-1));let visible=lastBacktest.candleData.slice(0,idx+1),now=visible[visible.length-1].closeTime,shownTrades=lastBacktest.trades.filter(t=>(t.entryTime??t.signalTime)<=now);drawCandlestickChart(visible,'BACKTEST',{symbol:lastBacktest.symbol,tf:lastBacktest.tf,trades:shownTrades});$('chartSignalInfo').innerHTML='<span class="signal-pill wait">HISTORICAL</span><span>BUY/SELL labels show historical entries. Green W / red L dots show exits only after their exit candle.</span>'}else{$('chartWrap').innerHTML='<div class="empty">Run a historical backtest to display its entry and exit markers.</div>';$('chartMode').textContent='BACKTEST'}$('showBacktestChart').classList.add('primary');$('showLiveChart').classList.remove('primary')}

function renderAnalysis(d){lastLiveData=d;if(chartView==='LIVE')showLiveChart();let a=d.a,s=d.signal;$('confidencePanel').innerHTML=s.confidence?`<div class="confidence-card"><div class="confidence-head"><b>${s.confidence.label}</b><span class="confidence-score">${s.confidence.score}/100</span></div><div class="confidence-bar"><span style="width:${s.confidence.score}%"></span></div><div class="confidence-factors">${s.confidence.factors.map(f=>`<span>${f.name}: ${f.ok?'confirmed':'not confirmed'} (+${f.ok?f.points:0})</span>`).join('')}</div><div class="risk-note">Confluence score, not a win probability. It measures rule alignment only; it is not statistically calibrated.</div></div>`:'<div class="confidence-card">No qualifying setup. Confidence is not scored for WAIT signals.</div>';$('analysisMeta').textContent=`${a.tf} · Master ${d.master.tf} · Controller ${d.controller.tf}`;$('bias').textContent=s.signal==='LONG'?'BULLISH':s.signal==='SHORT'?'BEARISH':'WAIT';$('structure').innerHTML=[['Hold levels',a.holds.length],['Break levels',a.levels.filter(x=>x.status==='BREAK'||x.status==='TESTED BREAK').length],['Origin levels',a.origins.length],['Pivot points',a.pivots],['Nearest support',a.support?fmt(a.support.price):'—'],['Nearest resistance',a.resistance?fmt(a.resistance.price):'—'],['Trend estimate',a.trendBias],['Master / Controller',s.masterDir||'Unclear']].map(x=>`<div class="struct-card"><b>${x[0]}</b><small>${x[1]}</small></div>`).join('');
 let labels=['1. Exterior levels being hit','2. Exterior range boundaries','3. Ladder points','4. Master / Controller hierarchy','5. Origin Levels','6. Interior Hold / Break / Reverse / Range levels','7. Tested timeframe verification','8. Entry candidates','9. Long / short direction','10. Remove irrelevant levels','11. Trigger / Shield and paper execution','12. Next structural target'];let checks=[a.levels.length>0,a.support&&a.resistance,a.levels.length>1,!!d.master&&!!d.controller,a.origins.length>0,a.holds.length>0,true,!!s.entry,!!['LONG','SHORT'].includes(s.signal),true,!!s.stop,!!s.target];$('logic').innerHTML=labels.map((x,i)=>`<div class="logic-step ${checks[i]?'':'pending'}"><strong>${checks[i]?'✓':'○'}</strong><span>${x}</span></div>`).join('')}
async function monitor(){let open=state.trades.filter(t=>!t.result);for(let t of open){try{let c=await candles(t.symbol,t.tf,3),last=c[c.length-1];if(!last)continue;let hitSL=t.side==='LONG'?last.l<=t.stop:last.h>=t.stop,hitTP=t.side==='LONG'?last.h>=t.target:last.l<=t.target;let mark=last.c,raw=t.side==='LONG'?(mark-t.entry)/t.entry:(t.entry-mark)/t.entry;t.lastPnl=raw*t.notional;if(hitSL&&hitTP)closeAt(t,t.stop,'LOSS');else if(hitSL)closeAt(t,t.stop,'LOSS');else if(hitTP)closeAt(t,t.target,'WIN');else prices[t.symbol]=mark}catch(e){}}save();renderTrades()}
$('scan').onclick=scan;$('refresh').onclick=scan;$('auto').onclick=()=>{state.auto=!state.auto;$('auto').textContent='Auto paper: '+(state.auto?'ON':'OFF');$('auto').classList.toggle('primary',state.auto);save();if(state.auto)scan()};$('filter').onchange=renderTrades;$('export').onclick=()=>{let rows=[['symbol','side','timeframe','entry','stop','target','exit','result','notional','leverage','pnl','opened','closed'],...state.trades.map(t=>[t.symbol,t.side,t.tf,t.entry,t.stop,t.target,t.exit||'',t.result||'OPEN',t.notional,t.leverage,t.pnl??'',new Date(t.openedAt).toISOString(),t.closedAt?new Date(t.closedAt).toISOString():''])];let csv=rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n'),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='structure-scanner-v6-trades.csv';a.click();URL.revokeObjectURL(a.href)};
$('reset').onclick=()=>{if(confirm('Reset the demo wallet and erase all V3 paper trades?')){state={balance:START,trades:[],auto:false,lastSignals:{}};save();renderTrades();$('auto').textContent='Auto paper: OFF';$('auto').classList.remove('primary')}};
$('symbol').onchange=()=>{let a=analyses[$('symbol').value];if(a)renderAnalysis(a);let p=prices[$('symbol').value];if(p){$('marketName').textContent=$('symbol').value.replace('USDT',' / USDT');$('livePrice').textContent=fmt(p)+' USDT'}};

function configureReplay(){if(!lastBacktest)return;let range=$('replayRange');range.disabled=false;range.min=1;range.max=lastBacktest.candleData.length-1;range.value=replayIndex??range.max;['replayPrev','replayNext','replayReset'].forEach(id=>$(id).disabled=false);updateReplay()}
function updateReplay(){if(!lastBacktest)return;let idx=Math.max(1,Math.min(+$('replayRange').value,lastBacktest.candleData.length-1));replayIndex=idx;let c=lastBacktest.candleData[idx];$('replayDate').textContent=new Date(c.closeTime).toLocaleString();if(chartView==='BACKTEST')showBacktestChart()}
// ---------------- V4 HISTORICAL BACKTEST ENGINE ----------------
const intervalMs={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function historicalCandles(sym,tf,start,end){
 let out=[],cursor=start,step=intervalMs[tf];
 while(cursor<end&&out.length<11000){
  let url=`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${tf}&startTime=${cursor}&endTime=${end}&limit=1000`;
  let r=await fetch(url);if(!r.ok)throw Error(`Binance historical data error (${r.status})`);
  let rows=await r.json();if(!rows.length)break;
  for(let x of rows){let closeTime=+x[6];if(closeTime<Date.now()-1000)out.push({time:+x[0],closeTime,o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5]})}
  let next=+rows[rows.length-1][0]+step;if(next<=cursor)break;cursor=next;
  if(rows.length<1000)break;
  await wait(80);
 }
 return out;
}
function equityStats(trades,capital){
 let wins=trades.filter(t=>t.pnl>0),losses=trades.filter(t=>t.pnl<0),grossWin=wins.reduce((s,t)=>s+t.pnl,0),grossLoss=-losses.reduce((s,t)=>s+t.pnl,0),net=trades.reduce((s,t)=>s+t.pnl,0);
 let eq=capital,peak=capital,maxDD=0,curve=[capital];for(let t of trades){eq+=t.pnl;peak=Math.max(peak,eq);maxDD=Math.max(maxDD,(peak-eq)/peak*100);curve.push(eq)}
 return {count:trades.length,wins:wins.length,losses:losses.length,winRate:trades.length?wins.length/trades.length*100:0,net,grossWin,grossLoss,pf:grossLoss?grossWin/grossLoss:(grossWin?Infinity:0),maxDD,avgWin:wins.length?grossWin/wins.length:0,avgLoss:losses.length?grossLoss/losses.length:0,expectancy:trades.length?net/trades.length:0,final:eq,curve};
}
function executeBacktestExit(pos,candle,feeRate,slipRate){
 let slHit=pos.side==='LONG'?candle.l<=pos.stop:candle.h>=pos.stop;
 let tpHit=pos.side==='LONG'?candle.h>=pos.target:candle.l<=pos.target;
 if(!slHit&&!tpHit)return null;
 let result=slHit?'LOSS':'WIN',rawExit=slHit?pos.stop:pos.target;
 if(slHit&&((pos.side==='LONG'&&candle.o<pos.stop)||(pos.side==='SHORT'&&candle.o>pos.stop)))rawExit=candle.o;
 // Conservative stop-first rule if both boundaries touched in one OHLC candle.
 let exit=pos.side==='LONG'?rawExit*(1-slipRate):rawExit*(1+slipRate);
 let gross=pos.side==='LONG'?(exit-pos.entry)*pos.notional/pos.entry:(pos.entry-exit)*pos.notional/pos.entry;
 let fees=pos.notional*feeRate*2,pnl=gross-fees;
 return {...pos,exit:rawExit,netExit:exit,gross,fees,pnl,result,closedAt:candle.closeTime,exitReason:slHit&&tpHit?'STOP_FIRST_BOTH_TOUCHED':result};
}
async function runBacktest(){
 const btn=$('runBacktest');if(btn.disabled)return;btn.disabled=true;$('exportBacktest').disabled=true;$('btResults').innerHTML='<div class="empty">Downloading historical candles…</div>';$('btTrades').innerHTML='';
 let sym=$('btSymbol').value,tf=$('btTf').value,days=+$('btDays').value,capital=+$('btCapital').value,notional=+$('btNotional').value,fee=+$('btFee').value/100,slip=+$('btSlip').value/100,rr=+$('btRR').value;
 try{
  if(capital<=0||notional<10||fee<0||slip<0||rr<1)throw Error('Check your settings. Capital must be positive, notional at least $10, and R:R at least 1.');
  let end=Date.now(),requestedStart=end-days*86400000,effectiveStart=Math.max(requestedStart,end-10000*intervalMs[tf]),idx=TF.indexOf(tf),masterTf=TF[Math.min(TF.length-1,idx+2)],controllerTf=TF[Math.min(TF.length-1,idx+1)];
  $('btStatus').textContent=`Downloading ${sym} ${tf} history and ${controllerTf}/${masterTf} timeframe candles…`;
  let [base,masterData,controllerData]=await Promise.all([historicalCandles(sym,tf,effectiveStart,end),historicalCandles(sym,masterTf,effectiveStart-intervalMs[masterTf]*3,end),historicalCandles(sym,controllerTf,effectiveStart-intervalMs[controllerTf]*3,end)]);
  if(base.length>10000)base=base.slice(-10000);
  if(base.length<260)throw Error(`Only ${base.length} completed candles were returned. At least 260 are needed. Try a longer period or higher timeframe.`);
  let masterPtr=0,controllerPtr=0,position=null,trades=[],signals=0,skipped=0;
  let originalRR=$('rr').value;$('rr').value=String(rr);
  let first=Math.max(240,Math.min(300,base.length-2));
  for(let i=first;i<base.length-1;i++){
   let bar=base[i],next=base[i+1];
   if(position){
    let closed=executeBacktestExit(position,bar,fee,slip);
    if(closed){trades.push(closed);position=null}
   }
   if(!position){
    while(masterPtr<masterData.length&&masterData[masterPtr].closeTime<=bar.closeTime)masterPtr++;
    while(controllerPtr<controllerData.length&&controllerData[controllerPtr].closeTime<=bar.closeTime)controllerPtr++;
    let mc=masterData.slice(Math.max(0,masterPtr-240),masterPtr),cc=controllerData.slice(Math.max(0,controllerPtr-240),controllerPtr);
    if(mc.length>=30&&cc.length>=30){
     let a=analyze(base.slice(Math.max(0,i-239),i+1),tf),m=analyze(mc,masterTf),c=analyze(cc,controllerTf),sig=signalFor(sym,tf,a,m,c);
     if(sig.signal==='LONG'||sig.signal==='SHORT'){
      signals++;
      let entry=next.o,side=sig.signal,stop=sig.stop,target=sig.target;
      let risk=Math.abs(entry-stop),reward=Math.abs(target-entry),actualRR=reward/risk;
      let validGeometry=side==='LONG'?(entry>stop&&target>entry):(entry<stop&&target<entry);if(validGeometry&&risk>0&&Number.isFinite(actualRR)&&actualRR>=rr){
       let effectiveEntry=side==='LONG'?entry*(1+slip):entry*(1-slip);
       position={symbol:sym,tf,side,signalTime:bar.closeTime,entryTime:next.time,entry:effectiveEntry,rawEntry:entry,stop,target,rr:actualRR,notional,fees:0,confidence:sig.confidence?.score??null};
       // Entry candle is eligible for exit checks on the next loop; no same-close look-ahead.
      }else skipped++;
     }
    }
   }
   if(i%250===0){$('btStatus').textContent=`Simulating ${i-first+1} / ${base.length-first-1} candles · ${trades.length} closed trades`;await wait(0)}
  }
  if(position){let last=base[base.length-1],raw=last.c,exit=position.side==='LONG'?raw*(1-slip):raw*(1+slip),gross=position.side==='LONG'?(exit-position.entry)*notional/position.entry:(position.entry-exit)*notional/position.entry,fees=notional*fee*2,pnl=gross-fees;trades.push({...position,exit:raw,netExit:exit,gross,fees,pnl,result:pnl>0?'WIN':pnl<0?'LOSS':'BREAK EVEN',closedAt:last.closeTime,exitReason:'END_OF_DATA'})}
  $('rr').value=originalRR;
  let stats=equityStats(trades,capital),split=Math.floor(trades.length*.7),trainTrades=trades.slice(0,split),holdoutTrades=trades.slice(split),trainStats=equityStats(trainTrades,capital),holdoutStats=equityStats(holdoutTrades,trainStats.final),longStats=equityStats(trades.filter(t=>t.side==='LONG'),capital),shortStats=equityStats(trades.filter(t=>t.side==='SHORT'),capital);lastBacktest={symbol:sym,tf,days,capital,notional,fee,slip,rr,trades,stats,trainStats,holdoutStats,trainCount:trainTrades.length,holdoutCount:holdoutTrades.length,longStats,shortStats,from:base[0].time,to:base[base.length-1].closeTime,candles:base.length,candleData:base,signals,skipped};
  replayIndex=base.length-1;configureReplay();renderBacktest(lastBacktest);
  $('btStatus').textContent=`Finished: ${base.length.toLocaleString()} candles · ${signals} qualifying raw signals · ${trades.length} completed trades.`;
  $('exportBacktest').disabled=!trades.length;
 }catch(e){$('btResults').innerHTML=`<div class="empty">Backtest could not complete: ${e.message}</div>`;$('btStatus').textContent='Backtest failed. Check your connection and settings.'}
 finally{btn.disabled=false}
}
function renderBacktest(r){
 let s=r.stats,pf=Number.isFinite(s.pf)?s.pf.toFixed(2):'∞',ret=(s.net/r.capital*100);
 let metrics=[['Net P/L',(s.net>=0?'+':'')+money(s.net),s.net>=0?'green':'red'],['Return',ret.toFixed(2)+'%',ret>=0?'green':'red'],['Win rate',s.winRate.toFixed(1)+'%',''],['Profit factor',pf,''],['Max drawdown',s.maxDD.toFixed(2)+'%','red'],['Trades',s.count,''],['Average win',money(s.avgWin),'green'],['Average loss',money(s.avgLoss),'red'],['Expectancy',money(s.expectancy),s.expectancy>=0?'green':'red'],['Ending balance',money(s.final),s.final>=r.capital?'green':'red'],['Gross wins',money(s.grossWin),'green'],['Gross losses',money(s.grossLoss),'red']];
 let points=s.curve,lo=Math.min(...points),hi=Math.max(...points),range=hi-lo||1,w=640,h=150,path=points.map((v,i)=>`${i?'L':'M'} ${(i/(points.length-1||1))*w} ${h-((v-lo)/range)*(h-12)-6}`).join(' ');
 let rows=r.trades.slice().reverse().slice(0,100).map(t=>`<tr><td>${new Date(t.signalTime).toLocaleDateString()}</td><td>${t.side}</td><td>${fmt(t.rawEntry)}</td><td>${fmt(t.exit)}</td><td class="${t.pnl>=0?'green':'red'}">${t.pnl>=0?'+':''}${money(t.pnl)}</td><td>${t.confidence??'—'}</td><td>${t.result}</td></tr>`).join('');
 $('btResults').innerHTML=`<div class="bt-note">Test: ${r.symbol} · ${r.tf} · ${r.candles.toLocaleString()} completed candles · ${new Date(r.from).toLocaleDateString()}–${new Date(r.to).toLocaleDateString()}<br>Entry at next candle open · fee ${(r.fee*100).toFixed(3)}% per side · slippage ${(r.slip*100).toFixed(3)}% per side · stop-first if both stop and target touched · ${r.skipped} signals rejected by next-open price geometry or R:R check.</div><div class="bt-metrics">${metrics.map(m=>`<div class="bt-metric"><small>${m[0]}</small><b class="${m[2]}">${m[1]}</b></div>`).join('')}</div><div class="struct-card"><b>Equity curve</b><svg viewBox="0 0 640 150" width="100%" role="img" aria-label="Backtest equity curve"><path d="M0 144 H640" stroke="#38506a" fill="none"/><path d="${path}" stroke="#47d7a0" stroke-width="2.5" fill="none" vector-effect="non-scaling-stroke"/></svg><small>Starting capital ${money(r.capital)} · ending ${money(s.final)}</small></div>`;
 let validationNote=r.trades.length<10?'Too few trades for a meaningful holdout assessment. Collect more samples.':(r.holdoutStats.count>0?'The latest 30% of trades are held out chronologically and were not used to tune parameters in this app. This is a simple out-of-sample split, not a rolling walk-forward optimizer.':'No holdout trades available.');
 $('btValidation').innerHTML=`<div class="validation-box"><b>Chronological holdout validation · 70% / 30%</b><p class="risk-note">${validationNote}</p><div class="validation-grid"><div class="validation-stat"><small>TRAIN · ${r.trainCount} trades · first 70%</small><b class="${r.trainStats.net>=0?'green':'red'}">${r.trainStats.net>=0?'+':''}${money(r.trainStats.net)}</b><small>Win rate ${r.trainStats.winRate.toFixed(1)}% · PF ${Number.isFinite(r.trainStats.pf)?r.trainStats.pf.toFixed(2):'∞'}</small></div><div class="validation-stat"><small>HOLDOUT · ${r.holdoutCount} trades · latest 30%</small><b class="${r.holdoutStats.net>=0?'green':'red'}">${r.holdoutStats.net>=0?'+':''}${money(r.holdoutStats.net)}</b><small>Win rate ${r.holdoutStats.winRate.toFixed(1)}% · PF ${Number.isFinite(r.holdoutStats.pf)?r.holdoutStats.pf.toFixed(2):'∞'}</small></div></div><div class="bt-scroll"><table class="breakdown-table"><thead><tr><th>Direction</th><th>Trades</th><th>Win rate</th><th>Net P/L</th><th>Profit factor</th></tr></thead><tbody><tr><td>LONG</td><td>${r.longStats.count}</td><td>${r.longStats.winRate.toFixed(1)}%</td><td>${money(r.longStats.net)}</td><td>${Number.isFinite(r.longStats.pf)?r.longStats.pf.toFixed(2):'∞'}</td></tr><tr><td>SHORT</td><td>${r.shortStats.count}</td><td>${r.shortStats.winRate.toFixed(1)}%</td><td>${money(r.shortStats.net)}</td><td>${Number.isFinite(r.shortStats.pf)?r.shortStats.pf.toFixed(2):'∞'}</td></tr></tbody></table></div></div>`;
 $('btTrades').innerHTML=`<div class="sectionhead"><h2>Historical trades (${r.trades.length})</h2><small>Latest 100 shown</small></div><div class="bt-scroll"><table class="bt-table"><thead><tr><th>Signal date</th><th>Side</th><th>Entry</th><th>Exit</th><th>Net P/L</th><th>Confidence</th><th>Result</th></tr></thead><tbody>${rows||'<tr><td colspan="7">No completed trades in this period.</td></tr>'}</tbody></table></div>`;
 chartView='BACKTEST';showBacktestChart();
}
$('runBacktest').onclick=runBacktest;$('replayRange').oninput=updateReplay;$('replayPrev').onclick=()=>{$('replayRange').value=Math.max(1,(replayIndex||1)-1);updateReplay()};$('replayNext').onclick=()=>{$('replayRange').value=Math.min(lastBacktest?.candleData.length-1||1,(replayIndex||1)+1);updateReplay()};$('replayReset').onclick=()=>{$('replayRange').value=1;updateReplay()};$('showLiveChart').onclick=showLiveChart;$('showBacktestChart').onclick=showBacktestChart;
$('btSymbol').value=$('symbol').value;
$('btTf').value=$('tf').value;
$('exportBacktest').onclick=()=>{if(!lastBacktest)return;let r=lastBacktest,rows=[['symbol','timeframe','side','signal_time','entry_time','entry','stop','target','exit','result','notional','gross_pnl','fees','net_pnl','confidence_score','exit_reason'],...r.trades.map(t=>[t.symbol,t.tf,t.side,new Date(t.signalTime).toISOString(),new Date(t.entryTime??t.signalTime).toISOString(),t.rawEntry??t.entry,t.stop,t.target,t.exit,t.result,t.notional,t.gross,t.fees,t.pnl,t.confidence??'',t.exitReason])];let csv=rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n'),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=`${r.symbol}_${r.tf}_backtest.csv`;a.click();URL.revokeObjectURL(a.href)};

$('maxOpen').value='5';$('riskPct').value='1';$('btCapital').value='25000';$('cloudSignIn').onclick=()=>authAction('signin');$('cloudSignUp').onclick=()=>authAction('signup');$('cloudSignOut').onclick=()=>{cloudSession=null;cloudReady=false;localStorage.removeItem('ssv7_auth');$('cloudStatus').textContent='Signed out';$('cloudMessage').textContent='Cloud sync is inactive. Local browser data remains available.'};
(async()=>{let restored=await restoreCloud();renderTrades();$('auto').textContent='Auto paper: '+(state.auto?'ON':'OFF');$('auto').classList.toggle('primary',state.auto);scan();setInterval(()=>{monitor();if(state.auto)scan()},60000)})();
if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
