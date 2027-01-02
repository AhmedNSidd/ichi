import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, clean } from '../src/room.js';
import { rng, think } from '../src/engine.js';
import { serve } from '../server.js';
import { createHmac } from 'node:crypto';
import { person, reach, caption, startBot } from '../src/telegram.js';

const K = (i) => 'k'.repeat(20) + i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function sit(room, n) {
  return Array.from({ length: n }, (_, i) => {
    const me = { key: K(i), got: [] };
    room.join(me.key, 'P' + i);
    me.off = room.open(me.key, { send: (m) => me.got.push(structuredClone(m)) });
    return me;
  });
}

test('nobody is ever sent somebody else\'s cards', () => {
  const room = new Room('x', { rand: rng(3), k: 1 }), ps = sit(room, 4);
  room.deal(ps[0].key);
  for (let i = 0; i < 400 && room.phase === 'playing'; i++) {
    const p = room.s.turn;
    room.move(ps[p].key, think(room.s, p, room.rand));
    ps.forEach((me, j) => {
      const m = me.got.at(-1), msg = me.got.findLast((x) => x.t === 'ev');
      assert.ok(m);
      msg.view.players.slice(1).forEach((x) => assert.ok(x.hand.every((c) => c === 0)));
      assert.deepEqual(msg.view.players[0].hand, room.s.players[j].hand);
      msg.ev.filter((e) => e.t === 'draw' && e.p !== 0).forEach((e) => assert.ok(e.cards.every((c) => c === 0)));
      assert.equal(msg.view.draw, undefined); assert.equal(msg.view.discard.length, 1);
      if (msg.view.drawn !== null) assert.equal(msg.view.turn, 0);
    });
  }
  assert.equal(room.phase, 'over');
  room.close();
});

test('the last card can be caught for two seconds, also after the next player moved', async () => {
  const room = new Room('x', { rand: rng(5), k: 0.05 }), ps = sit(room, 3);
  room.deal(ps[0].key); room.showing = 0;
  const C = (id, c, v) => ({ id: 900 + id, c, v }), s = room.s;
  s.turn = 0; s.color = 'r'; s.discard = [C(0, 'r', '5')];
  s.players[0].hand = [C(1, 'r', '1'), C(2, 'g', '7')]; s.players[1].hand = [C(3, 'r', '2'), C(4, 'b', '1'), C(5, 'b', '2')];
  room.move(ps[0].key, { t: 'play', card: 901 }); room.move(ps[1].key, { t: 'play', card: 903 });
  assert.equal(s.open, 0);
  room.move(ps[2].key, { t: 'catch' });
  assert.equal(s.players[0].hand.length, 3); assert.equal(s.open, null);
  s.turn = 0; s.color = 'r'; s.players[0].hand = [C(6, 'r', '1'), C(7, 'g', '7')]; s.players[1].hand = [C(8, 'r', '2'), C(9, 'b', '1'), C(10, 'b', '2')];
  room.move(ps[0].key, { t: 'play', card: 906 }); room.move(ps[1].key, { t: 'play', card: 908 });
  await sleep(260);
  assert.equal(s.open, null); assert.throws(() => room.move(ps[2].key, { t: 'catch' }));
  room.close();
});

test('someone who leaves is out of the round, and can come back to watch', () => {
  const room = new Room('x', { rand: rng(8), k: 0.01 }), ps = sit(room, 3);
  room.deal(ps[0].key); const s = room.s, all = () => s.players.reduce((n, p) => n + p.hand.length, s.draw.length + s.discard.length), n = all();
  s.turn = 1; s.pending = 4; room.leave(ps[1].key);
  assert.equal(s.players[1].hand.length, 0); assert.equal(all(), n); assert.equal(s.turn, 2); assert.equal(s.pending, 0); assert.equal(room.phase, 'playing');
  s.color = 'r'; s.players[2].hand = [{ id: 900, c: 'r', v: '1' }, { id: 901, c: 'r', v: '2' }, { id: 902, c: 'r', v: '3' }]; room.move(ps[2].key, { t: 'play', card: 900 }); assert.equal(s.turn, 0);
  room.join(ps[1].key, 'P1'); const got = []; room.open(ps[1].key, { send: (m) => got.push(m) });
  assert.equal(room.seats.length, 3); assert.equal(got[0].view.watch, true); assert.equal(got[0].view.guest, false); assert.equal(got[0].seats[1].watch, true);
  room.leave(ps[2].key); assert.equal(room.phase, 'over'); assert.equal(room.last.name, 'P0'); room.close(); // one left: that one wins
});

test('a round with only computers left is over', () => {
  const room = new Room('x', { rand: rng(8), k: 0.01 }), ps = sit(room, 1); room.bot(true); room.bot(true); room.deal(ps[0].key);
  const got = [], key = 'w'.repeat(24); room.join(key, 'W'); room.open(key, { send: (m) => got.push(m) });
  room.leave(ps[0].key); assert.equal(room.phase, 'lobby'); assert.equal(got.at(-1).phase, 'lobby'); room.deal(key); assert.equal(room.phase, 'playing'); room.close();
});

test('missed turns are played for you, faster after the first, and the fourth in a row puts you out', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.004 }), ps = sit(room, 3), late = []; room.open(ps[1].key, { send: (m) => m.t === 'late' && late.push(m.last) }); room.deal(ps[0].key); const s = room.s, seat = room.table[1];
  const quiet = () => { s.turn = 1; s.pending = 0; s.drawn = null; s.open = null; s.color = 'r'; s.players[1].hand = [{ id: 910, c: 'b', v: '8' }, { id: 911, c: 'y', v: '7' }, { id: 912, c: 'g', v: '6' }]; s.discard.push({ id: 913, c: 'r', v: '1' }); room.showing = room.since = room.began = Date.now(); room.schedule(); };
  quiet(); await sleep(80); assert.equal(s.turn, 1, 'still time to think'); await sleep(75); assert.equal(seat.missed, 1);
  for (const n of [2, 3]) { quiet(); assert.ok(room.view(seat).left <= 40); assert.equal(room.view(seat).last, false); await sleep(75); assert.equal(seat.missed, n); assert.equal(s.players[1].gone, undefined); assert.notEqual(s.turn, 1); }
  assert.deepEqual(late, [false, false, true]);
  quiet(); assert.equal(room.view(seat).last, true); assert.equal(room.view(room.table[0]).last, false);
  await sleep(75); assert.equal(s.players[1].gone, 'slow'); assert.equal(room.phase, 'playing'); assert.notEqual(s.turn, 1);
  room.close();
});

test('between two people there is no clock, on the page or away, also with computers or somebody watching', async () => {
  for (const extra of ['', 'bot', 'guest']) {
    const room = new Room('x', { rand: rng(8), k: 0.0005 }), ps = sit(room, 2); if (extra === 'bot') room.bot(true); room.deal(ps[0].key); const s = room.s, seat = room.table[1];
    if (extra === 'guest') { room.join('w'.repeat(24), 'W'); room.open('w'.repeat(24), { send() {} }); }
    s.turn = 1; s.pending = 0; s.drawn = null; s.open = null; room.showing = room.since = room.began = Date.now() - 9e6; room.schedule();
    const still = async () => { await sleep(100); assert.equal(s.turn, 1); assert.equal(s.players[1].gone, undefined); assert.ok(!seat.missed); assert.equal(room.view(seat).left, Infinity); assert.equal(room.view(seat).last, false); };
    await still(); ps[1].off(); await still(); room.open(ps[1].key, { send() {} }); await still(); room.move(ps[1].key, { t: 'draw' }); room.close();
  }
});

test('two people who are both away find their round as it was, also when somebody watched meanwhile', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.0005 }), ps = sit(room, 2), key = 'w'.repeat(24); room.deal(ps[0].key); room.join(key, 'W'); room.open(key, { send() {} });
  const before = JSON.stringify(room.s); ps[0].off(); ps[1].off(); await sleep(200); assert.equal(room.phase, 'playing'); assert.equal(JSON.stringify(room.s), before);
  room.leave(key); assert.equal(room.phase, 'playing'); room.open(ps[0].key, { send() {} }); assert.equal(JSON.stringify(room.s), before); room.close();
});

test('the clock stops as soon as only two people are left in the round', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.001 }), ps = sit(room, 3); room.deal(ps[0].key); const s = room.s; s.turn = 1; room.showing = room.since = room.began = Date.now(); room.schedule(); assert.ok(room.view(room.table[1]).left <= 30);
  room.leave(ps[2].key); assert.equal(ps[1].got.filter((m) => m.view).at(-1).view.left, Infinity); await sleep(120); assert.equal(s.turn, 1); assert.equal(room.phase, 'playing'); room.close();
});

test('a closed page gets less time when more than two play', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.004 }), ps = sit(room, 3); room.deal(ps[0].key); const s = room.s, seat = room.table[1];
  const left = (missed) => { seat.streams.clear(); seat.missed = missed; s.turn = 1; s.pending = 0; s.drawn = null; room.showing = room.since = room.began = seat.since = Date.now(); return room.view(seat).left; };
  assert.ok(Math.abs(left(0) - 60) <= 3); assert.equal(room.final(seat), false); assert.ok(Math.abs(left(1) - 20) <= 3); assert.equal(room.final(seat), false); assert.ok(Math.abs(left(3) - 20) <= 3); assert.equal(room.final(seat), true);
  room.schedule(); await sleep(60); assert.equal(s.players[1].gone, 'away'); room.close();
});

test('one move of your own and you are back in', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.004 }), ps = sit(room, 3); room.deal(ps[0].key); const s = room.s;
  room.table[1].missed = 1; s.turn = 1; s.pending = 0; s.drawn = null; room.move(ps[1].key, { t: 'draw' }); assert.equal(room.table[1].missed, 0); room.close();
});

test('alone against computers nobody is thrown out', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.002 }), ps = sit(room, 1); room.bot(true); room.deal(ps[0].key); room.table[0].missed = 1; room.s.turn = 0; room.showing = room.since = room.began = Date.now(); room.schedule();
  await sleep(60); assert.equal(room.s?.players[0].gone, undefined); room.close();
});

test('against computers only there is no clock, also when somebody watches', async () => {
  const room = new Room('x', { rand: rng(8), k: 0.002 }), ps = sit(room, 1); room.bot(true); room.deal(ps[0].key); const s = room.s;
  s.turn = 0; s.pending = 0; s.drawn = null; s.open = null; room.showing = room.since = room.began = Date.now(); room.schedule(); const n = room.seq; await sleep(100); assert.equal(room.seq, n);
  room.join('w'.repeat(24), 'W'); room.open('w'.repeat(24), { send() {} }); await sleep(100); assert.equal(s.turn, 0); assert.equal(room.view(room.table[0]).left, Infinity); room.close();
});

test('moves, chat and emotes are checked', () => {
  const room = new Room('x', { rand: rng(1) }), [a, b] = sit(room, 2);
  assert.throws(() => room.move(a.key, { t: 'draw' })); room.deal(a.key);
  const other = room.s.turn === 0 ? b : a;
  assert.throws(() => room.move(other.key, { t: 'draw' })); assert.throws(() => room.move('nobody', { t: 'draw' })); assert.throws(() => room.deal(a.key));
  room.say(a.key, '  hi \n there '); assert.equal(room.chat[0].text, 'hi there'); assert.throws(() => room.say(a.key, '   '));
  for (let i = 0; i < 5; i++) room.say(a.key, 'x'); assert.throws(() => room.say(a.key, 'x'), /too fast/);
  room.emote(b.key, '😂'); assert.throws(() => room.emote(b.key, '😂'), /too fast/); assert.throws(() => room.emote(a.key, '<b>'));
  assert.throws(() => room.emote(a.key, '🩴'), /nobody there/); assert.throws(() => room.emote(a.key, '🩴', room.seats[0].id), /nobody there/); assert.throws(() => room.emote(a.key, '🩴', 999), /nobody there/); assert.equal(b.got.at(-1).e, '😂'); room.emote(a.key, '🩴', room.seats[1].id);
  assert.deepEqual([b.got.at(-1).e, b.got.at(-1).id, b.got.at(-1).to], ['🩴', room.seats[0].id, room.seats[1].id]); assert.equal(clean('a\u202eb', 9), 'a b');
  assert.throws(() => { for (let i = 2; i < 9; i++) room.join(K(i), 'n'); }, /full/);
  room.close();
});

test('the others hear that somebody is typing, not too often, and never the words', () => {
  const room = new Room('x', { rand: rng(8), k: 0.01 }), ps = sit(room, 3), heard = (i) => ps[i].got.filter((m) => m.t === 'typing');
  room.typing(ps[1].key); room.typing(ps[1].key); assert.deepEqual(heard(0), [{ t: 'typing', id: 2 }]); assert.equal(heard(1).length, 0); assert.equal(heard(2).length, 1); assert.throws(() => room.typing('nobody'.repeat(4))); room.close();
});

test('a message that is sent again after a bad line stands there once', () => {
  const room = new Room('x', { rand: rng(8) }), ps = sit(room, 2); room.say(ps[0].key, 'hi', 'a1'); room.say(ps[0].key, 'hi', 'a1'); room.say(ps[1].key, 'hi', 'a1'); room.say(ps[0].key, 'hi', 'a2'); room.say(ps[0].key, 'hi'); room.say(ps[0].key, 'hi');
  assert.equal(room.chat.length, 5); assert.equal(ps[1].got.filter((m) => m.t === 'chat').length, 5); room.close();
});

test('a move that is sent again after a bad line counts once', () => {
  const room = new Room('x', { rand: rng(8) }), ps = sit(room, 2); room.deal(ps[0].key); const s = room.s; s.turn = 0; s.color = 'r'; s.pending = 0; s.drawn = null; s.discard.push({ id: 950, c: 'r', v: '1' }); s.players[0].hand = ['5', '6', '7', '8'].map((v, i) => ({ id: 951 + i, c: 'r', v }));
  room.move(ps[0].key, { t: 'play', card: 951 }, 'm1'); const n = room.seq; room.move(ps[0].key, { t: 'play', card: 951 }, 'm1'); assert.equal(room.seq, n); assert.equal(s.players[0].hand.length, 3);
  s.turn = 0; room.move(ps[0].key, { t: 'play', card: 951 }, 'm1'); assert.equal(s.turn, 0); assert.throws(() => room.move(ps[0].key, { t: 'play', card: 951 }, 'm2')); room.move(ps[0].key, { t: 'play', card: 952 }, 'm2'); assert.equal(s.players[0].hand.length, 2); room.close();
});

test('the server: seven people play whole rounds over HTTP', async () => {
  const srv = await serve({ port: 0, k: 0.002, page: 'page' }), base = `http://127.0.0.1:${srv.port}/`;
  const post = (p, b) => fetch(base + 'api/' + p, { method: 'POST', body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const { code } = await post('new', {});
  assert.equal((await fetch(base + `api/${code}/live?key=${K(1)}`)).status, 403);
  assert.equal((await post(code + '/constructor', { key: K(1) })).status, 404);
  assert.equal((await post(code + '/chat', { key: K(1), text: 'x'.repeat(3000) })).status, 400);
  let overs = 0;
  const stop = new AbortController();
  const people = await Promise.all(Array.from({ length: 7 }, async (_, i) => {
    await post(code + '/join', { key: K(i), name: 'P' + i });
    const r = await fetch(base + `api/${code}/live?key=${K(i)}`, { signal: stop.signal });
    (async () => {
      let buf = ''; const dec = new TextDecoder();
      for await (const c of r.body) {
        buf += dec.decode(c, { stream: true }); let at;
        while ((at = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, at); buf = buf.slice(at + 2); if (!line.startsWith('data:')) continue;
          const m = JSON.parse(line.slice(5)); if (!m.view) continue;
          if (m.view.winner !== null) { overs += m.view.winner === 0; continue; }
          if (m.view.turn === 0) post(code + '/move', { key: K(i), a: think({ ...m.view }, 0) });
        }
      }
    })().catch(() => {});
  }));
  assert.equal(people.length, 7);
  for (let round = 1; round <= 3; round++) {
    for (let i = 0; i < (round === 1 ? 1 : 7); i++) assert.equal((await post(code + '/deal', { key: K(i) })).ok, true);
    for (let i = 0; i < 400 && overs < round; i++) await sleep(25);
    assert.equal(overs, round);
  }
  stop.abort(); srv.stop();
});

test('one address cannot open endless tables', async () => {
  const srv = await serve({ port: 0, page: 'page' }), open = (ip) => fetch(`http://127.0.0.1:${srv.port}/api/new`, { method: 'POST', headers: { 'x-real-ip': ip } }).then((r) => r.status);
  for (let i = 0; i < 20; i++) assert.equal(await open('1.1.1.1'), 200);
  assert.equal(await open('1.1.1.1'), 429); assert.equal(await open('2.2.2.2'), 200);
  srv.stop();
});

const sign = (user, token, at = Date.now() / 1000 | 0) => {
  const q = new URLSearchParams({ auth_date: at, query_id: 'a', user: JSON.stringify(user) }), h = (k, x) => createHmac('sha256', k).update(x).digest();
  q.set('hash', h(h('WebAppData', token), [...q].map(([k, v]) => `${k}=${v}`).sort().join('\n')).toString('hex'));
  return q.toString();
};
test('only people signed by Telegram get in as themselves', async () => {
  const u = { id: 7, first_name: 'Kenji', photo_url: 'https://t.me/i/userpic/320/abc.svg' }, good = sign(u, 'T');
  assert.equal(person(good, 'T').name, 'Kenji'); assert.equal(person(good, 'T').key, person(sign(u, 'T'), 'T').key); assert.ok(person(good, 'T').pic);
  assert.throws(() => person(good.replace('Kenji', 'Ahmed'), 'T')); assert.throws(() => person(good, 'X')); assert.throws(() => person('', 'T')); assert.throws(() => person(sign(u, 'T', 1000), 'T'));
  assert.equal(person(sign({ ...u, photo_url: 'https://evil.example/x' }, 'T'), 'T').pic, null);
  const srv = await serve({ port: 0, page: 'page', token: 'T' }), post = (p, b) => fetch(`http://127.0.0.1:${srv.port}/api/${p}`, { method: 'POST', body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  assert.equal((await post('gabcdefghj/join', { key: K(1), name: 'x' })).status, 404); // a web guest cannot make chat tables
  const r = await post('gabcdefghj/join', { init: good }); assert.equal(r.status, 200); assert.equal(r.key, person(good, 'T').key);
  assert.equal(srv.rooms.get('gabcdefghj').seats[0].name, 'Kenji');
  await post('gabcdefghj/join', { key: K(1), name: 'x', pic: 'https://evil.example/x' }); assert.equal(srv.rooms.get('gabcdefghj').seats[1].pic, null);
  assert.equal((await post('gabcdefghk/join', { init: good + '0' })).status, 400); assert.equal(srv.rooms.size, 1);
  srv.stop();
});

test('a rematch waits for everybody, but not forever, and not for people who left', async () => {
  const room = new Room('x', { rand: rng(4), k: 0.004 }), ps = sit(room, 4), end = () => { room.close(); room.phase = 'over'; room.table.forEach((x) => { x.out = false; }); };
  room.deal(ps[0].key); end();
  room.deal(ps[0].key); room.deal(ps[1].key); room.deal(ps[2].key); assert.equal(room.phase, 'over');
  assert.deepEqual(ps[3].got.at(-1).seats.map((x) => x.ready), [true, true, true, false]);
  room.deal(ps[3].key); assert.equal(room.phase, 'playing'); assert.equal(room.table.length, 4); end();
  room.deal(ps[0].key); room.deal(ps[1].key); room.deal(ps[2].key); room.leave(ps[3].key); // the last one leaves instead
  assert.equal(room.phase, 'playing'); assert.equal(room.table.length, 3); end();
  room.deal(ps[0].key); room.deal(ps[1].key); await sleep(170); // the third is asleep
  assert.equal(room.phase, 'playing'); assert.equal(room.table.length, 2); assert.equal(ps[2].got.at(-1).seated, false); end();
  room.deal(ps[0].key); await sleep(170); // nobody else wants to
  assert.equal(room.phase, 'over'); assert.deepEqual(room.seats.filter((x) => x.ready).map((x) => x.key), [ps[0].key]); // still willing
  room.close();
});

test('the bot tries again when the line to Telegram breaks', async () => {
  const flaky = (code, bad) => { let n = 0; const f = async () => { if (n++ < bad) throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); return n; }; f.n = () => n; return f; };
  assert.equal(await reach('', {}, 3, flaky('ETIMEDOUT', 2)), 3); await assert.rejects(reach('', {}, 3, flaky('ETIMEDOUT', 3)));
  for (const cut of ['ECONNRESET', 'UND_ERR_SOCKET']) assert.equal(await reach('', {}, 3, flaky(cut, 1)), 2); // closed by the other side
  const odd = flaky('CERT_HAS_EXPIRED', 1); await assert.rejects(reach('', {}, 3, odd), /CERT_HAS_EXPIRED/); assert.equal(odd.n(), 1); // trying again would not help
});

test('Play brings you back to the table you are sitting at', async () => {
  const srv = await serve({ port: 0, page: 'page', token: 'T' }), post = (p, b) => fetch(`http://127.0.0.1:${srv.port}/api/${p}`, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
  const init = sign({ id: 9, first_name: 'Lea' }, 'T'), a = await post('new', { init }); assert.match(a.code, /^g/);
  await post(a.code + '/join', { init }); assert.equal((await post('new', { init })).code, a.code);
  assert.notEqual((await post('new', { init: sign({ id: 10, first_name: 'Sam' }, 'T') })).code, a.code);
  assert.match((await post('new', { init: init + '0' })).error, /sign in/);
  await post(a.code + '/leave', { key: person(init, 'T').key }); assert.notEqual((await post('new', { init })).code, a.code);
  const w = await post('new', { key: K(3) }); await post(w.code + '/join', { key: K(3), name: 'W' }); assert.equal((await post('new', { key: K(3) })).code, w.code);
  srv.stop();
});

test('the message in the chat tells what is going on at the table', () => {
  const room = new Room('gabcdefghj', { rand: rng(2) }), seen = []; room.onchange = (r) => seen.push(caption('Zoë <3', r));
  assert.deepEqual(caption('Zoë <3', null), { text: '<b>Zoë &lt;3 started a game of Ichi!</b>\nWho’s in?', button: 'Join the table' });
  const ps = sit(room, 2); assert.match(seen.at(-1).text, /At the table: <b>P0<\/b>, <b>P1<\/b>/);
  room.deal(ps[0].key); assert.match(seen.at(-1).text, /is on!<\/b>\n<b>P0<\/b>, <b>P1<\/b>/); assert.equal(seen.at(-1).button, 'Join the next round');
  const s = room.s, w = s.turn; s.color = 'r'; s.pending = 0; s.players[w].hand = [{ id: 900, c: 'r', v: '1' }]; room.move(ps[w].key, { t: 'play', card: 900 });
  assert.match(seen.at(-1).text, new RegExp(`🏆 <b>P${w}</b> won the game!\\n\\n<b>Scoreboard</b>\\n1. P${w} – <b>1</b> win\\n2. P${1 - w} – <b>0</b> wins`));
  ps.forEach((p) => p.off()); assert.match(caption('x', room).text, /won the game!/); room.close();
});

test('whoever leaves after the round and comes back has the same chair and wins, and stands on the scoreboard once', () => {
  for (const way of ['left', 'away', 'early']) {
    const room = new Room('t', { rand: rng(3) }), ps = sit(room, 3); room.deal(ps[0].key);
    const loser = ps[(room.s.turn + 1) % 3]; if (way === 'early') room.leave(loser.key);
    const s = room.s, w = s.turn; s.color = 'r'; s.pending = 0; s.players[w].hand = [{ id: 900, c: 'r', v: '1' }]; room.move(ps[w].key, { t: 'play', card: 900 }); assert.equal(room.phase, 'over');
    for (const p of way === 'early' ? [ps[w]] : [ps[w], loser]) { if (way === 'away') { p.off(); room.seat(p.key).since = 0; room.sweep(); } else room.leave(p.key); assert.equal(room.seat(p.key), undefined); }
    for (const p of [ps[w], loser]) { room.join(p.key, 'Back'); room.open(p.key, { send() {} }); }
    assert.equal(room.seats.length, 3); assert.equal(new Set(room.seats.map((x) => x.id)).size, 3); assert.equal(room.seat(ps[w].key).wins, 1);
    assert.equal(caption('x', room).text.match(/^\d\. /gm).length, 3, way);
    for (const p of ps) room.deal(p.key); assert.equal(room.phase, 'playing'); assert.equal(room.table.length, 3); room.close();
  }
});

test('whoever pressed Rematch stays ready until somebody else does', async () => {
  const room = new Room('t', { k: 0.004, rand: rng(3) }), ps = sit(room, 2); room.deal(ps[0].key);
  const s = room.s, w = s.turn; s.color = 'r'; s.pending = 0; s.players[w].hand = [{ id: 900, c: 'r', v: '1' }]; room.move(ps[w].key, { t: 'play', card: 900 });
  room.deal(ps[0].key); await new Promise((r) => setTimeout(r, 200));
  assert.equal(room.phase, 'over'); assert.equal(room.seat(ps[0].key).ready, true); assert.equal(room.who(room.seat(ps[0].key)).starts, null);
  room.deal(ps[1].key); assert.equal(room.phase, 'playing'); room.close();
});

test('whoever comes during a round can watch it, without seeing any cards, and plays the next one', () => {
  const room = new Room('w', { rand: rng(6) }), ps = sit(room, 2); room.deal(ps[0].key);
  const got = [], key = 'k'.repeat(24); room.join(key, 'Late'); const off = room.open(key, { send: (m) => got.push(m) });
  const v = got[0].view, s = room.s; assert.equal(v.watch, true); assert.equal(got[0].seated, false);
  assert.deepEqual(v.players.map((p) => p.name), ['Late', 'P0', 'P1']); assert.equal(v.turn, s.turn + 1); assert.deepEqual(v.players[0].hand, []);
  s.drawn = null; s.pending = 0; s.color = 'r'; s.players[s.turn].hand = [{ id: 901, c: 'b', v: '1' }, { id: 902, c: 'g', v: '1' }, { id: 903, c: 'y', v: '3' }]; s.discard.push({ id: 904, c: 'r', v: '9' });
  const w = s.turn; room.move(ps[w].key, { t: 'draw' });
  const ev = got.filter((m) => m.t === 'ev').at(-1); assert.equal(ev.ev[0].p, w + 1); assert.deepEqual(ev.ev[0].cards, [0]); assert.equal(ev.view.drawn, null);
  assert.ok(got.every((m) => !m.view || m.view.players.every((p) => p.hand.every((c) => c === 0))), 'no hand is ever sent to somebody who watches');
  assert.throws(() => room.move(key, { t: 'draw' }), /no round/); assert.throws(() => room.move(key, { t: 'catch' }), /no round/);
  s.turn = w; s.drawn = null; s.color = 'r'; s.players[w].hand = [{ id: 905, c: 'r', v: '2' }]; room.move(ps[w].key, { t: 'play', card: 905 });
  assert.equal(got.filter((m) => m.t === 'ev').at(-1).view.winner, w + 1);
  room.deal(ps[0].key); room.deal(ps[1].key); assert.equal(room.phase, 'over'); room.deal(key); assert.equal(room.phase, 'playing'); assert.equal(room.table.length, 3);
  const mine = got.filter((m) => m.t === 'deal').at(-1).view; assert.equal(mine.watch, false); assert.equal(mine.players[0].hand.length, 7); assert.ok(mine.players[0].hand[0].id >= 0);
  off(); room.close();
});

test('in a group /ichi and /play start a game, and other games are left alone', async () => {
  const { startBot } = await import('../src/telegram.js'), real = globalThis.fetch, calls = []; let news = [];
  globalThis.fetch = async (url, o) => { const m = url.split('/').pop(), b = JSON.parse(o.body); calls.push([m, b]); if (m === 'getUpdates') { const r = news; news = []; if (!r.length) await sleep(20); return { json: async () => ({ ok: true, result: r }) }; } return { json: async () => ({ ok: true, result: m === 'getMe' ? { username: 'testbot' } : { message_id: 7 } }) }; };
  try {
    const bot = startBot({ token: 't', page: 'https://x/', log() {} }), say = async (text) => { calls.length = 0; news = [{ update_id: 1, message: { text, chat: { id: -5, type: 'group' }, from: { first_name: 'Ann' } } }]; await sleep(90); return calls.filter((c) => c[0] === 'sendMessage').length; };
    await sleep(60); assert.deepEqual(calls.find((c) => c[0] === 'setMyCommands')[1].commands.map((c) => c.command), ['ichi']);
    for (const t of ['/ichi', '/Ichi', '/ichi@testbot', '/play', '/play@testbot', '/start@testbot play']) assert.equal(await say(t), 1, t);
    for (const t of ['/ludo', '/ichi@otherbot', '/play@otherbot', 'ichi', '/start', '/rules']) assert.equal(await say(t), 0, t);
    await bot.stop();
  } finally { globalThis.fetch = real; }
});
test('a table for one friend: the bot offers it, and the message in the private chat is kept up to date', async () => {
  const { startBot } = await import('../src/telegram.js'), real = globalThis.fetch, calls = []; let news = [];
  globalThis.fetch = async (url, o) => { const m = url.split('/').pop(), b = JSON.parse(o.body); calls.push([m, b]); if (m === 'getUpdates') { const r = news; news = []; if (!r.length) await sleep(20); return { json: async () => ({ ok: true, result: r }) }; } return { json: async () => ({ ok: true, result: m === 'getMe' ? { username: 'testbot' } : { message_id: 7 } }) }; };
  let bot, room; const from = { id: 5, first_name: 'Ann' }, tell = async (u) => { calls.length = 0; news = [{ update_id: 1, ...u }]; await sleep(90); }, got = (m) => calls.find((c) => c[0] === m)?.[1];
  try {
    bot = startBot({ token: 't', page: 'https://x/', log() {} }); await sleep(60);
    for (const text of ['/start', '/play', '/ichi']) { await tell({ message: { text, chat: { id: 5, type: 'private' }, from } }); const rows = got('sendMessage').reply_markup.inline_keyboard; assert.deepEqual(rows.map((r) => r[0].text), ['Play against the computer', 'Play with a friend', 'Play in a group']); assert.equal(rows[0][0].web_app.url, 'https://x/?computer'); assert.equal(rows[2][0].url, 'https://t.me/testbot?startgroup=play'); assert.deepEqual(rows[1][0].switch_inline_query_chosen_chat, { query: '', allow_user_chats: true }); }
    await tell({ inline_query: { id: 'q', from, query: '' } }); const [card] = got('answerInlineQuery').results; assert.equal(card.reply_markup.inline_keyboard[0][0].url, 'https://t.me/testbot?startapp=' + card.id);
    await tell({ chosen_inline_result: { result_id: card.id, from, inline_message_id: 'inl' } }); assert.equal(bot.where(card.id), '', 'not counted as a group');
    room = new Room(card.id, { k: 0.01 }); room.onchange = bot.changed; calls.length = 0; sit(room, 2); await sleep(1500);
    const e = got('editMessageText'); assert.equal(e.inline_message_id, 'inl'); assert.match(e.text, /At the table: .*, /);
  } finally { room?.close(); await bot?.stop(); globalThis.fetch = real; }
});
test('somebody typing after @the-bot does not push out the messages of groups that are playing', async () => {
  const { startBot } = await import('../src/telegram.js'), real = globalThis.fetch, calls = []; let news = [];
  globalThis.fetch = async (url, o) => { const m = url.split('/').pop(), b = JSON.parse(o.body); calls.push([m, b]); if (m === 'getUpdates') { const r = news; news = []; if (!r.length) await sleep(20); return { json: async () => ({ ok: true, result: r }) }; } return { json: async () => ({ ok: true, result: m === 'getMe' ? { username: 'testbot' } : { message_id: 7 } }) }; };
  let bot, room; const from = { id: 5, first_name: 'Ann' };
  try {
    bot = startBot({ token: 't', page: 'https://x/', log() {} }); await sleep(60);
    news = [{ update_id: 1, message: { text: '/ichi', chat: { id: -9, type: 'group' }, from } }]; await sleep(90);
    const code = calls.find((c) => c[0] === 'sendMessage')[1].reply_markup.inline_keyboard[0][0].url.split('startapp=')[1];
    room = new Room(code, { k: 0.01 }); room.onchange = bot.changed; sit(room, 2);
    news = Array.from({ length: 700 }, (_, i) => ({ update_id: 2 + i, inline_query: { id: 'q' + i, from, query: 'x'.repeat(i % 9) } }));
    for (let i = 0; i < 100 && calls.filter((c) => c[0] === 'answerInlineQuery').length < 700; i++) await sleep(50);
    assert.equal(calls.filter((c) => c[0] === 'answerInlineQuery').length, 700); assert.notEqual(bot.where(code), '', 'the group still has its table');
  } finally { room?.close(); await bot?.stop(); globalThis.fetch = real; }
});
test('/ichi leads to the table that is already on in the group', async () => {
  const { startBot } = await import('../src/telegram.js'), real = globalThis.fetch, calls = []; let news = [], sent = 0;
  globalThis.fetch = async (url, o) => { const m = url.split('/').pop(), b = JSON.parse(o.body); calls.push([m, b]); if (m === 'getUpdates') { const r = news; news = []; if (!r.length) await sleep(20); return { json: async () => ({ ok: true, result: r }) }; } return { json: async () => ({ ok: true, result: m === 'getMe' ? { username: 'testbot' } : { message_id: m === 'sendMessage' ? ++sent : 0 } }) }; };
  let bot; const rooms = [], table = (code, n) => { const r = new Room(code, { k: 0.01 }); r.onchange = bot.changed; rooms.push(r); return sit(r, n); };
  try {
    bot = startBot({ token: 't', page: 'https://x/', log() {} }); await sleep(60);
    const ichi = async (chat) => { calls.length = 0; news = [{ update_id: 1, message: { text: '/ichi', chat: { id: chat, type: 'group' }, from: { first_name: 'Ann' } } }]; await sleep(90); return calls.find((c) => c[0] === 'sendMessage')[1].reply_markup.inline_keyboard[0][0].url.split('=')[1]; };
    const a = await ichi(-5); assert.equal(await ichi(-5), a, 'two friends at the same moment'); assert.notEqual(await ichi(-6), a, 'another group');
    const two = table(a, 2); assert.equal(await ichi(-5), a, 'friends are waiting there');
    calls.length = 0; await sleep(1500); assert.deepEqual([...new Set(calls.filter((c) => c[0] === 'editMessageText').map((c) => c[1].message_id))], [1, 2, 4], 'every message about the table is kept up to date');
    rooms[0].deal(two[0].key); assert.equal(await ichi(-5), a, 'a round is going on');
    two.forEach((p) => p.off()); const b = await ichi(-5); assert.notEqual(b, a, 'everybody has gone');
    table(b, 7); assert.notEqual(await ichi(-5), b, 'no chair is free');
  } finally { rooms.forEach((r) => r.close()); await bot?.stop(); globalThis.fetch = real; }
});
test('after an update the message in the group is still kept up to date', async () => {
  const { startBot } = await import('../src/telegram.js'), real = globalThis.fetch, calls = []; let news = [];
  globalThis.fetch = async (url, o) => { const m = url.split('/').pop(), b = JSON.parse(o.body); calls.push([m, b]); if (m === 'getUpdates') { const r = news; news = []; if (!r.length) await sleep(20); return { json: async () => ({ ok: true, result: r }) }; } return { json: async () => ({ ok: true, result: m === 'getMe' ? { username: 'testbot' } : { message_id: 7 } }) }; };
  try {
    const one = startBot({ token: 't', page: 'https://x/', log() {} }); news = [{ update_id: 1, message: { text: '/play', chat: { id: -5, type: 'group' }, from: { first_name: 'Ann' } } }]; await sleep(120);
    const code = calls.find((c) => c[0] === 'sendMessage')[1].reply_markup.inline_keyboard[0][0].url.split('=')[1], saved = JSON.parse(JSON.stringify(one.save())); await one.stop(); calls.length = 0;
    const room = new Room(code, { k: 0.01 }), rooms = new Map([[code, room]]), two = startBot({ token: 't', page: 'https://x/', saved, rooms, log() {} }); room.onchange = two.changed;
    assert.match(two.where(code), /^[0-9a-f]{12}$/); assert.equal(two.where(code), one.where(code)); assert.equal(two.where('gnowhere22'), ''); // groups are told apart, also after an update, but not named
    await sleep(60); sit(room, 2); await sleep(1500); const edit = calls.find((c) => c[0] === 'editMessageText'); assert.equal(edit[1].message_id, 7); assert.equal(edit[1].chat_id, -5); assert.match(edit[1].text, /At the table/); room.close(); await two.stop();
  } finally { globalThis.fetch = real; }
});

test('a group that forbids link previews gets the message without the picture, and it stays that way', async () => {
  const real = globalThis.fetch, calls = [], queue = []; let id = 0;
  const allowed = { '-1': true, '-2': false }; // -3: the group does not say, and Telegram refuses the picture
  globalThis.fetch = async (url, o) => {
    const method = url.split('/').at(-1), b = JSON.parse(o.body), ok = (result) => ({ json: async () => ({ ok: true, result }) }); calls.push({ method, ...b });
    if (method === 'getMe') return ok({ username: 'b' });
    if (method === 'getUpdates') { await sleep(5); return ok(queue.splice(0).map((u) => ({ update_id: ++id, ...u }))); }
    if (method === 'getChat') return b.chat_id === -3 ? { json: async () => ({ ok: false, description: 'no' }) } : ok({ permissions: { can_add_web_page_previews: allowed[b.chat_id] } });
    if (method === 'sendMessage' && b.chat_id === -3 && b.link_preview_options.url) return { json: async () => ({ ok: false, description: 'Bad Request: CHAT_SEND_WEBPAGE_FORBIDDEN' }) };
    return ok({ message_id: ++id });
  };
  const bot = startBot({ token: 'T', page: 'https://x/', log() {} }), pic = (c) => !!c.link_preview_options.url, of = (m) => calls.filter((c) => c.method === m);
  try {
    for (const chat of [-1, -2, -3]) queue.push({ message: { text: '/ichi', chat: { id: chat, type: 'supergroup' }, from: { first_name: 'A' } } });
    for (const chat_type of ['private', 'supergroup', 'group', undefined]) queue.push({ inline_query: { id: String(chat_type), from: { first_name: 'A' }, chat_type } });
    await sleep(150);
    const sent = (chat) => of('sendMessage').filter((c) => c.chat_id === chat).map(pic);
    assert.deepEqual([sent(-1), sent(-2), sent(-3)], [[true], [false], [true, false]]);
    const offer = Object.fromEntries(of('answerInlineQuery').map((c) => [c.inline_query_id, c.results[0]]));
    assert.deepEqual(['private', 'supergroup', 'group', 'undefined'].map((k) => pic(offer[k].input_message_content)), [true, false, false, false]);
    for (const k of ['private', 'supergroup']) queue.push({ chosen_inline_result: { result_id: offer[k].id, from: { first_name: 'A' }, inline_message_id: k } });
    await sleep(60);
    const saved = JSON.parse(JSON.stringify(bot.save())); assert.equal(saved.find(([c]) => c === offer.supergroup.id)[1].refs[0].plain, true);
    for (const [code] of saved) { const r = new Room(code, {}); r.join(K(1), 'Zoe'); r.open(K(1), { send() {} }); bot.changed(r); r.close(); }
    await sleep(1500);
    const edits = of('editMessageText'), edit = (f) => edits.filter(f).map(pic); assert.ok(edits.every((c) => !('plain' in c)));
    assert.deepEqual([edit((c) => c.chat_id === -1), edit((c) => c.chat_id === -2), edit((c) => c.chat_id === -3)], [[true], [false], [false]]);
    assert.deepEqual([edit((c) => c.inline_message_id === 'private'), edit((c) => c.inline_message_id === 'supergroup')], [[true], [false]]);
  } finally { await bot.stop(); await sleep(20); globalThis.fetch = real; }
});
