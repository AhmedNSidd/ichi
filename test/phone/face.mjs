import {serve,mk,err,b} from './lib.mjs'; const srv=await serve({port:0}), base=`http://127.0.0.1:${srv.port}/`, ok={};
// a slow line: the emote menu must show something at once, never empty buttons, and the pictures when they have arrived
const A=await mk('Ann',base); let open; const wait=new Promise(r=>open=r); await A.route('**/e/*.webp',async(r)=>{await wait;await r.continue()});
const B=await mk('Mia',A.url()); await A.tap('#start');await A.waitForTimeout(3500);
const look=()=>A.evaluate(()=>[...document.querySelectorAll('#emotes button:not(#throw)')].map(b=>b.querySelector('img')?'img':b.textContent).join(' ')), shown=()=>A.evaluate(()=>[...document.querySelectorAll('#emotes img')].every(i=>i.complete&&i.naturalWidth>0&&i.offsetWidth>30));
await A.tap('#feel'); await A.waitForTimeout(300); ok.slow=await look(); await A.screenshot({path:'../face-slow.png'}); if(/img/.test(ok.slow)||ok.slow.split(' ').filter(Boolean).length!==17)err.push('slow line: '+ok.slow);
open(); await A.waitForTimeout(1500); ok.then=await look(); ok.drawn=await shown(); await A.screenshot({path:'../face-ready.png'}); if(ok.then!==Array(17).fill('img').join(' ')||!ok.drawn)err.push('pictures did not come: '+ok.then);
await A.tap('#emotes button:nth-child(3)'); await B.waitForTimeout(700); ok.sent=await B.locator('.react img').count(); if(ok.sent!==1)err.push('the other player saw no emote');
// two emotes right after each other: both must reach the table
await A.waitForTimeout(1500); let sent=0, refused=0; A.on('response',r=>{if(/\/emote$/.test(r.url()))r.ok()?sent++:refused++});
for(const n of [1,2]){await A.tap('#feel');await A.tap(`#emotes button:nth-child(${n})`)} await A.waitForTimeout(2200); ok.twice=[sent,refused]; if(sent!==2||refused)err.push('two quick emotes: '+ok.twice);
console.log('face',JSON.stringify(ok),err.filter(x=>!/resync/.test(x)));await b.close();process.exit();
