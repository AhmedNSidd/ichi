import { chromium } from 'playwright'; import { serve } from '../../server.js'; const srv=await serve({port:0});
const b=await chromium.launch(); const p=await (await b.newContext({viewport:{width:390,height:780},deviceScaleFactor:2,hasTouch:true})).newPage();
const err=[];p.on('pageerror',e=>err.push(e.message)); await p.addInitScript(()=>localStorage.setItem('lc-rivals','1'));
await p.goto(`http://127.0.0.1:${srv.port}/`); await p.fill('#name','A'); await p.tap('#nameform .go'); await p.tap('.chair.add'); await p.waitForSelector('#start:not([hidden])'); await p.tap('#start');
const res={}; const info=()=>p.evaluate(()=>{const a=[...document.querySelectorAll('.card.mine')].sort((x,y)=>x.style.zIndex-y.style.zIndex);return {hint:document.getElementById('pile').classList.contains('hint'),pick:!document.getElementById('pick').hidden,c:a.map(e=>{const r=e.getBoundingClientRect();return{x:r.left+16,y:r.top+r.height/2,ok:e.tabIndex===0,l:e.getAttribute('aria-label')}})}});
const until=async f=>{for(let i=0;i<150;i++){const q=await info(); if(f(q))return q; if(q.hint) await p.tap('#pile'); for(const k of['#call','#keep','#catch']) if(await p.locator(k).isVisible()) await p.tap(k,{force:true}).catch(()=>{}); await p.waitForTimeout(150)} throw Error('never')};
try{
 let q=await until(q=>q.c.some(c=>c.ok)); await p.waitForTimeout(400); q=await info(); let n=q.c.length;
 // slide along the hand and let go: nothing may be played
 await p.mouse.move(q.c[0].x,q.c[0].y); await p.mouse.down(); await p.mouse.move(q.c[n-1].x,q.c[n-1].y,{steps:12}); await p.screenshot({path:'../g-slide.png'}); await p.mouse.up(); await p.waitForTimeout(400);
 res.slidePlaysNothing=(await info()).c.length===n;
 // short drag up and back
 q=await info(); let k=q.c.find(c=>c.ok); await p.mouse.move(k.x,k.y); await p.mouse.down(); await p.mouse.move(k.x,k.y-60,{steps:5}); await p.mouse.move(k.x,k.y-5,{steps:4}); await p.mouse.up(); await p.waitForTimeout(400); res.dragBackPlaysNothing=(await info()).c.length===n;
 // drag up with a card that does not fit
 q=await info(); let no=q.c.find(c=>!c.ok); if(no){await p.mouse.move(no.x,no.y); await p.mouse.down(); await p.mouse.move(195,330,{steps:8}); await p.mouse.up(); await p.waitForTimeout(400); res.wrongCardComesBack=(await info()).c.length===n;}
 // drag a fitting card to the pile
 q=await info(); k=q.c.find(c=>c.ok&&!/Wild/.test(c.l)); if(k){await p.mouse.move(k.x,k.y); await p.mouse.down(); await p.mouse.move(230,330,{steps:8}); await p.waitForTimeout(80); await p.screenshot({path:'../g-drag.png'}); await p.mouse.up(); await p.waitForTimeout(500); res.dragPlays=(await info()).c.length===n-1;}
 // wild: open, cancel, still in hand
 q=await until(q=>q.c.some(c=>c.ok&&/Wild/.test(c.l))||q.c.length<1||q.c.length>9); k=q.c.find(c=>c.ok&&/Wild/.test(c.l)); if(k){n=q.c.length; await p.touchscreen.tap(k.x,k.y); await p.waitForTimeout(450); if(!(await info()).pick){q=await info();k=q.c.find(c=>/Wild/.test(c.l));await p.touchscreen.tap(k.x,k.y);await p.waitForTimeout(450);} res.pickerStaysOpen=(await info()).pick; await p.screenshot({path:'../g-pick.png'}); await p.touchscreen.tap(195,90); await p.waitForTimeout(400); q=await info(); res.cancelWild=!q.pick&&q.c.length===n;}
}catch(e){res.stop=e.message}
// leave in the middle of a deal, start again
for(let i=0;i<2;i++){await p.tap('#leave'); await p.waitForTimeout(500); await p.tap('.chair.add'); await p.waitForSelector('#start:not([hidden])'); await p.tap('#start'); await p.waitForTimeout(700);} await p.waitForTimeout(4500); res.redeal=(await info()).c.length; console.log(res,{err}); await b.close(); process.exit();
