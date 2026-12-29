import { chromium } from 'playwright'; import { serve } from '../../server.js';
const srv=await serve({port:0}), url=`http://127.0.0.1:${srv.port}/`, b=await chromium.launch(), err=[], ok={};
const mk=async()=>{const p=await (await b.newContext({viewport:{width:390,height:715},deviceScaleFactor:2,hasTouch:true,isMobile:true})).newPage(); p.on('pageerror',e=>err.push(e.message)); return p;};
const p=await mk(), q=await mk();
// a pretend iPhone keyboard: 300 px, reported late, open exactly while a text field has the focus
await p.addInitScript(()=>{const v=new EventTarget();v.offsetTop=0;v.height=innerHeight||715;Object.defineProperty(window,'visualViewport',{value:v});const set=(h)=>setTimeout(()=>{v.height=innerHeight-h;v.dispatchEvent(new Event('resize'))},250);addEventListener('focusin',e=>e.target.tagName==='INPUT'&&set(300));addEventListener('focusout',e=>e.target.tagName==='INPUT'&&set(0));});
await p.goto(url); await p.fill('#name','A'); await p.tap('#nameform .go'); await p.waitForSelector('#lobby:not([hidden]) .chair'); await q.goto(p.url()); await q.fill('#name','B'); await q.tap('#nameform .go'); await p.waitForFunction(()=>document.querySelectorAll('.chair').length>2); await p.tap('#start'); await p.waitForTimeout(4300);
const vis=s=>p.locator(s).isVisible();
await p.tap('#feel'); ok.trayOpens=await vis('#emotes'); await p.touchscreen.tap(195,300); ok.trayClosesOnTap=!await vis('#emotes');
await p.tap('#feel'); await p.tap('#feel'); ok.trayToggles=!await vis('#emotes'); await p.tap('#feel'); await p.locator('#emotes button').nth(4).tap(); ok.trayClosesOnPick=!await vis('#emotes');
const pos=()=>p.evaluate(()=>{const r=document.getElementById('chatform').getBoundingClientRect();return Math.round(r.bottom)}), foc=()=>p.evaluate(()=>document.activeElement.id);
const track=async(f)=>{await p.evaluate(()=>{window.tr=[];const t0=performance.now();const g=()=>{const e=document.getElementById('chatform');tr.push(Math.round(e.getBoundingClientRect().bottom));if(performance.now()-t0<900)requestAnimationFrame(g)};g()});await f();await p.waitForTimeout(1000);const t=await p.evaluate(()=>tr);let turn=0,max=0,d=0;for(let i=1;i<t.length;i++){const x=t[i]-t[i-1];max=Math.max(max,Math.abs(x));if(x&&d&&Math.sign(x)!==d)turn++;if(x)d=Math.sign(x)}return{from:t[0],to:t.at(-1),frames:t.length,biggestStep:max,changesOfDirection:turn}};
await p.tap('#write'); await p.waitForTimeout(500); ok.sheetAtBottom=await pos();
ok.firstOpen=await track(()=>p.tap('#text')); await p.screenshot({path:'../kb1.png'});
await p.keyboard.type('one'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); ok.keepsAfterEnter=await foc(); await p.keyboard.type('two'); ok.sendButton=await track(()=>p.tap('#chatform button')); ok.keepsAfterButton=await foc(); ok.lines=await p.locator('#lines li').count();
ok.tapMessages=await track(()=>p.touchscreen.tap(200,Math.round(715-300-150))); ok.stillOpen=await vis('#chat'); ok.kbClosed=await foc(); await p.screenshot({path:'../kb2.png'});
ok.secondOpen=await track(()=>p.tap('#text'));
const before=await p.evaluate(()=>[...document.querySelectorAll('.card.mine')].map(e=>e.style.transform).join()); await p.touchscreen.tap(195,60); await p.waitForTimeout(600); ok.closed=!await vis('#chat'); ok.tableUntouched=before===await p.evaluate(()=>[...document.querySelectorAll('.card.mine')].map(e=>e.style.transform).join());
await p.screenshot({path:'../kb3.png'}); console.log(JSON.stringify({ok,err},null,1)); await b.close(); srv.stop(); process.exit();
