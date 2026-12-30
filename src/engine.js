// Rules of the game. No screen, no clock: the same file is meant to run on a server later.
export const COLORS = ['r', 'y', 'g', 'b'];
export const DRAW = { '+2': 2, '+4': 4 };

export function rng(seed) { // mulberry32, so a game can be replayed from its seed
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deck() {
  const out = [];
  const add = (c, v) => out.push({ id: out.length, c, v });
  for (const c of COLORS) {
    add(c, '0');
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', '+2']) { add(c, v); add(c, v); }
  }
  for (let i = 0; i < 4; i++) { add('w', 'wild'); add('w', '+4'); }
  return out;
}

function shuffle(a, rand) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function newGame({ players, first = 0, rand = Math.random }) {
  if (players.length < 2 || players.length > 10) throw new Error('2 to 10 players');
  const s = {
    players: players.map((name) => ({ name, hand: [], called: false })),
    draw: shuffle(deck(), rand), discard: [], color: null,
    turn: first, dir: 1, pending: 0, drawn: null, open: null, winner: null,
  };
  // `open` is the player who went down to one card without calling it and can still be caught.
  for (let i = 0; i < 7; i++) for (const p of s.players) p.hand.push(s.draw.pop());
  const at = s.draw.findLastIndex((c) => /^\d$/.test(c.v)); // always open on a number
  const [start] = s.draw.splice(at, 1);
  s.discard.push(start);
  s.color = start.c;
  return s;
}

export const top = (s) => s.discard[s.discard.length - 1];

export function canPlay(s, pid, card) {
  if (s.winner !== null || s.turn !== pid) return false;
  if (s.drawn !== null && s.drawn !== card.id) return false;
  if (s.pending) return card.v === '+4' || (card.v === '+2' && top(s).v === '+2'); // stacking: a +4 beats anything, a +2 only a +2
  return card.c === 'w' || card.c === s.color || card.v === top(s).v;
}

export const playable = (s, pid) => s.players[pid].hand.filter((c) => canPlay(s, pid, c));
const active = (s) => s.players.filter((p) => !p.gone).length;
function step(s, from, n = 1) { // whoever is out of the round has no turn
  const k = s.players.length; let i = from;
  while (n > 0) { i = (i + s.dir + k) % k; if (!s.players[i].gone) n--; }
  return i;
}
export const nextPlayer = (s) => step(s, s.turn);

function take(s, pid, n, rand, events, why) {
  if (s.open === pid) s.open = null;
  const cards = [];
  for (let i = 0; i < n; i++) {
    if (!s.draw.length) {
      if (s.discard.length < 2) break; // every card is in somebody's hand
      const last = s.discard.pop();
      s.draw = shuffle(s.discard, rand);
      s.discard = [last];
      s.players[pid].hand.push(...cards);
      if (cards.length) events.push({ t: 'draw', p: pid, cards: cards.splice(0), why });
      events.push({ t: 'shuffle' });
    }
    cards.push(s.draw.pop());
  }
  s.players[pid].hand.push(...cards);
  s.players[pid].called = false;
  if (cards.length) events.push({ t: 'draw', p: pid, cards, why });
}

// `hold`: the last player can still be caught although the next one has already moved.
export function apply(s, pid, a, rand = Math.random, hold = false) {
  const ev = [];
  const me = s.players[pid];
  const fail = (m) => { throw new Error(m); };
  if (s.winner !== null) fail('game over');

  if (a.t === 'call') {
    const early = s.turn === pid && me.hand.length === 2 && !me.called;
    if (!early && s.open !== pid) fail('nothing to call');
    me.called = true;
    if (s.open === pid) s.open = null;
    return [{ t: 'call', p: pid }];
  }
  if (a.t === 'catch') {
    if (s.open === null || s.open === pid) fail('nobody to catch');
    const who = s.open;
    s.open = null;
    ev.push({ t: 'caught', p: who, by: pid });
    take(s, who, 2, rand, ev, 'caught');
    return ev;
  }

  if (s.turn !== pid) fail('not your turn');

  if (a.t === 'play') {
    const i = me.hand.findIndex((c) => c.id === a.card);
    if (i < 0) fail('not your card');
    const card = me.hand[i];
    if (!canPlay(s, pid, card)) fail('does not fit');
    if (card.c === 'w' && !COLORS.includes(a.color)) fail('pick a color');
    if (!hold) s.open = null;
    s.drawn = null;
    me.hand.splice(i, 1);
    s.discard.push(card);
    s.color = card.c === 'w' ? a.color : card.c;
    ev.push({ t: 'play', p: pid, card, color: s.color });
    if (!me.hand.length) { s.winner = pid; s.pending = 0; ev.push({ t: 'win', p: pid }); return ev; }
    if (me.hand.length === 1 && !me.called) s.open = pid;
    if (me.hand.length !== 1) me.called = false;
    let hop = 1;
    if (DRAW[card.v]) { s.pending += DRAW[card.v]; ev.push({ t: 'stack', n: s.pending, p: step(s, pid) }); }
    if (card.v === 'rev') {
      s.dir = -s.dir;
      ev.push({ t: 'reverse', dir: s.dir });
      if (active(s) === 2) hop = 2;
    }
    if (card.v === 'skip') { hop = 2; ev.push({ t: 'skip', p: step(s, pid) }); }
    s.turn = step(s, pid, hop);
  } else if (a.t === 'draw') {
    if (s.drawn !== null) fail('already drew');
    if (!hold) s.open = null;
    if (s.pending) {
      const n = s.pending;
      s.pending = 0;
      take(s, pid, n, rand, ev, 'penalty');
      s.turn = step(s, pid);
    } else {
      take(s, pid, 1, rand, ev, 'turn');
      const got = ev.some((e) => e.t === 'draw') ? me.hand[me.hand.length - 1] : null;
      if (got && canPlay(s, pid, got)) { s.drawn = got.id; return ev; } // may play it or keep it
      s.turn = step(s, pid);
    }
  } else if (a.t === 'keep') {
    if (s.drawn === null) fail('nothing drawn');
    s.drawn = null;
    s.turn = step(s, pid);
  } else fail('unknown move');
  ev.push({ t: 'turn', p: s.turn });
  return ev;
}

// Somebody left, or does not answer: the cards go under the pile and the others play on.
export function drop(s, pid, rand = Math.random, why = 'away') { // why: 'left', 'away' or 'slow' (there, but did not play)
  const me = s.players[pid], ev = [{ t: 'out', p: pid, why }];
  if (me.gone || s.winner !== null) return [];
  s.draw.unshift(...shuffle(me.hand, rand)); me.hand = []; me.gone = why; me.called = false;
  if (s.open === pid) s.open = null;
  const turn = s.turn === pid;
  if (turn) { s.drawn = null; s.pending = 0; } // nobody inherits the cards they had to take
  if (active(s) === 1) { s.winner = s.players.findIndex((p) => !p.gone); s.pending = 0; s.open = null; ev.push({ t: 'win', p: s.winner }); return ev; }
  if (turn) { s.turn = step(s, pid); ev.push({ t: 'turn', p: s.turn }); }
  return ev;
}

// Computer player.
export function think(s, pid, rand = Math.random) {
  const hand = s.players[pid].hand;
  const can = playable(s, pid);
  if (!can.length) return { t: s.drawn !== null ? 'keep' : 'draw' };
  const count = Object.fromEntries(COLORS.map((c) => [c, hand.filter((x) => x.c === c).length]));
  const danger = s.players[nextPlayer(s)].hand.length <= 2;
  const score = (c) => {
    let n = rand() * 1.5;
    if (c.c === 'w') n += danger && c.v === '+4' ? 9 : hand.length <= 3 ? 2 : -6; // keep wilds for later
    else n += count[c.c] * 0.8;
    if (['skip', 'rev', '+2'].includes(c.v)) n += danger ? 8 : 1.5;
    return n;
  };
  const card = can.map((c) => [score(c), c]).sort((a, b) => b[0] - a[0])[0][1];
  const color = COLORS.reduce((a, b) => (count[b] > count[a] ? b : a));
  return { t: 'play', card: card.id, color: card.c === 'w' ? color : undefined };
}
