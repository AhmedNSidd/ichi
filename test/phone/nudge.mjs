// The warnings before a turn is over: countdown, hop and knock at 15 and 5 seconds, "Play or you're out" on the last chance.
import {serve,mk,err,b} from './lib.mjs'; const srv=await serve({port:0}), base=`http://127.0.0.1:${srv.port}/`;
const find=(p)=>srv.rooms.get(new URL(p.url()).searchParams.get('t'));
const run=async(w,h)=>{ const ok={}, A=await mk('Ann',base,w,h), B=await mk('Mia',A.url(),w,h); await A.tap('#start'); await A.waitForTimeout(4200); const r=find(A), s=r.s;
 await B.evaluate(()=>{window.hops=0;const f=Element.prototype.animate;Element.prototype.animate=function(k,o){if(Array.isArray(k)&&k[1]?.transform==='translateY(-16px)')window.hops++;return f.call(this,k,o)}});
 const turn=(missed,used,cards)=>{s.turn=1;s.pending=0;s.drawn=null;s.open=null;s.color='r';s.players[1].called=false;if(cards)s.players[1].hand=s.players[1].hand.slice(0,cards);r.table[1].missed=missed;r.showing=r.since=r.began=Date.now()-used;r.show([{t:'turn',p:1}]);r.schedule()};
 const see=()=>B.evaluate(()=>{const w=document.getElementById('warn'),e=w.offsetWidth?w:document.getElementById('say'),r=e.getBoundingClientRect(),n=window.hops;window.hops=0;return [(e===w?'BANNER ':'')+e.textContent,'hopped '+n,r.left>=0&&r.right<=innerWidth?'fits':'CUT OFF'].join(' | ')});
 const cards=s.players[1].hand.length; turn(0,10000); await B.waitForTimeout(1200); ok.calm=await see();
 turn(0,14000); await B.waitForTimeout(2600); ok.at15=await see(); ok.sameTurn=(await B.waitForTimeout(1500),await see());
 turn(0,24000); await B.waitForTimeout(1800); ok.at5=await see();
 turn(1,0); await B.waitForTimeout(900); ok.second=await see();
 turn(2,0); await B.waitForTimeout(900); ok.last=await see(); await B.screenshot({path:`../nudge-${w}.png`});
 ok.other=await A.textContent('#say'); await B.tap('#talk button'); await B.waitForTimeout(700); ok.inChat=(await see())+' | '+await B.textContent('#chatturn'); await B.screenshot({path:`../nudge-chat-${w}.png`});
 await B.waitForFunction(()=>!document.getElementById('over').hidden,null,{timeout:14000}); await A.waitForTimeout(900); ok.end=[await A.textContent('#over p'),await B.textContent('#over p')].join(' | '); ok.bannerGone=await B.evaluate(()=>!document.getElementById('warn').offsetWidth); await A.screenshot({path:`../nudge-end-${w}.png`}); return ok; };
const short=async()=>{ // two cards left: the Ichi! button stands next to the warning (cards are taken away behind the phones' backs, so they resync)
 const A=await mk('Ann2',base,320,568), B=await mk('Mia2',A.url(),320,568); await A.tap('#start'); await A.waitForTimeout(4200); const r=find(A), s=r.s, p=s.players[1]; s.draw.push(...p.hand.splice(2)); s.color=p.hand[0].c==='w'?'r':p.hand[0].c; s.turn=1; s.pending=0; s.drawn=null; s.open=null; r.table[1].missed=2; r.showing=r.since=r.began=Date.now(); r.show([{t:'turn',p:1}]); r.schedule(); await B.waitForTimeout(1500);
 const o=await B.evaluate(()=>{const on=(q)=>[...document.querySelectorAll(q)].filter(e=>e.offsetWidth).map(e=>[e,e.getBoundingClientRect()]),act=on('#act > *, #warn'),talk=on('#talk button, #bar button');return [act.some(([,a])=>talk.some(([,b])=>a.left<b.right&&b.left<a.right))?'OVERLAP':'apart',...act.map(([e,r])=>`${e.id} ${Math.round(r.left)}-${Math.round(r.right)} ${e.textContent.trim()}`)]}); await B.screenshot({path:'../nudge-short.png'}); return o; };
const out=await Promise.all([run(390,715),run(320,568),short()].map(p=>p.catch(e=>err.push(e.message.slice(0,250))))); console.log('nudge',JSON.stringify(out,null,1),err.filter(e=>!/^(Ann2|Mia2) resync/.test(e))); await b.close(); process.exit();
