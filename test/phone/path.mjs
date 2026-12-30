
import { chromium } from 'playwright'; import { serve } from '../../server.js'; import { createHmac } from 'node:crypto';
let srv=await serve({port:0,token:'T'}); const port=srv.port, b=await chromium.launch(), err=[], ok={};
const h=(k,x)=>createHmac('sha256',k).update(x).digest();
const init=(id,name,start)=>{const q=new URLSearchParams({auth_date:Date.now()/1000|0,user:JSON.stringify({id,first_name:name}),...(start&&{start_param:start})});q.set('hash',h(h('WebAppData','T'),[...q].map(([k,v])=>`${k}=${v}`).sort().join('\n')).toString('hex'));return q.toString()};
const open=async(id,name,start)=>{const p=await (await b.newContext({viewport:{width:390,height:715},deviceScaleFactor:2,hasTouch:true,isMobile:true})).newPage();p.on('pageerror',e=>err.push(name+' '+e.message));await go(p,id,name,start);return p};
const go=async(p,id,name,start,q='')=>{await p.goto('about:blank');await p.goto(`http://127.0.0.1:${port}/${q}#tgWebAppData=${encodeURIComponent(init(id,name,start))}&tgWebAppVersion=8.0&tgWebAppPlatform=ios`);await p.waitForTimeout(1100)};
const st=p=>p.evaluate(()=>{const v=i=>{const e=document.getElementById(i);return !!e&&!e.hidden&&e.offsetParent!==null};return {lobby:v('lobby'),big:[...document.querySelectorAll('#lobby .go')].filter(e=>e.offsetParent).map(e=>e.textContent).join(),chairs:document.querySelectorAll('.chair:not(.add)').length,chat:v('write'),back:window.Telegram?.WebApp.BackButton.isVisible,cards:document.querySelectorAll('.card.mine').length}});
const A=await open(1,'Ahmed'); ok.first=await st(A); await A.screenshot({path:'../p1.png'}); const code=[...srv.rooms.keys()][0]; ok.code=/^g/.test(code);
await A.tap('.chair.add'); await A.waitForTimeout(300); ok.withComputer=await st(A); await A.screenshot({path:'../p2.png'});
await A.tap('#start'); await A.waitForTimeout(3500); ok.soloGame=await st(A);
await go(A,1,'Ahmed'); ok.reopenedMidGame=await st(A); ok.tables=srv.rooms.size;
await A.evaluate(()=>Telegram.WebView.receiveEvent('back_button_pressed',{})); await A.waitForTimeout(700); ok.afterBack=await st(A);
const c2=[...srv.rooms].find(([k,r])=>r.anyone)[0]; const B=await open(2,'Kenji',c2); await A.waitForTimeout(200); ok.friendCame=await st(A); ok.friendSees=await st(B); await A.screenshot({path:'../p3.png'});
await B.tap('#start'); await B.waitForTimeout(3500); ok.game=await st(A); const C=await open(3,'Lea',c2); ok.late=await st(C); await C.screenshot({path:'../p4.png'});
const D=await open(4,'Dan'); await go(D,4,'Dan','','?computer'); ok.computerButton=await st(D); await D.screenshot({path:'../p5.png'}); await go(D,4,'Dan','','?computer'); ok.computerOnce=(await st(D)).chairs; await D.tap('#start'); await D.waitForTimeout(3000); ok.computerGame=(await st(D)).cards; await D.close();
srv.stop(); await new Promise(r=>setTimeout(r,300)); srv=await serve({port,token:'T'}); await A.waitForTimeout(6500); ok.afterUpdate=[await st(A),await st(B),await st(C)].map(x=>x.lobby+':'+x.chairs+':'+x.big); ok.tablesAfter=srv.rooms.size;
console.log(JSON.stringify(ok).replaceAll('},','},\n'),err); await b.close(); process.exit();
