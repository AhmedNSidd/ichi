import http from 'node:http'; import {serve,mk,err,b} from './lib.mjs'; let srv=await serve({port:0}),down=false; const ok={};
// like the real web server in front: answers 502 while the game is away
const px=http.createServer((q,r)=>{const bad=()=>{if(!r.headersSent)r.writeHead(502);r.end()};if(down)return bad();const u=http.request({port:srv.port,path:q.url,method:q.method,headers:q.headers},x=>{r.writeHead(x.statusCode,x.headers);x.pipe(r);x.on('error',()=>r.destroy());x.on('close',()=>r.end())});u.on('error',bad);q.pipe(u);r.on('close',()=>u.destroy())});await new Promise(r=>px.listen(0,r));
const A=await mk('Ann',`http://127.0.0.1:${px.address().port}/`),B=await mk('Mia',A.url()); await A.tap('#start');await A.waitForTimeout(3500);
// 1: away for 7 seconds, the table is still there
down=true;for(const r of srv.rooms.values())for(const x of r.seats)for(const y of x.streams)y.end();await A.waitForTimeout(7000);ok.toast=await A.textContent('#toast');down=false;await A.waitForTimeout(3500);ok.backCards=await A.locator('.card.mine').count();ok.toastGone=!(await A.isVisible('#toast'));ok.sameTable=(await B.locator('.seat').count());
// 2: a restart: the table is gone
down=true;srv.stop();srv=await serve({port:0});await A.waitForTimeout(3000);down=false;await A.waitForTimeout(5000);ok.afterRestart=await A.evaluate(()=>[!document.getElementById('lobby').hidden,document.querySelectorAll('.chair:not(.add)').length].join());
console.log('down',JSON.stringify(ok),err);await b.close();process.exit();
