import {serve,mk,err,b} from './lib.mjs'; const srv=await serve({port:0}), base=`http://127.0.0.1:${srv.port}/`, ok={};
// the table is put up anew (another app was open) while eight cards are still on their way: none of them may land on the new table
const A=await mk('Ann',base),B=await mk('Mia',A.url()); await A.tap('#start');await A.waitForTimeout(3500);
const r=[...srv.rooms.values()].find(x=>x.table.length===2&&x.phase==='playing'),s=r.s; s.players[0].hand.splice(2); s.turn=0;s.pending=8;s.drawn=null;s.open=null; r.show([{t:'turn',p:0}]);
r.move(r.table[0].key,{t:'draw'}); await A.waitForTimeout(250);
await A.evaluate(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true})); r.show([{t:'turn',p:s.turn}]); await A.waitForTimeout(1800);
ok.has=s.players[0].hand.length; ok.shown=await A.locator('.card.mine').count(); if(ok.has!==ok.shown)err.push(`shows ${ok.shown} cards instead of ${ok.has}`);
console.log('stale',JSON.stringify(ok),err.filter(x=>!/resync/.test(x)));await b.close();process.exit();
