import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Room } from '../src/room.js';
import { think, rng } from '../src/engine.js';
import { keep, rounds, count, show } from '../src/numbers.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), K = (i) => 'k'.repeat(20) + i;
function table(names, bots, onround) {
  const room = new Room('x', { rand: rng(4), k: 0.001 }); room.onround = onround;
  names.forEach((n, i) => { room.join(K(i), n); room.open(K(i), { send() {} }); });
  for (let i = 0; i < bots; i++) room.bot(true);
  return room;
}

test('a finished round is counted once, one that was given up is not', () => {
  const got = [], on = (code, people) => got.push([code, people.length]), room = table(['Ann', 'Ben'], 1, on);
  room.deal(K(0)); clearTimeout(room.turnT);
  while (room.phase === 'playing') { const p = room.s.turn; room.act(p, think(room.s, p, room.rand)); clearTimeout(room.turnT); }
  assert.deepEqual(got, [['x', 2]]); room.close();
  const solo = table(['Ann'], 2, on); solo.deal(K(0)); solo.leave(K(0)); assert.equal(got.length, 1); solo.close();
});

test('everybody and every group is counted once, and nobody is named', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ichi-')), file = join(dir, 'rounds.jsonl'), put = keep(file, (code) => code), who = (...names) => names.map((n) => ({ key: K(n), name: n }));
  put('one', who('Ann', 'Ben')); put('one', who('Ann')); put('two', who('Cem', 'Ann')); put('', who('Ann')); put('test', who('Test A', 'Test B')); await sleep(60);
  assert.ok(!/kkkk|Ann|Ben|Cem|Test/.test(readFileSync(file, 'utf8')));
  appendFileSync(file, `{"at":1,"who"\n{"at":"x","who":[]}\nnull\n{"at":5}\n{"at":${Date.now() - 30 * 86400000},"group":"old","who":["old"]}\n`);
  const c = count(rounds(file)), n = ({ players, rounds: r, groups }) => [players, r, groups];
  assert.deepEqual([n(c.ever), n(c.week), n(c.days[0]), n(c.days[1])], [[4, 5, 3], [3, 4, 2], [3, 4, 2], [0, 0, 0]]);
  const http = await show(file, 0), url = `http://127.0.0.1:${http.address().port}/`;
  assert.match(await (await fetch(url)).text(), /All time<td>4<td>5<td>3/); assert.equal((await fetch(url + 'x')).status, 404);
  writeFileSync(file, ''); assert.equal((await fetch(url)).status, 200); http.close(); rmSync(dir, { recursive: true });
});

test('a folder that cannot be written to never stops a game', async () => {
  const put = keep('/nowhere/at/all'), room = table(['Ann', 'Ben'], 0, put); room.deal(K(0)); room.leave(K(0)); await sleep(30);
  assert.equal(room.phase, 'over'); assert.doesNotThrow(() => put('x', null)); room.close();
});
