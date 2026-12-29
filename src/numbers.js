// Optional: how much is played, for whoever runs the game. One line per finished round in a file, and a page that adds them up.
// Nobody is named: a player and a group are codes that are the same next time, so that each is counted once. Nothing here may ever stop a game.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { appendFile, readFileSync, statSync } from 'node:fs';

const FULL = 20e6; // bytes, more than a hundred thousand rounds
const TEST = /^Test [AB]$/; // publish.sh plays a round after every update
const id = (key) => createHash('sha256').update('numbers ' + key).digest('hex').slice(0, 12);

export const keep = (file, where = () => '') => (code, people) => {
  try {
    let size = 0; try { size = statSync(file).size; } catch {}
    if (size > FULL || people.some((p) => TEST.test(p.name))) return;
    appendFile(file, JSON.stringify({ at: Date.now(), group: where(code), who: people.map((p) => id(p.key)) }) + '\n', { mode: 0o600 }, (e) => e && console.log('numbers:', e.message));
  } catch (e) { console.log('numbers:', e.message); }
};
export function rounds(file) { // a damaged line is left out
  let t = ''; try { t = readFileSync(file, 'utf8'); } catch {}
  return t.split('\n').flatMap((l) => { try { const r = JSON.parse(l); return Number.isFinite(r.at) && Array.isArray(r.who) ? [r] : []; } catch { return []; } });
}
export function count(all, now = Date.now()) {
  const day = (back) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };
  const sum = (from, to = Infinity) => {
    const some = all.filter((r) => r.at >= from && r.at < to);
    return { at: from, players: new Set(some.flatMap((r) => r.who)).size, rounds: some.length, groups: new Set(some.map((r) => r.group).filter(Boolean)).size };
  };
  return { ever: sum(0), week: sum(day(6)), days: Array.from({ length: 14 }, (_, i) => sum(day(i), day(i - 1))) };
}

export function page({ ever, week, days }) {
  const row = (t, x) => `<tr><td>${t}<td>${x.players}<td>${x.rounds}<td>${x.groups}</tr>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ichi numbers</title><style>
body{margin:0 auto;padding:24px 16px 48px;max-width:560px;background:#10172c;color:#f6eedd;font:16px/1.5 system-ui,sans-serif}h1{font-size:26px}
table{width:100%;border-collapse:collapse}td,th{padding:8px 0;text-align:right;border-bottom:1px solid #2a3558;font-variant-numeric:tabular-nums}th{color:#96a1c4;font-weight:400;font-size:14px}td:first-child,th:first-child{text-align:left}.big td{font-size:22px;font-weight:600}.big td:first-child{font-size:16px;font-weight:400}</style>
<h1>Ichi</h1><table><tr><th><th>Players<th>Rounds<th>Groups</tr><tbody class="big">${row('All time', ever)}${row('Last 7 days', week)}</tbody>
${days.map((d) => row(new Date(d.at).toLocaleDateString('en', { month: 'short', day: 'numeric' }), d)).join('')}</table></html>`;
}
// On a port of its own, so that it can never be reached through the address of the game.
export const show = (file, port) => new Promise((ok, no) => {
  const http = createServer((req, res) => {
    let body = '', status = 200;
    try { if (req.method !== 'GET' || req.url.split('?')[0] !== '/') status = 404; else body = page(count(rounds(file))); } catch (e) { status = 500; console.log('numbers:', e.message); }
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); res.end(body);
  });
  http.on('error', no); http.listen(port, () => ok(http));
});
