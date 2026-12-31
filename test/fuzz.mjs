// Thousands of random rounds with people who join, leave, vanish and come back, on a clock that runs by itself.
// node test/fuzz.mjs [rounds] [seed]
let now = 1e12, n = 0; const q = new Map();
globalThis.setTimeout = (f, ms = 0) => { q.set(++n, { at: now + Math.max(0, ms), f }); return n; };
globalThis.clearTimeout = (id) => { q.delete(id); }; Date.now = () => now;
const tick = (ms) => { const end = now + ms; for (;;) { let id = 0, best = null; for (const [i, t] of q) if (t.at <= end && (!best || t.at < best.at)) { best = t; id = i; } if (!best) break; q.delete(id); now = Math.max(now, best.at); best.f(); } now = end; };
const { Room, EMOTES, MAX } = await import('../src/room.js'); const { rng, playable, COLORS } = await import('../src/engine.js');
const GAMES = +process.argv[2] || 3000, seed0 = +process.argv[3] || 1, stats = { rounds: 0, over: 0, aborted: 0, kicked: 0, watched: 0, refused: {} }, bugs = new Map();
for (let g = 0; g < GAMES; g++) {
  q.clear(); const seed = seed0 + g, r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)], log = [];
  let room = new Room('f', { rand: rng(seed * 7) }); const people = Array.from({ length: 2 + Math.floor(r() * 7) }, (_, i) => ({ key: `key-${i}`.padEnd(24, 'x'), name: `P${i}`, off: null, view: null, who: null }));
  const bug = (m) => { if (!bugs.has(m)) bugs.set(m, `seed ${seed}: ${log.slice(-6).join(' > ')}`); };
  const heard = (p) => (m) => {
    if (m.view) { p.view = m.view; const v = m.view;
      if (v.players.some((x, i) => i && x.hand.some((c) => c !== 0))) bug('somebody saw a hand');
      if (v.watch && v.players[0].hand.length) bug('a watcher holds cards');
      for (const k of ['turn', 'open', 'winner']) if (v[k] !== null && !(v[k] >= 0 && v[k] < v.players.length)) bug(`${k} points at nobody`);
      if (v.guest && [v.turn, v.open, v.winner].includes(0)) bug('a guest got a turn');
      if (v.winner === null && v.players[v.turn]?.gone) bug('it is the turn of somebody who is out');
      if (!v.guest && v.players[0].id !== p.id) bug('player 0 is not you'); if (v.players[0].name !== p.name) bug('wrong name for yourself'); }
    if (m.t === 'ev') for (const e of m.ev) if ('p' in e && !(e.p >= 0 && e.p < m.view.players.length)) bug('event about nobody');
    if (m.me !== undefined) { p.who = m; p.id = m.me; }
  };
  const act = (what, f) => { log.push(what); try { f(); } catch (e) { const k = e.message; if (!(e.constructor === Error)) bug(`${what} crashed: ${e.stack.split('\n').slice(0, 3).join(' ')}`); stats.refused[k] = (stats.refused[k] || 0) + 1; } };
  let was = 'lobby', still = 0, seq = -1;
  for (let i = 0; i < 220; i++) {
    const p = pick(people), x = r(), seat = room.seat(p.key);
    if (x < 0.05) act(`${p.name} joins`, () => { room.join(p.key, p.name); p.off?.(); p.off = room.open(p.key, { send: heard(p) }); });
    else if (x < 0.065 && seat) act(`${p.name} leaves`, () => { room.leave(p.key); p.off = null; });
    else if (x < 0.095 && p.off) act(`${p.name} vanishes`, () => { p.off(); p.off = null; });
    else if (x < 0.13 && seat && !p.off) act(`${p.name} is back`, () => { p.off = room.open(p.key, { send: heard(p) }); });
    else if (x < 0.15 && seat) act('bot', () => room.bot(r() < 0.7, room.seats.find((y) => y.bot)?.id));
    else if (x < 0.2 && seat && p.off) act(`${p.name} deals`, () => room.deal(p.key));
    else if (x < 0.22 && seat) act('emote', () => room.emote(p.key, pick([...EMOTES, '🩴', '🩴', '🩴']), pick(room.seats)?.id));
    else if (x < 0.24 && seat) act('chat', () => room.say(p.key, 'hi'));
    else if (x < 0.27 && seat) act(`${p.name} calls or catches`, () => room.move(p.key, { t: pick(['call', 'catch']) }));
    else if (x < 0.29) { log.push('long wait'); tick(r() * 70000); }
    else if (x < 0.293) { log.push('update'); stats.updates = (stats.updates || 0) + 1; const d = JSON.parse(JSON.stringify(room.save())), back = people.filter((y) => y.off); room.close(); q.clear(); room = Room.load(d, { rand: rng(seed * 7 + i) }); if (JSON.stringify(room.save().s?.players) !== JSON.stringify(d.s?.players)) bug('an update changed the cards');
      tick(r() * 5000); for (const y of back) { y.off = null; if (r() < 0.9) act(`${y.name} reconnects`, () => { y.off = room.open(y.key, { send: heard(y) }); }); } }
    else if (x < 0.295) act('sweep', () => room.sweep(r() < 0.5 ? 1000 : 600000));
    else if (room.phase === 'playing' && x < 0.85) { const s = room.s, t = room.table[s.turn]; const owner = people.find((y) => y.key === t.key);
      if (owner?.off) act(`${t.name} plays`, () => { const c = playable(s, s.turn); room.move(t.key, c.length && r() < 0.9 ? { t: 'play', card: pick(c).id, color: pick(COLORS) } : s.drawn !== null ? { t: 'keep' } : { t: 'draw' }); }); tick(r() * 1500); }
    else tick(r() * 3000);
    const s = room.s;
    if (s && room.phase === 'playing') {
      const all = [...s.draw, ...s.discard, ...s.players.flatMap((y) => y.hand)]; if (all.length !== 108 || new Set(all.map((c) => c.id)).size !== 108) bug('cards got lost or doubled');
      if (s.players[s.turn].gone) bug('turn of somebody who is out'); if (s.players.filter((y) => !y.gone).length < 2) bug('playing alone');
      if (s.open !== null && s.players[s.open].hand.length !== 1) bug('can be caught without one card'); if (s.players.some((y) => !y.gone && !y.hand.length)) bug('empty hand but no winner');
      if (s.pending < 0) bug('negative stack'); if (s.players.length !== room.table.length) bug('table and round differ');
      if (room.anyone && !q.has(room.turnT) && !(room.free && (room.duo || room.here(room.table[s.turn])))) bug('nobody will ever move: the round is stuck');
      if (!room.table.some((y) => !y.bot && room.active(y))) bug('only computers play');
    }
    if (room.seats.filter((y) => !y.out).length > MAX) bug('too many seats');
    if (new Set(room.seats.map((y) => y.id)).size !== room.seats.length) bug('two seats with one number');
    if (room.phase !== was) { if (room.phase === 'playing') stats.rounds++; if (room.phase === 'over') stats.over++; if (was === 'playing' && room.phase === 'lobby') stats.aborted++; was = room.phase; }
    if (s) stats.watched += people.some((y) => y.off && y.view?.watch);
    for (const y of people) if (y.off && y.who && y.who.phase !== room.phase) bug(`${y.who.phase} on the screen, but really ${room.phase}`);
  }
  if (room.s) stats.kicked += room.s.players.filter((y) => y.gone).length;
  // Everybody who is left goes to sleep with the page open: the round has to end by itself.
  if (room.phase === 'playing' && room.anyone) { const t0 = now; for (let i = 0; i < 400 && room.phase === 'playing'; i++) tick(5000); if (room.phase === 'playing' && !room.free && room.table.filter((y) => !y.bot && room.active(y)).length > 1) bug('a sleeping table never ends'); }
  room.close();
}
console.log(JSON.stringify(stats)); for (const [m, at] of bugs) console.log('BUG', m, '|', at); if (!bugs.size) console.log('no bugs found'); process.exit(bugs.size ? 1 : 0);
