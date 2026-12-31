// Serves the page and the tables. No libraries: moves come in as POST, news goes out as server-sent events.
import { createServer } from 'node:http';
import { createHash, randomInt } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { readFileSync, readdirSync, writeFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { Room, MAX, SHAPE } from './src/room.js';
import { keep, show } from './src/numbers.js';
import { person, startBot, chatTable, CHAT_TABLE } from './src/telegram.js';

const ABC = 'abcdefghjkmnpqrstuvwxyz23456789', MAXROOMS = 200;
const code = () => Array.from({ length: 8 }, () => ABC[randomInt(ABC.length)]).join('');

// The tables between two versions of the game. The file holds seats and chat, so it goes away once the new version runs.
const store = (dir) => dir && ({
  put(x) { writeFileSync(dir + '/tables.new', JSON.stringify({ shape: SHAPE, ...x }), { mode: 0o600 }); renameSync(dir + '/tables.new', dir + '/tables.json'); },
  take() {
    const a = dir + '/tables.json', b = dir + '/tables.used'; // kept for a minute, in case the new version falls over right away
    try { renameSync(a, b); } catch {}
    setTimeout(() => rmSync(b, { force: true }), 60000).unref();
    try { const d = JSON.parse(readFileSync(b, 'utf8')); return d.shape === SHAPE && Date.now() - statSync(b).mtimeMs < 600000 ? d : null; } catch { return null; }
  },
});

export function serve({ onround = null, donate = '', saved = [], port = 8080, k = 1, token = '', icon = '', banner = '', page = readFileSync(new URL('./dist/index.html', import.meta.url)) } = {}) {
  let bot = null; page = String(page).replace('/*DONATE*/', () => donate);
  const faces = new Map(readdirSync(new URL('./emotes/', import.meta.url)).map((f) => [`/e/${f}`, readFileSync(new URL(`./emotes/${f}`, import.meta.url))]));
  const version = /VERSION = '([0-9a-f]{12})'/.exec(page)?.[1];
  const open = (c) => { const r = new Room(c, { k }); r.onround = onround; r.onchange = (x) => bot?.changed(x); rooms.set(c, r); };
  const rooms = new Map(), made = new Map(); // made: how many tables each address opened lately
  for (const d of saved) try { const r = Room.load(d, { k }); r.onround = onround; r.onchange = (x) => bot?.changed(x); rooms.set(r.code, r); } catch (e) { console.log('table lost:', e.message); }
  const mayOpen = (req) => { const ip = req.headers['x-real-ip'] || req.socket.remoteAddress, n = (made.get(ip) || 0) + 1; made.set(ip, n); return n <= 20; };
  const forget = setInterval(() => made.clear(), 600000); forget.unref();
  // The page is sent small, and only once per version: a phone that has it already asks whether it is still the newest.
  const small = gzipSync(page, { level: 9 }), tag = `"${createHash('sha256').update(page).digest('hex').slice(0, 16)}"`;
  const front = (req, res) => {
    const have = (req.headers['if-none-match'] || '').includes(tag), zip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    for (const [k, v] of Object.entries({ etag: tag, vary: 'accept-encoding', ...(zip && !have && { 'content-encoding': 'gzip' }) })) res.setHeader(k, v);
    say(res, have ? 304 : 200, have ? '' : zip ? small : page, 'text/html; charset=utf-8', 'no-cache');
  };
  const say = (res, status, body, type = 'application/json', cache = 'no-store') => { res.writeHead(status, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "frame-ancestors 'self' https://web.telegram.org" }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  const read = async (req) => {
    let s = '';
    for await (const c of req) { s += c; if (s.length > 6000) throw new Error('too long'); }
    const b = JSON.parse(s || '{}');
    if (!b || typeof b !== 'object') throw new Error('bad request');
    return b;
  };
  const DO = {
    join: (r, b) => { r.join(b.key, b.name, b.pic); }, leave: (r, b) => r.leave(b.key), deal: (r, b) => r.deal(b.key),
    bot: (r, b) => { r.need(b.key); r.bot(!!b.add, b.id); }, move: (r, b) => r.move(b.key, b.a || {}, b.once),
    emote: (r, b) => r.emote(b.key, b.e, b.to), chat: (r, b) => r.say(b.key, b.text, b.once), typing: (r, b) => r.typing(b.key),
  };
  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x'), [, api, id, what] = url.pathname.split('/');
      if (req.method === 'GET' && url.pathname === '/') return front(req, res);
      if (req.method === 'GET' && url.pathname === '/health') return say(res, 200, { ok: true, tables: rooms.size });
      if (req.method === 'GET' && url.pathname === '/icon.png' && icon) return say(res, 200, icon, 'image/png');
      if (req.method === 'GET' && url.pathname === '/banner.jpg' && banner) return say(res, 200, banner, 'image/jpeg');
      if (req.method === 'GET' && faces.has(url.pathname)) { res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'public, max-age=2592000', 'x-content-type-options': 'nosniff' }); return res.end(faces.get(url.pathname)); }
      if (api !== 'api') return say(res, 404, { error: 'not found' });
      if (req.method === 'POST' && id === 'new') { // the table you are sitting at, or else a new one
        const b = await read(req), p = b.init === undefined ? null : token ? person(b.init, token) : null, key = p?.key ?? b.key;
        const mine = [...rooms.values()].filter((r) => { const x = key && r.seat(key); return x && !x.out; }).sort((x, y) => (y.phase === 'playing') - (x.phase === 'playing') || y.idle - x.idle)[0];
        if (mine) return say(res, 200, { code: mine.code });
        if (!mayOpen(req)) return say(res, 429, { error: 'too many tables' });
        if (rooms.size >= MAXROOMS) return say(res, 503, { error: 'too many tables' });
        const c = p ? chatTable() : code(); open(c);
        return say(res, 200, { code: c });
      }
      let who = null, body = null;
      if (req.method === 'POST') {
        body = await read(req); delete body.pic;
        if (what === 'join' && body.init !== undefined) {
          if (!token) throw new Error('sign in again');
          who = person(body.init, token); Object.assign(body, who);
          if (!rooms.has(id) && CHAT_TABLE.test(id)) {
            if (rooms.size >= MAXROOMS || !mayOpen(req)) return say(res, 429, { error: 'too many tables' });
            open(id);
          }
        }
      }
      const room = rooms.get(id);
      if (!room) return say(res, 404, { error: 'no such table' });
      if (req.method === 'GET' && what === 'live') {
        const key = url.searchParams.get('key');
        if (!room.seat(key)) return say(res, 403, { error: 'not at this table' });
        if (room.seat(key).out && room.seats.filter((x) => !x.out).length >= MAX) return say(res, 403, { error: 'table is full' });
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
        const old = room.seat(key).streams; if (old.size >= 5) [...old][0].end(); // left over from a phone that changed networks
        const done = room.open(key, { end: () => res.end(), send: (m) => { if (res.writableLength > 500000) res.destroy(); else res.write(`data: ${JSON.stringify(m.t === 'hello' ? { ...m, v: version } : m)}\n\n`); } });
        const beat = setInterval(() => res.write('data: {"t":"beat"}\n\n'), 5000);
        req.on('close', () => { clearInterval(beat); done(); });
        return;
      }
      if (req.method !== 'POST' || !Object.hasOwn(DO, what)) return say(res, 404, { error: 'not found' });
      const b = body;
      if (typeof b.key !== 'string' || !/^[\w-]{20,64}$/.test(b.key)) return say(res, 400, { error: 'bad key' });
      DO[what](room, b);
      say(res, 200, { ok: true, ...(what === 'move' && { seq: room.seq }), ...(who && { key: who.key }) });
    } catch (e) { if (!res.headersSent) say(res, 400, { error: e.message }); else res.end(); }
  });
  const sweep = setInterval(() => { for (const [c, r] of rooms) { r.sweep(); if (!r.anyone && Date.now() - r.idle > (r.phase === 'playing' ? 7200000 : r.seats.length ? 1800000 : 300000)) { r.close(); rooms.delete(c); bot?.closed(c); } } }, 60000);
  sweep.unref();
  return new Promise((ok) => http.listen(port, () => ok({ port: http.address().port, rooms, use: (x) => { bot = x; }, stop: () => { clearInterval(sweep); clearInterval(forget); rooms.forEach((r) => r.close()); http.closeAllConnections(); http.close(); } })));
}
if (process.argv[1] === import.meta.filename) {
  const donate = /^https:\/\/[\w./?=&%-]+$/.test(process.env.DONATE_URL || '') ? process.env.DONATE_URL : '';
  const disk = store(process.env.DATA), old = disk?.take();
  // Numbers for whoever runs the game: only with a folder and a port of their own.
  const file = process.env.DATA && +process.env.NUMBERS_PORT ? process.env.DATA + '/rounds.jsonl' : null;
  let bot = null;
  const s = await serve({ onround: file && keep(file, (code) => bot?.where(code) ?? ''), donate, saved: old?.tables, port: +process.env.PORT || 8080, token: process.env.BOT_TOKEN, icon: readFileSync(new URL('./icon.png', import.meta.url)), banner: readFileSync(new URL('./banner.jpg', import.meta.url)) });
  bot = process.env.BOT_TOKEN ? startBot({ token: process.env.BOT_TOKEN, page: process.env.PAGE, donate, saved: old?.posts, rooms: s.rooms }) : null; s.use(bot);
  if (file) show(file, +process.env.NUMBERS_PORT).catch((e) => console.log('numbers:', e.message));
  console.log('Ichi on port', s.port, old ? `with ${s.rooms.size} tables from before` : '');
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => {
    try { if (disk) { disk.put({ tables: [...s.rooms.values()].map((r) => r.save()), posts: bot?.save() }); process.exit(0); } } catch (e) { console.log('not saved:', e.message); }
    setTimeout(() => process.exit(0), 6000); await bot?.stop(); s.stop(); process.exit(0); });
}
