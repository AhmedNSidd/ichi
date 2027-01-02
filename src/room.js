// One table of real people. Knows nothing about HTTP: a stream is anything with send(message).
import { newGame, apply, think, drop } from './engine.js';

export const EMOTES = ['😂', '😭', '🤬', '😳', '🤯', '😱', '😎', '😈', '🥱', '👏', '💀', '🤡', '🫠', '🫣', '🤪', '🥳', '🍿'], CHAPPAL = '🩴'; // the chappal is thrown at somebody
export const MAX = 7;
const CREW = ['Moss', 'Juno', 'Pip', 'Otis', 'Wren', 'Bo'];
// With three or more people nobody waits long: a missed turn is played for you, and the fourth one in a row (MISSES) puts you out of the round.
// [on the page, page closed], in ms. After a missed turn there is less time, so somebody who is away for a moment hardly holds up the others.
// Between two people there is no clock at all: take your time, close the page, come back.
const TURN = [30000, 15000], AGAIN = [10000, 5000], MISSES = 4, CATCH = 2000, REMATCH = 30000, GRACE = 15000;
// How long the players' screens need to show something, so that computer players do not run ahead of them.
const SHOWS = { play: 500, stack: 260, reverse: 380, skip: 420, shuffle: 460, call: 380, caught: 620, win: 900, out: 620 };
const lasts = (ev) => ev.reduce((n, e) => n + (e.t === 'draw' ? (e.cards.length > 1 ? e.cards.length * 105 + 260 : 190) : SHOWS[e.t] || 0), 0);
export const clean = (t, max) => String(t ?? '').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '').trim(); // never half an emoji
// Tables are saved before an update and go on after it. Raise this number when the shape of a saved table changes
// (what is in `s`, in a seat, or in `save`): then old tables are not taken over, and publish.sh waits until nobody plays.
export const SHAPE = 1;
const fail = (m) => { throw new Error(m); };

export class Room {
  constructor(code, { k = 1, rand = Math.random } = {}) { // k stretches or shrinks every wait, for the tests
    Object.assign(this, { code, k, rand, seats: [], table: [], s: null, phase: 'lobby', seq: 0, chat: [], ids: 0, lines: 0, last: null, turnT: null, againT: null, againAt: 0, openT: [], showing: 0, since: 0, began: 0, holdUntil: 0, idle: Date.now() });
  }
  here(seat) { return seat.bot || seat.streams.size > 0; }
  get anyone() { return this.seats.some((x) => !x.bot && x.streams.size); }
  seat(key) { return this.seats.find((x) => x.key && x.key === key); }
  need(key) { return this.seat(key) || fail('not at this table'); }

  join(key, name, pic = null) {
    name = clean(name, 16) || fail('name needed');
    const old = this.seat(key);
    if (old?.out && this.seats.filter((x) => !x.out).length >= MAX) fail('table is full'); // somebody took the chair
    if (old) { old.name = name; old.pic = pic; old.out = false; this.roster(); return old; }
    if (this.seats.filter((x) => !x.out).length >= MAX) fail('table is full');
    const back = this.table.find((x) => x.key && x.key === key); // left after the last round, which is still on the scoreboard: the same chair and wins, not a second one
    if (back) { Object.assign(back, { name, pic, ready: false, since: Date.now() }); back.out = false; this.seats.push(back); this.roster(); return back; }
    const seat = { key, id: ++this.ids, name, pic, wins: 0, streams: new Set(), out: false, since: Date.now(), said: [], felt: 0 };
    this.seats.push(seat); this.roster();
    return seat;
  }
  open(key, stream) {
    const seat = this.need(key), now = Date.now();
    if (seat.out && this.seats.filter((x) => !x.out).length >= MAX) fail('table is full');
    if (this.phase === 'playing') { // time to look around first
      if (!this.anyone) this.since = this.began = Math.max(this.since, now);
      else if (!this.here(seat) && this.table[this.s.turn] === seat) this.since = Math.max(this.since, now);
    }
    seat.out = false; seat.streams.add(stream);
    stream.send({ t: 'hello', code: this.code, seq: this.seq, chat: this.chat, view: this.view(seat), ...this.who(seat) });
    this.roster(); this.schedule();
    return () => { if (!seat.streams.delete(stream)) return; seat.since = this.idle = Date.now(); this.roster(); this.schedule(); this.gather(); };
  }
  leave(key) {
    const seat = this.need(key);
    const p = this.phase === 'playing' ? this.table.indexOf(seat) : -1;
    this.tell(seat, { t: 'bye' }); // the same person on another phone
    seat.streams.clear(); this.idle = Date.now();
    if (p >= 0) { seat.out = true; this.out(p, 'left'); } else this.seats = this.seats.filter((x) => x !== seat);
    this.roster(); this.schedule(); this.gather();
  }
  bot(add, id) {
    if (this.phase === 'playing') fail('a round is going on');
    if (add) {
      if (this.seats.length >= MAX) fail('table is full');
      this.seats.push({ bot: true, id: ++this.ids, name: CREW.find((n) => !this.seats.some((x) => x.name === n)) || 'Bo', wins: 0, streams: new Set() });
    } else this.seats = this.seats.filter((x) => !(x.bot && x.id === id));
    if (this.phase === 'over' && this.seats.some((x) => x.ready)) this.count(); // somebody is already waiting for a rematch
    this.roster();
  }
  // People who closed the page long ago lose their chair, but never in the middle of a round.
  sweep(ms = 600000) {
    if (this.phase === 'playing') return;
    const n = this.seats.length;
    this.seats = this.seats.filter((x) => this.here(x) || Date.now() - x.since < ms);
    if (this.seats.length !== n) this.roster();
  }

  // ---------- what each player is told ----------
  active(seat) { const p = this.table.indexOf(seat); return !!this.s && p >= 0 && !this.s.players[p].gone; }
  watches(seat) { return this.phase === 'playing' && !seat.bot && this.here(seat) && !this.active(seat); }
  who(seat) {
    return { phase: this.phase, starts: this.againT ? Math.max(0, this.againAt - Date.now()) : null, me: seat.id, seated: this.table.includes(seat), seats: this.seats.filter((x) => !x.out).map((x) => ({ id: x.id, name: x.name, pic: x.pic, bot: !!x.bot, here: this.here(x), ready: !!(x.bot || x.ready), wins: x.wins, watch: this.watches(x) })) };
  }
  // Everybody sees themselves as player 0, their own cards, and only the number of cards of the others.
  // Whoever came during a round watches: player 0 with an empty hand, and nobody's cards.
  seen(me) { const n = this.table.length; return (p) => (p === null ? null : me < 0 ? p + 1 : (p - me + n) % n); }
  view(seat) {
    const s = this.s, me = this.table.indexOf(seat), n = this.table.length, turn = this.seen(me);
    if (!s) return null;
    const one = (i, own) => { const p = s.players[i], x = this.table[i]; return { id: x.id, name: x.name, pic: x.pic, wins: x.wins, called: p.called, gone: p.gone || false, hand: own ? p.hand : p.hand.map(() => 0) }; };
    return {
      players: me < 0 ? [{ id: seat.id, name: seat.name, pic: seat.pic, wins: seat.wins, called: false, hand: [] }, ...this.table.map((_, i) => one(i, false))] : this.table.map((_, j) => one((me + j) % n, !j)),
      guest: me < 0, watch: me < 0 || !!s.players[me].gone,
      discard: s.discard.slice(-1), color: s.color, dir: s.dir, pending: s.pending,
      turn: turn(s.turn), open: turn(s.open), winner: turn(s.winner), drawn: s.turn === me ? s.drawn : null,
      left: Math.max(0, this.until() - Date.now()), // no limit arrives as null
      last: s.turn === me && s.winner === null && this.final(seat), // play now or be out

    };
  }
  tell(seat, m) { for (const x of seat.streams) x.send(m); }
  all(m) { for (const x of this.seats) this.tell(x, m); }
  roster() { this.onchange?.(this); for (const x of this.seats) this.tell(x, { t: 'who', ...this.who(x) }); }
  show(ev) {
    this.seq++;
    for (const seat of this.seats) {
      if (!seat.streams?.size) continue;
      const me = this.table.indexOf(seat), turn = this.seen(me);
      const turned = ev.map((e) => {
        const o = { ...e };
        if ('p' in o) o.p = turn(e.p);
        if ('by' in o) o.by = turn(e.by);
        if (e.t === 'draw' && e.p !== me) o.cards = e.cards.map(() => 0);
        return o;
      });
      this.tell(seat, { t: 'ev', seq: this.seq, ev: turned, view: this.view(seat) });
    }
  }

  // ---------- the round ----------
  deal(key) {
    const seat = this.need(key);
    if (this.phase === 'playing') fail('a round is going on');
    if (this.phase === 'lobby') return this.start(this.seats.filter((x) => !x.out && this.here(x)));
    // Rematch: starts when everybody pressed it. Whoever wandered off only holds it up for a while.
    if (this.seats.filter((x) => !x.out && this.here(x)).length < 2) fail('nobody to play with');
    seat.ready = true;
    this.count(); this.roster(); this.gather();
  }
  count() {
    if (this.againT) return;
    this.againAt = Date.now() + REMATCH * this.k; this.againT = setTimeout(() => { this.againT = null; this.gather(true); }, REMATCH * this.k);
  }
  gather(late = false) {
    if (this.phase !== 'over') return;
    const here = this.seats.filter((x) => !x.out && this.here(x)), people = here.filter((x) => !x.bot), ready = here.filter((x) => x.bot || x.ready);
    const willing = people.some((x) => x.ready);
    if (willing && ready.length > 1 && (late || ready.length === here.length)) return this.start(ready);
    // Nobody else is ready yet: whoever pressed Rematch stays ready, and it starts as soon as somebody joins in.
    if (late || !willing) { clearTimeout(this.againT); this.againT = null; if (!willing) for (const x of this.seats) x.ready = false; this.roster(); }
  }
  start(table) {
    if (table.length < 2) fail('nobody to play with');
    clearTimeout(this.againT); this.againT = null; for (const x of this.seats) { x.ready = false; x.missed = 0; }
    this.table = table;
    const first = table.indexOf(this.last);
    this.s = newGame({ players: table.map((x) => x.name), first: first < 0 ? Math.floor(this.rand() * table.length) : first, rand: this.rand });
    this.phase = 'playing'; this.wasFree = this.free; this.seq++; this.stopOpen();
    this.showing = Date.now() + (2100 + 7 * table.length * Math.max(24, 62 - table.length * 5)) * this.k;
    this.since = this.began = this.showing;
    for (const x of this.seats) this.tell(x, { t: 'deal', seq: this.seq, view: this.view(x) });
    this.roster(); this.schedule();
  }
  // `once`: like in say(). A move that is sent again because its answer got lost counts one time.
  move(key, a, once) {
    const seat = this.need(key), p = this.table.indexOf(seat); once = clean(once, 24);
    if (once && seat.did?.includes(once)) return;
    if (this.phase !== 'playing' || p < 0) fail('no round');
    if (!['play', 'draw', 'keep', 'call', 'catch'].includes(a.t)) fail('unknown move');
    this.act(p, { t: a.t, card: a.card, color: a.color }); seat.missed = 0;
    if (once) seat.did = [...(seat.did || []).slice(-9), once];
  }
  act(p, a) {
    const s = this.s, was = s.open, now = Date.now(), turnMove = !['call', 'catch'].includes(a.t);
    const hold = was !== null && now < this.holdUntil;
    this.done(apply(s, p, a, this.rand, hold), turnMove, was, hold);
  }
  done(ev, turnMove, was, hold) {
    const s = this.s, now = Date.now();
    this.showing = Math.max(this.showing, now) + lasts(ev) * this.k;
    if (turnMove) this.since = this.began = this.showing;
    if (s.winner !== null) {
      this.phase = 'over'; this.stopOpen(); clearTimeout(this.turnT);
      this.last = this.table[s.winner]; this.last.wins++;
      this.onround?.(this.code, this.table.filter((x) => !x.bot)); // for whoever counts rounds (src/numbers.js)
      this.show(ev);
      this.seats = this.seats.filter((x) => !x.out); this.roster();
      return;
    }
    if (s.open !== was) { this.stopOpen(); if (s.open !== null) this.opened(s.open); }
    else if (was !== null && hold) this.openT.push(setTimeout(() => { if (s.open === was && this.s === s) { s.open = null; this.show([]); } }, this.holdUntil - now));
    this.show(ev); this.schedule();
  }
  out(p, why) {
    const s = this.s, was = s.open, turn = s.turn === p;
    if (s.players[p].gone) return this.roster();
    const ev = drop(s, p, this.rand, why);
    if (this.table.some((x) => !x.bot && this.active(x))) { this.done(ev, turn, was, false); if (this.phase === 'playing') this.roster(); return; }
    // Only computers are left: nobody wants to see that to the end.
    clearTimeout(this.turnT); this.stopOpen(); this.phase = 'lobby'; this.s = null; this.table = []; this.seq++;
    this.seats = this.seats.filter((x) => !x.out); this.roster();
  }
  stopOpen() { this.openT.forEach(clearTimeout); this.openT = []; this.holdUntil = 0; }
  opened(who) {
    const s = this.s, wait = this.showing - Date.now(), k = this.k;
    this.holdUntil = this.showing + CATCH * k;
    const later = (ms, f) => this.openT.push(setTimeout(() => { if (this.s === s && s.open === who && s.winner === null) f(); }, wait + ms * k));
    const bots = this.table.map((x, i) => i).filter((i) => this.table[i].bot && i !== who);
    if (bots.length && this.rand() < 0.85) later(1700 + this.rand() * 1000, () => this.act(bots[Math.floor(this.rand() * bots.length)], { t: 'catch' }));
    if (this.table[who].bot) later(2300 + this.rand() * 900, () => this.act(who, { t: 'call' }));
  }
  // No more than two people left in the round, computers not counted.
  get duo() { return this.table.filter((x) => !x.bot && this.active(x)).length < 3; }
  // No clock: between two people, and at a bigger table when nobody is waiting.
  get free() { return this.duo || this.seats.filter((x) => !x.bot && this.here(x)).length < 2; }
  // Would missing this turn put them out of the round? Only if somebody is waiting for them.
  final(seat) { return !seat.bot && !this.duo && (seat.missed || 0) + 1 >= MISSES && this.seats.some((x) => x !== seat && !x.bot && this.here(x)); }
  // Until when the player whose turn it is may think.
  until() {
    const seat = this.table[this.s.turn], here = this.here(seat);
    if (!seat.bot && this.free && (here || this.duo)) return Infinity;
    const time = seat.missed ? AGAIN : TURN, k = this.k; // a connection that comes and goes cannot stretch a turn forever
    return Math.min(Math.max(this.since, here ? 0 : seat.since) + time[here ? 0 : 1] * k, this.began + (time[0] + GRACE) * k);
  }
  schedule() {
    clearTimeout(this.turnT);
    if (this.phase !== 'playing' || !this.anyone) return; // nobody is looking: the table waits
    if (this.free !== this.wasFree) { // somebody came to watch, or the last other person went: the clock starts or stops
      this.wasFree = this.free; if (!this.free) this.since = this.began = Math.max(this.since, Date.now());
      this.show([]);
    }
    const s = this.s, seat = this.table[s.turn], now = Date.now(), k = this.k, base = Math.max(0, this.showing - now);
    const wait = seat.bot ? base + (s.open !== null ? 3300 : 620 + this.rand() * 700) * k : Math.max(base, this.until() - now);
    if (wait === Infinity) return;
    this.turnT = setTimeout(() => {
      if (this.s !== s || this.phase !== 'playing') return;
      const p = s.turn, me = s.players[p];
      if (this.final(seat)) return this.out(p, this.here(seat) ? 'slow' : 'away');
      const go = () => {
        const a = think(s, p, this.rand);
        if (a.t === 'play' && me.hand.length === 2 && !me.called && this.rand() < 0.8) this.act(p, { t: 'call' });
        this.act(p, a);
      };
      if (!seat.bot) { seat.missed = (seat.missed || 0) + 1; this.tell(seat, { t: 'late', last: this.final(seat) }); }
      go();
      if (!seat.bot && this.s === s && s.winner === null && s.turn === p) go(); // it drew a card that fits: that is still the same turn
    }, wait);
  }

  // ---------- talking ----------
  emote(key, e, to) {
    const seat = this.need(key), now = Date.now();
    if (e === CHAPPAL) { const x = this.table.find((y) => y.id === to); if (this.phase !== 'playing' || !this.active(seat) || !x || x === seat || !this.active(x)) fail('nobody there'); } else if (!EMOTES.includes(e)) fail('unknown emote');
    if (now - seat.felt < 1200 * this.k) fail('too fast');
    seat.felt = now; this.all({ t: 'emote', id: seat.id, e, to: e === CHAPPAL ? to : undefined });
  }
  // `once` is a number the phone gives each message: on a bad line it sends one again without knowing that it had arrived.
  say(key, text, once) {
    const seat = this.need(key), now = Date.now(); once = clean(once, 24) || undefined;
    if (once && this.chat.some((m) => m.id === seat.id && m.once === once)) return;
    text = clean(text, 200) || fail('empty');
    seat.said = seat.said.filter((x) => now - x < 10000);
    if (seat.said.length >= 6) fail('too fast');
    seat.said.push(now);
    const m = { n: ++this.lines, id: seat.id, name: seat.name, text, at: now, once };
    this.chat.push(m); if (this.chat.length > 80) this.chat.shift();
    this.all({ t: 'chat', m });
  }
  typing(key) {
    const seat = this.need(key), now = Date.now(); if (now - seat.typed < 1000) return;
    seat.typed = now; for (const x of this.seats) if (x !== seat && !x.bot) this.tell(x, { t: 'typing', id: seat.id });
  }
  save() {
    const all = [...new Set([...this.seats, ...this.table])], at = (x) => all.indexOf(x);
    return { code: this.code, phase: this.phase, seq: this.seq, chat: this.chat, ids: this.ids, lines: this.lines, s: this.s, last: at(this.last), seats: this.seats.map(at), table: this.table.map(at),
      all: all.map(({ key, id, name, pic, wins, out, bot, ready, missed }) => ({ key, id, name, pic, wins, out, bot, ready, missed })) };
  }
  static load(d, o) {
    const r = new Room(d.code, o), now = Date.now(), all = d.all.map((x) => ({ ...x, streams: new Set(), said: [], felt: 0, since: now + 10000 * r.k })); // everybody gets a moment to reconnect
    Object.assign(r, { phase: d.phase, seq: d.seq, chat: d.chat, ids: d.ids, lines: d.lines, s: d.s, last: all[d.last] || null, seats: d.seats.map((i) => all[i]), table: d.table.map((i) => all[i]), idle: now });
    if (r.s) r.s.open = null; // whoever forgot to call "Ichi!" in that second got away with it
    r.wasFree = true; if (r.phase === 'over' && r.seats.some((x) => !x.bot && x.ready)) r.count();
    return r;
  }
  close() { clearTimeout(this.turnT); clearTimeout(this.againT); this.stopOpen(); }
}
