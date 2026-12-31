// Against computers only: no countdown, nobody plays for you. Also not when somebody watches.
import { serve, mk, err, b } from './lib.mjs'; const srv = await serve({ port: 0, k: 0.1 }), ok = {};
const A = await mk('Ann', `http://127.0.0.1:${srv.port}/`), url = A.url(); await A.tap('.chair.add'); await A.waitForTimeout(300); await A.tap('#start'); await A.waitForTimeout(3500);
const r = [...srv.rooms.values()][0], t0 = Date.now(); while (r.s.turn !== 0 && Date.now() - t0 < 5000) await A.waitForTimeout(100);
const n = r.seq; await A.waitForTimeout(7000); ok.stillMyTurn = r.s.turn === 0 && r.seq === n; ok.say = await A.textContent('#say');
const B = await mk('Mia', url); await A.waitForTimeout(500); ok.withWatcher = await A.textContent('#say'); await A.waitForTimeout(5000); ok.stillNoClock = r.s?.turn === 0 && !r.table[0].missed;
console.log('solo', JSON.stringify(ok), err); await b.close(); process.exit(err.length ? 1 : 0);
