import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, apply, think, rng, deck, playable } from '../src/engine.js';

const C = (id, c, v) => ({ id: 1000 + id, c, v });
function table(hands, topCard, extra = {}) {
  const s = newGame({ players: hands.map((_, i) => 'p' + i), rand: rng(1) });
  s.players.forEach((p, i) => { p.hand = hands[i]; });
  s.discard = [topCard]; s.color = topCard.c;
  return Object.assign(s, extra);
}
const filler = (n, k = 0) => Array.from({ length: n }, (_, i) => C(500 + k * 20 + i, 'g', '1'));

test('the deck has 108 cards', () => assert.equal(deck().length, 108));

test('thousands of full games keep every card and always end', () => {
  let longest = 0;
  for (let g = 0; g < 4000; g++) {
    const rand = rng(g), n = 2 + (g % 9);
    const s = newGame({ players: Array(n).fill('x'), rand, first: g % n });
    let moves = 0;
    while (s.winner === null) {
      assert.ok(++moves < 5000, 'game ' + g + ' does not end');
      if (s.open !== null && rand() < 0.5) apply(s, (s.open + 1) % n, { t: 'catch' }, rand);
      if (s.players[s.turn].hand.length === 2 && rand() < 0.5 && !s.players[s.turn].called) apply(s, s.turn, { t: 'call' }, rand);
      apply(s, s.turn, think(s, s.turn, rand), rand);
      const all = [...s.draw, ...s.discard, ...s.players.flatMap((p) => p.hand)].map((c) => c.id);
      if (all.length !== 108 || new Set(all).size !== 108) assert.fail('cards lost in game ' + g);
    }
    longest = Math.max(longest, moves);
  }
  assert.ok(longest > 0);
});

test('+2 and +4 stack, and the one who cannot answer takes them all', () => {
  const s = table([[C(1, 'r', '+2'), ...filler(3)], [C(2, 'b', '+2'), ...filler(3, 1)], [C(3, 'w', '+4'), ...filler(3, 2)], filler(3, 3)], C(0, 'r', '5'));
  apply(s, 0, { t: 'play', card: 1001 });
  assert.deepEqual(playable(s, 1).map((c) => c.id), [1002]);
  apply(s, 1, { t: 'play', card: 1002 });
  apply(s, 2, { t: 'play', card: 1003, color: 'y' });
  assert.equal(s.pending, 8);
  apply(s, 3, { t: 'draw' });
  assert.equal(s.players[3].hand.length, 11);
  assert.equal(s.pending, 0);
  assert.equal(s.turn, 0);
});

test('only a +4 answers a +4, also when the stack began with a +2', () => {
  const s = table([[C(1, 'b', '+2'), C(2, 'w', '+4'), C(3, 'b', '7')], filler(3, 1)], C(0, 'w', '+4'), { color: 'b', pending: 6 });
  assert.deepEqual(playable(s, 0).map((c) => c.id), [1002]);
});

test('a +2 is answered by any +2 or a +4', () => {
  const s = table([[C(1, 'b', '+2'), C(2, 'w', '+4'), C(3, 'r', '7'), C(4, 'w', 'wild')], filler(3, 1)], C(0, 'r', '+2'), { pending: 2 });
  assert.deepEqual(playable(s, 0).map((c) => c.id), [1001, 1002]);
});

test('skip and reverse, also with two players', () => {
  let s = table([[C(1, 'r', 'skip'), ...filler(3)], filler(3, 1), filler(3, 2)], C(0, 'r', '5'));
  apply(s, 0, { t: 'play', card: 1001 }); assert.equal(s.turn, 2);
  s = table([[C(1, 'r', 'rev'), ...filler(3)], filler(3, 1), filler(3, 2)], C(0, 'r', '5'));
  apply(s, 0, { t: 'play', card: 1001 }); assert.equal(s.turn, 2); assert.equal(s.dir, -1);
  s = table([[C(1, 'r', 'rev'), ...filler(3)], filler(3, 1)], C(0, 'r', '5'));
  apply(s, 0, { t: 'play', card: 1001 }); assert.equal(s.turn, 0);
});

test('a drawn card that fits can be played or kept, nothing else', () => {
  const s = table([[C(1, 'r', '3'), ...filler(2)], filler(3, 1)], C(0, 'r', '5'));
  s.draw.push(C(9, 'r', '8'));
  apply(s, 0, { t: 'draw' });
  assert.equal(s.turn, 0);
  assert.deepEqual(playable(s, 0).map((c) => c.id), [1009]);
  assert.throws(() => apply(s, 0, { t: 'draw' }));
  apply(s, 0, { t: 'keep' });
  assert.equal(s.turn, 1);
});

test('forgetting to call the last card costs two, until the next player moves', () => {
  const start = () => table([[C(1, 'r', '3'), C(2, 'r', '4')], [C(3, 'r', '9'), ...filler(3, 1)], filler(3, 2)], C(0, 'r', '5'));
  let s = start();
  apply(s, 0, { t: 'play', card: 1001 }); assert.equal(s.open, 0);
  apply(s, 2, { t: 'catch' }); assert.equal(s.players[0].hand.length, 3);
  s = start();
  apply(s, 0, { t: 'play', card: 1001 }); apply(s, 0, { t: 'call' });
  assert.throws(() => apply(s, 2, { t: 'catch' }));
  s = start();
  apply(s, 0, { t: 'call' }); apply(s, 0, { t: 'play', card: 1001 }); assert.equal(s.open, null);
  s = start();
  apply(s, 0, { t: 'play', card: 1001 }); apply(s, 1, { t: 'play', card: 1003 });
  assert.throws(() => apply(s, 2, { t: 'catch' }));
});
