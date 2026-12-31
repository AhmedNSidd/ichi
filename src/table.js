import { playable, canPlay, top } from './engine.js';
import { HEX, NAME, front, BACK, STROKE, ORDER4, BRIGHT } from './art.js';
import * as sfx from './sound.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ME = 0;
const T = $('table'), cards = $('cards'), seatsEl = $('seats'), fx = $('fx'), pile = $('pile');

let W = 80, H = 120, vw = 0, vh = 0, safeB = 0, mid = { x: 0, y: 0 };
let online = null; // the table of real people, see online.js
let s = null, gen = 0, chain = Promise.resolve(), running = 0;
let warnAt = 0, hands = [], heap = [], stock = [], seats = [], lift = -1, drag = null, fly = null, flyAt = 0, picking = null, pickedAt = 0;

// ---------- cards on the table ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The same between two steps of a show. If the table was put up anew meanwhile, the rest of the old show must not touch it.
const still = async (ms) => { const mine = gen; await sleep(ms); if (mine !== gen) throw still; };
const tf = (p) => `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) rotate(${(p.r || 0).toFixed(2)}deg) scale(${p.s ?? 1})`;
const OUT = 'cubic-bezier(.2,.8,.25,1)', SPRING = OUT;

function makeCard(card, up = false) {
  const el = document.createElement('div');
  el.className = 'card' + (up ? ' up' : '');
  el.innerHTML = `<div class="lift"><div class="flip"><div class="face front"></div><div class="face back">${BACK}</div></div></div>`;
  if (card) setFace(el, card);
  cards.append(el);
  return el;
}
function setFace(el, card) { el.card = card; el.querySelector('.front').innerHTML = front(card); }
function put(el, p, { dur = 0, ease = OUT, delay = 0, hop = 0 } = {}) {
  if (calm) { dur = Math.min(dur, 120); hop = 0; }
  const from = el.anim && el.anim.playState === 'running' ? getComputedStyle(el).transform : el.pose ? tf(el.pose) : null;
  el.anim?.cancel(); el.anim = null;
  el.pose = p; el.style.transform = tf(p);
  if (p.z !== undefined) el.style.zIndex = p.z;
  if (dur && from) {
    el.anim = el.animate([{ transform: from }, { transform: tf(p) }], { duration: dur, easing: ease, delay, fill: 'backwards' });
    if (hop) el.firstChild.animate([{ transform: 'none' }, { transform: `translateY(${-hop}px) scale(1.16)`, offset: 0.45 }, { transform: 'none' }], { duration: dur, delay, easing: 'ease-in-out' });
  }
}

// ---------- where everything goes ----------
function measure() {
  vw = T.clientWidth; vh = T.clientHeight;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;height:env(safe-area-inset-bottom)';
  T.append(probe); safeB = probe.offsetHeight; probe.remove();
  W = Math.round(Math.max(52, Math.min(vw * ((s ? s.players.length : 0) > 5 ? 0.205 : 0.228), vh * 0.122, 116))); H = W * 1.5;
  T.style.setProperty('--w', W + 'px');
  const low = handY() - H / 2 - 82; // where the buttons are
  mid = { x: vw / 2, y: Math.min(Math.max(vh * 0.445, 150 + H / 2), low - H / 2 - 12) };
  $('act').style.top = $('talk').style.top = low + 'px'; const strip = mid.y + H / 2 + 8; warnAt = low - strip >= 46 ? (strip + low) / 2 : 0; // the last warning fits between the pile and the buttons, or goes to the top
  T.classList.toggle('many', (s ? s.players.length : 0) > 5);
}
const handY = () => vh - safeB - H / 2 - 16;
const pilePos = () => ({ x: mid.x + W * 0.62, y: mid.y });
const heapPos = () => ({ x: mid.x - W * 0.62, y: mid.y });
function seatPos(pid) { // where the face goes
  if (pid === ME) return { x: vw / 2, y: handY() };
  const n = s.players.length - 1, i = pid - 1;
  const open = [0, 0, 100, 136, 172, 192, 204, 214][n];
  const a = ((270 - open / 2 + (n > 1 ? (open * i) / (n - 1) : 0)) * Math.PI) / 180;
  const rx = Math.min(vw / 2 - 50, 440), ry = Math.min(mid.y - 98, 330);
  if (ry < 130 && vw > vh) { // a phone held sideways: side by side, with the middle free for the piles
    const left = i < n / 2, half = left ? Math.ceil(n / 2) : Math.floor(n / 2), k = left ? i : n - 1 - i, inner = vw / 2 - W * 1.2 - 56, x = half > 1 ? 58 + ((inner - 58) * k) / (half - 1) : inner; // alone on that side: next to the piles
    return { x: left ? x : vw - x, y: mid.y - 8 - Math.sin((Math.PI / 2) * (k / Math.max(1, half - 1))) * ry };
  }
  const y = mid.y - 8 + Math.sin(a) * ry;
  return { x: vw / 2 + Math.cos(a) * rx, y: n < 4 ? Math.min(y, mid.y - H / 2 - 47) : y }; // with few players there is room to keep every name above the piles
}
function rivalPose(pid, i, n) {
  const c = seatPos(pid), show = Math.min(n, 7), k = Math.min(i, show - 1) - (show - 1) / 2;
  return { x: c.x + k * 8, y: c.y - 36, r: 0, s: 0.32, z: 3 + i };
}
const ORDER = 'rygbw';
const rank = (c) => ORDER.indexOf(c.c) * 100 + ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', '+2', 'wild', '+4'].indexOf(c.v);
function fan() {
  const n = hands[ME].length, room = Math.min(vw, 940) - W - 22;
  const gap = n > 1 ? Math.min(W * 0.66, room / (n - 1)) : 0;
  return { n, gap, x0: vw / 2 - (gap * (n - 1)) / 2 };
}
function layHand(dur = 260, ease = SPRING) {
  const h = hands[ME]; h.sort((a, b) => rank(a.card) - rank(b.card));
  const { n, gap, x0 } = fan();
  const mine = ready() && s.turn === ME;
  h.forEach((el, i) => {
    const ok = mine && canPlay(s, ME, el.card);
    el.classList.add('mine', 'up');
    el.classList.toggle('dim', mine && !ok);
    el.setAttribute('role', 'button'); el.tabIndex = ok ? 0 : -1;
    el.setAttribute('aria-label', label(el.card));
    if (drag && drag.el === el && drag.on || el === fly) return;
    let y = handY() - (ok ? 12 : 0), x = x0 + i * gap, sc = 1;
    if (i === lift) { y -= 24; sc = 1.06; }
    else if (lift >= 0 && gap < W * 0.6) x += Math.sign(i - lift) * Math.max(0, 15 - Math.abs(i - lift) * 4);
    x = Math.max(W / 2 + 6, Math.min(vw - W / 2 - 6, x));
    put(el, { x, y, r: 0, s: sc, z: 40 + i }, { dur, ease });
  });
}
function layRival(pid, dur = 240) { hands[pid].forEach((el, i, a) => { el.classList.add('tiny'); put(el, rivalPose(pid, i, a.length), { dur }); }); }
const label = (c) => (c.c === 'w' ? (c.v === '+4' ? 'Wild draw four' : 'Wild') : `${NAME[c.c]} ${{ skip: 'skip', rev: 'reverse', '+2': 'draw two' }[c.v] || c.v}`);

function layAll(dur = 0) {
  measure();
  const R = Math.max(W * 3.4, Math.min(W * 4.1, (handY() - H / 2 - 82 - 9 - mid.y) / 0.435)); // the lower arrow keeps clear of "Your turn"
  $('ring').style.cssText = `width:${R}px;height:${R}px;margin:${-R / 2}px`;
  ring();
  const p = pilePos();
  pile.style.transform = tf({ x: p.x - 3.6, y: p.y - 6.6 }); // on top of the 4 stacked cards
  if (!s) return;
  layStock(0);
  const d = heapPos();
  heap.forEach((el, i) => put(el, { ...el.pose, x: d.x + (el.off?.x || 0), y: d.y + (el.off?.y || 0), z: 20 + i }));
  for (let i = 1; i < s.players.length; i++) { const c = seatPos(i), beside = c.y + 42 > mid.y - H / 2 && c.y < mid.y + H / 2; seats[i].style.transform = `translate(${c.x}px,${c.y - 25}px)`; layRival(i, dur);
    seats[i].querySelector('span').style.maxWidth = beside ? Math.max(34, Math.min(74, 2 * (Math.abs(c.x - mid.x) - W * 1.18) - 20)) + 'px' : ''; // a long name ends before the piles, so the number behind it stays in sight
  }
  // On a very small screen the upper arrow has no room between a name and the piles. The lower one shows the direction too.
  T.classList.toggle('tight', s.players.some((_, i) => { const c = seatPos(i); return i && c.y + 45 > mid.y - R * 0.43 && c.y + 25 < mid.y - R * 0.34 && Math.abs(c.x - mid.x) < R * 0.21 + 40; }));
  T.classList.toggle('flat', mid.y + R * 0.435 > handY() - H / 2 - 82 + 12); // a phone held sideways: the lower arrow would run through "Your turn"
  if (hands[ME]) layHand(dur);
}
// The draw pile speaks the same language as your hand: a card you may take sits higher.
// When drawing is the only move, the top card slides out toward you.
let offer = '', drawing = false, taken = null;
const topPose = () => { const p = pilePos(), x = p.x - 3.6, y = p.y - 6.6; return offer === 'must' || offer === 'going' ? { x, y: y + H * (offer === 'must' ? 0.36 : 0.5), r: 0, z: 14 } : { x, y: y - (offer ? 13 : 0), r: 0, z: 13 }; };
function layStock(dur = 260) {
  const p = pilePos();
  const t = topPose(); $('stack').style.transform = `translate(${t.x}px,${t.y}px) translate(-50%,-50%)`;
  stock.forEach((el, i) => { const last = i === stock.length - 1; put(el, last ? topPose() : { x: p.x - i * 1.2, y: p.y - i * 2.2, z: 10 + i }, { dur: last ? dur : 0 }); el.classList.toggle('offer', last && offer === 'must'); el.classList.toggle('rest', !offer); });
}
function ring() { const flip = s && s.dir < 0 ? -1 : 1; $('ring').style.transform = `translate(${mid.x}px,${mid.y}px) scaleX(${flip})`; }
// Emotes are short animations that jump out of a player's picture. Only people send them: the game itself never does. Each time it gets its own address, so it starts at the beginning.
// A changed picture needs a new file name: phones keep them for 30 days.
const FACES = { '😂': '1f602', '😭': '1f62d', '🤬': '1f92c', '😳': '1f633', '🤯': '1f92f', '😱': '1f631', '😎': '1f60e', '😈': '1f608b', '🥱': '1f971', '👏': '1f44f', '💀': '1f480', '🤡': '1f921', '🫠': '1fae0b', '🫣': '1fae3', '🤪': '1f92a', '🥳': '1f973', '🍿': '1f37f' };
const films = {};
const film = (e) => (films[e] ||= fetch(`e/${FACES[e]}.webp`).then((r) => { if (!r.ok) throw 0; return r.blob(); }).catch(() => { delete films[e]; return null; }));
async function emote(pid, e, ms = 2700) {
  if (!s || !s.players[pid]) return;
  const mine = gen, blob = await Promise.race([film(e), sleep(900)]); if (mine !== gen || !s) return;
  fx.querySelector(`.react[data-p="${pid}"]`)?.remove();
  const c = seatPos(pid), me = pid === ME, r = me ? 42 : 32, x = me ? 72 : Math.max(r + 4, Math.min(vw - r - 4, c.x)), y = me ? parseFloat($('talk').style.top) - 34 : Math.max(r + 4, c.y);
  const d = node('react' + (me ? ' me' : '')); d.dataset.p = pid; fx.append(d);
  const url = blob && URL.createObjectURL(blob);
  if (url) { const i = new Image(); i.alt = ''; i.src = url; i.onload = () => URL.revokeObjectURL(url); d.append(i); } else d.textContent = e;
  const at = `translate(${x}px,${y}px)`, from = me ? 'translate(-46px,40px)' : 'translate(0,6px)', fly = calm ? [{ transform: at, opacity: 0 }, { transform: at, opacity: 1, offset: 0.08 }, { transform: at, opacity: 1, offset: 0.92 }, { transform: at, opacity: 0 }] : [
    { transform: `${at} ${from} scale(.2) rotate(-24deg)`, opacity: 0, easing: 'cubic-bezier(.2,.7,.3,1)' }, { transform: `${at} scale(1.22) rotate(9deg)`, opacity: 1, offset: 0.09, easing: 'ease-in-out' }, { transform: `${at} scale(.94) rotate(-4deg)`, offset: 0.15, easing: 'ease-in-out' }, { transform: `${at} scale(1)`, offset: 0.2 },
    { transform: `${at} translateY(-5px) scale(1)`, opacity: 1, offset: 0.9, easing: 'ease-in' }, { transform: `${at} translateY(-22px) scale(.5)`, opacity: 0 }];
  d.style.transform = at; d.animate(fly, { duration: ms, fill: 'both' }); setTimeout(() => d.remove(), ms + 30);
}
// The chappal: thrown at one player. Drawn here, because no emoji of it moves.
const CHAPPAL = '<svg viewBox="0 0 60 130"><path d="M30 2C48 2 58 18 56 40C55 57 48 67 49 87C50 110 45 128 30 128C15 128 10 110 11 87C12 67 5 57 4 40C2 18 12 2 30 2Z" fill="#2f62d9"/><path d="M30 8C44 8 51 21 50 40C49 56 42 67 43 87C44 107 40 122 30 122C20 122 16 107 17 87C18 67 11 56 10 40C9 21 16 8 30 8Z" fill="#f6eedd"/><path d="M9 72C13 50 22 36 30 30C38 36 47 50 51 72" fill="none" stroke="#4c8bf5" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><circle cx="30" cy="29" r="6.500" fill="#2f62d9"/></svg>';
const POW = '<svg viewBox="-50 -50 100 100" stroke="#f6eedd" stroke-width="6" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M0-30V-45" transform="rotate(${a + 20})"/>`).join('') + '</svg>';
async function toss(from, to) {
  if (!s || !s.players[from] || !s.players[to] || document.hidden) return;
  const a = grip(from), b = grip(to), mine = gen, dir = b.x < a.x ? -1 : 1, far = Math.hypot(b.x - a.x, b.y - a.y), d = node('slip', CHAPPAL); fx.append(d);
  const at = (x, y, r, z) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${r.toFixed(1)}deg) scale(${z.toFixed(2)})`, end = 20 * dir;
  if (calm) { d.style.transform = at(b.x, b.y, end, 1); sfx.play('smack'); d.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 1100); await sleep(1080); return d.remove(); }
  // up it goes, a short swing back, and then it spins across the table
  const swing = 300, fly = Math.min(820, 460 + far * 0.55), all = swing + fly, back = -50 * dir, high = 50 + far * 0.16, frames = [{ transform: at(a.x, a.y, 0, 0.2), opacity: 0, offset: 0 }, { transform: at(a.x, a.y - 14, 0, 1.1), opacity: 1, offset: 130 / all }, { transform: at(a.x - 10 * dir, a.y - 10, back, 1.15), offset: swing / all }];
  for (let k = 1; k <= 24; k++) { const t = k / 24, up = 4 * t * (1 - t); frames.push({ transform: at(a.x - 10 * dir + (b.x - a.x + 10 * dir) * t, Math.max(24, a.y - 10 + (b.y - a.y + 10) * t - high * up), back + (end - back + 720 * dir) * t, 1.15 + 0.45 * up), offset: Math.min(1, (swing + fly * t) / all) }); }
  d.style.transform = at(b.x, b.y, end, 1.15); d.animate(frames, all); await sleep(swing); if (mine === gen) sfx.play('whoosh'); await sleep(fly);
  if (mine !== gen || !s) return d.remove();
  sfx.play('smack'); const p = node('pow', POW); p.style.transform = `translate(${b.x}px,${b.y}px)`; fx.append(p); p.firstChild.animate([{ transform: 'scale(.5)', opacity: 1 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.6 }, { transform: 'scale(1.4)', opacity: 0 }], { duration: 360, easing: 'ease-out', fill: 'both' });
  ouch(to, dir);
  d.animate([{ transform: at(b.x, b.y, end, 1.15), easing: 'ease-out' }, { transform: at(b.x, b.y, end, 1.02), offset: 0.14, easing: 'ease-out' }, { transform: at(b.x - 22 * dir, b.y - 34, end - 110 * dir, 1), offset: 0.45, easing: 'ease-in' }, { transform: at(b.x - 40 * dir, b.y + 70, end - 260 * dir, 0.9), opacity: 1, offset: 0.9 }, { transform: at(b.x - 42 * dir, b.y + 84, end - 280 * dir, 0.85), opacity: 0 }], { duration: 760, fill: 'both' });
  await sleep(780); d.remove(); p.remove();
}
const grip = (pid) => (pid === ME ? { x: vw / 2, y: handY() - H * 0.2 } : seatPos(pid)); // where it leaves and lands
const flinch = (el, dir, delay = 0) => el?.animate([{ translate: '0 0', scale: '1 1', rotate: '0deg' }, { translate: `${9 * dir}px 4px`, scale: '1.22 .72', rotate: `${16 * dir}deg`, offset: 0.18 }, { translate: `${-5 * dir}px -3px`, scale: '.9 1.14', rotate: `${-9 * dir}deg`, offset: 0.45 }, { translate: `${2 * dir}px 0`, scale: '1.05 .96', rotate: `${4 * dir}deg`, offset: 0.7 }, { translate: '0 0', scale: '1 1', rotate: '0deg' }], { duration: 560, delay, easing: 'ease-out' });
const ouch = (pid, dir) => (pid === ME ? hands[0].forEach((el, i) => flinch(el.firstChild, dir, i * 18)) : flinch(seats[pid]?.querySelector('i'), dir));
function counts() {
  for (let i = 1; i < s.players.length; i++) {
    seats[i].querySelector('b').textContent = hands[i].length;
    seats[i].classList.toggle('one', hands[i].length === 1);
  }
}

// ---------- effects ----------
function spark(node, p, frames, opt) {
  node.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-50%)`;
  const base = node.style.transform; fx.append(node);
  const a = node.animate(frames.map((f) => ({ ...f, transform: `${base} ${f.transform || ''}` })), { fill: 'both', ...opt });
  setTimeout(() => node.remove(), (opt.duration || 0) + (opt.delay || 0) + 30);
  return a;
}
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const face = (p) => esc([...(p.real || p.name)][0]) + (p.pic ? `<img src="${esc(p.pic)}" alt="" draggable="false" onerror="this.remove()">` : '');
const nice = (t) => `<bdi>${esc(t)}</bdi>`; // Arabic or Hebrew names must not turn the rest of the line around
const node = (cls, html = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
const over = (pid) => { const p = seatPos(pid); return pid === ME ? { x: p.x, y: p.y - H * 0.95 - 46 } : { x: Math.min(vw - 74, Math.max(74, p.x)), y: p.y + 62 }; };
function say(pid, text) {
  const b = node('bubble', text), p = over(pid); fx.append(b);
  const r = b.offsetWidth * 0.55 + 8; p.x = Math.max(r, Math.min(vw - r, p.x));
  spark(b, p, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.14 }, { transform: 'scale(1)', opacity: 1, offset: 0.22 }, { transform: 'scale(1)', opacity: 1, offset: 0.86 }, { transform: 'scale(.9)', opacity: 0 }], { duration: 1300 });
}
function stackBadge() {
  const b = $('stack'), n = s.pending;
  if (n) { b.textContent = '+' + n; b.style.opacity = 1; b.animate([{ scale: 0.3 }, { scale: 1.35, offset: 0.5 }, { scale: 1 }], { duration: 320, easing: 'ease-out' }); } else b.style.opacity = 0;
}

// ---------- showing what happened ----------
const SHOW = {
  async play({ p, card, color }) {
    let el, there = false; // your own card lies on the pile already
    if (p === ME) { el = hands[ME].find((e) => e.card.id === card.id); hands[ME].splice(hands[ME].indexOf(el), 1); el.classList.remove('mine', 'dim', 'armed'); el.removeAttribute('role'); el.tabIndex = -1; lift = -1; there = el === fly; fly = null; }
    else { el = hands[p].splice(Math.floor(hands[p].length / 2), 1)[0]; el.classList.remove('tiny'); setFace(el, card); }
    const d = heapPos(), big = /\D/.test(card.v);
    if (!there) el.off = { x: Math.random() * 4 - 2, y: Math.random() * 4 - 2 };
    if (p !== ME) requestAnimationFrame(() => el.classList.add('up'));
    if (!there) put(el, { x: d.x + el.off.x, y: d.y + el.off.y, r: Math.random() * 7 - 3.5, s: 1, z: 58 }, { dur: p === ME ? 270 : 400, hop: p === ME ? 6 : 10 });
    p === ME ? layHand() : layRival(p);
    counts();
    await still(there ? Math.max(0, 205 - (performance.now() - flyAt)) : p === ME ? 205 : 320);
    heap.push(el); heap.forEach((e, i) => { e.style.zIndex = 20 + i; });
    while (heap.length > 5) heap.shift().remove();
    sfx.play('slap');
    if (card.c === 'w') { el.querySelector('.front').innerHTML = front(card, color); sfx.play('color'); }
    await still(big ? 160 : 90);
  },
  async stack() { stackBadge(); sfx.play('stack'); await still(260); },
  async reverse() { ring(); sfx.play('reverse'); await still(380); },
  async skip({ p }) { sfx.play('skip'); say(p, 'Skipped'); await still(420); },
  async draw({ p, cards: got, why }) {
    const a = pilePos(), many = got.length > 1;
    if (why === 'penalty') stackBadge();
    for (const c of got) {
      const el = makeCard(p === ME ? c : null);
      put(el, { ...(p === ME && taken ? taken : { x: a.x - 3.6, y: a.y - 6.6 }), r: 0, s: 1, z: 57 }); el.getBoundingClientRect(); taken = null;
      hands[p].push(el); sfx.play('draw');
      if (p === ME) layHand(360, OUT); else { layRival(p, 360); }
      counts(); await still(many ? 105 : 190);
    }
    if (many) await still(260);
  },
  async shuffle() { sfx.play('shuffle'); while (heap.length > 1) heap.shift().remove(); stock.forEach((el, i) => el.firstChild.animate([{ transform: 'none' }, { transform: `translateX(${i % 2 ? 26 : -26}px) rotate(${i % 2 ? 9 : -9}deg)` }, { transform: 'none' }], { duration: 230, iterations: 2 })); await still(460); },
  async call({ p }) { sfx.play('call'); say(p, 'Ichi!'); await still(380); },
  async caught({ p, by }) { sfx.play('caught'); say(by, by === ME ? 'You caught ' + nice(s.players[p].name) + '!' : p === ME ? 'Caught you!' : 'Caught ' + nice(s.players[p].name) + '!'); await still(620); },
  async turn({ p }) {
    seats.forEach((e, i) => e && e.classList.toggle('on', i === p));
    if (p === ME) sfx.play('turn');
  },
  async out({ p, why }) { // left, or did not answer: the cards go back under the pile
    const a = pilePos(); sfx.play('shuffle'); stackBadge();
    if (p !== ME) { say(p, why === 'left' ? 'Left' : why === 'slow' ? 'Too slow' : 'Away'); seats[p].classList.add('gone'); seats[p].classList.remove('on', 'one'); }
    for (const el of hands[p].splice(0)) { put(el, { x: a.x, y: a.y, r: 0, s: p === ME ? 0.6 : 0.32, z: 9 }, { dur: 420 }); setTimeout(() => el.remove(), 400); }
    counts(); await still(560);
  },
  async win({ p }) { sfx.play(p === ME ? 'win' : 'lose'); await still(p === ME ? 900 : 700); },
};
const ready = () => s && s.winner === null && !running && !fly && offer !== 'going'; // a move on its way to the server: your turn is over
const act = (pid, a) => online?.move(a);
function perform(ev) {
  const mine = gen; running++; controls();
  chain = chain.then(async () => {
    for (const e of ev) { if (mine !== gen) return; await SHOW[e.t](e); }
  }).catch((e) => { if (e !== still) console.error(e); }).then(() => { if (mine === gen) { running--; if (!running) settle(); } });
}
function settle() {
  if (!online) return;
  if (!online.same()) { console.warn('resync'); return online.rebuild(); }
  if (s.winner !== null) return finish();
  layHand(); controls();
}
function controls() {
  const on = !!s && s.winner === null, mine = ready() && s.turn === ME;
  $('act').hidden = !on; if (!on) { if (offer) { offer = ''; layStock(); } return; }
  const can = mine ? playable(s, ME) : [];
  const early = mine && s.players[ME].hand.length === 2 && !s.players[ME].called && can.length;
  $('call').hidden = !(early || s.open === ME);
  $('catch').hidden = s.watch || !(s.open !== null && s.open !== ME);
  $('keep').hidden = !(mine && s.drawn !== null);
  const next = mine && s.drawn === null ? (can.length ? 'may' : 'must') : '';
  if (next !== offer) { offer = next; layStock(drawing ? 0 : 260); }
  pile.className = offer === 'must' ? 'hint' : '';
  pile.setAttribute('aria-label', s.pending ? `Take ${s.pending} cards` : 'Draw a card');
  $('say').textContent = s.watch ? 'You’re in the next round' : !mine || s.drawn !== null || !$('call').hidden ? '' : 'Your turn';
  online?.clock();
}

// ---------- your moves ----------
function nudge() { // time is running out: your cards hop, with a knock
  sfx.play('knock');
  if (!calm && !drag && !picking) hands[ME].forEach((el, i) => el.firstChild.animate([{ transform: 'none' }, { transform: 'translateY(-16px)', offset: 0.4 }, { transform: 'none' }], { duration: 340, delay: i * 28, easing: 'ease-in-out' }));
}
function refuse(el) {
  sfx.play('no');
  el?.firstChild.animate([0, -7, 7, -4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 240 });
}
function playCard(el, back) {
  if (!ready() || s.turn !== ME || !canPlay(s, ME, el.card)) { refuse(el); lift = -1; layHand(); return; }
  if (el.card.c !== 'w') return lay(el);
  pickColor(el);
}
// Your card goes to the pile at once, not only when the server has answered: on a slow line it would hang in the air where you let go.
// If the server says no, it comes back to your hand (see `move` in online.js).
function lay(el, color) {
  lift = -1;
  if (ready() && s.turn === ME && act(ME, { t: 'play', card: el.card.id, color })) {
    const d = heapPos(); fly = el; flyAt = performance.now(); el.off = { x: Math.random() * 4 - 2, y: Math.random() * 4 - 2 };
    put(el, { x: d.x + el.off.x, y: d.y + el.off.y, r: Math.random() * 7 - 3.5, s: 1, z: 58 }, { dur: 270, hop: 6 });
    controls();
  }
  layHand();
}
function pickColor(el) {
  picking = el; pickedAt = performance.now(); const d = $('pick'); d.innerHTML = ''; d.hidden = false; lift = -1;
  put(el, { ...el.pose, y: handY() - 30, z: 59 }, { dur: 260, ease: SPRING });
  d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  ORDER4.forEach((c, i) => {
    const b = document.createElement('button');
    b.innerHTML = `<svg viewBox="0 33 100 30" aria-hidden="true" fill="${BRIGHT[c]}">${STROKE}</svg>`; b.setAttribute('aria-label', NAME[c]);
    b.style.transform = `translateY(${(i - 1.5) * 74}px)`;
    b.firstChild.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }], { duration: 240, delay: i * 45, fill: 'backwards', easing: 'cubic-bezier(.4,0,.2,1)' });
    b.onclick = (e) => { e.stopPropagation(); if (tooSoon()) return; picking = null; d.hidden = true; lay(el, c); };
    d.append(b);
  });
}
// The tap that opens the color picker must not also press something in it.
const tooSoon = () => performance.now() - pickedAt < 300;
$('pick').onclick = () => { if (tooSoon()) return; $('pick').hidden = true; picking = null; layHand(); };
const at = (x) => { const { n, gap, x0 } = fan(); return n < 2 ? 0 : Math.max(0, Math.min(n - 1, Math.floor((x - x0 + (gap < W * 0.6 ? W / 2 : gap / 2)) / gap))); };

T.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  const el = e.target.closest?.('.card.mine');
  if (drag && e.isPrimary) release({ pointerId: drag.id }, true); // the phone never said that the last finger went up
  if (!el || el === fly || drag || picking || !s || s.winner !== null) return;
  const i = hands[ME].indexOf(el), was = lift;
  lift = i; drag = { id: e.pointerId, el, x: e.clientX, y: e.clientY, far: 0, on: false, was };
  try { T.setPointerCapture(e.pointerId); } catch {}
  layHand(120, OUT);
});
T.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.far = Math.max(drag.far, Math.hypot(dx, dy));
  if (!drag.on && dy < -26 && (Math.abs(dy) > Math.abs(e.clientX - (drag.lx ?? drag.x)) || dy < -60)) { drag.on = true; drag.el = hands[ME][lift]; }
  if (!drag.on) { const i = at(e.clientX); if (i !== lift && Math.abs(dx) > 8) { lift = i; drag.el = hands[ME][i]; drag.lx = e.clientX; sfx.play('tick'); layHand(130, OUT); } return; }
  if (!hands[ME].includes(drag.el) || drag.el === fly) return;
  const up = e.clientY < handY() - H * 0.78, ok = ready() && s.turn === ME && canPlay(s, ME, drag.el.card);
  drag.up = up; drag.el.classList.toggle('armed', up && ok);
  put(drag.el, { x: e.clientX, y: e.clientY - H * 0.25, r: Math.max(-16, Math.min(16, (e.movementX || 0) * 1.4)), s: 1.12, z: 59 }, { dur: 70 });
});
function release(e, cancel) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null; d.el?.classList.remove('armed');
  if (!hands[ME].includes(d.el)) { lift = -1; return layHand(); }
  if (cancel) { lift = -1; return layHand(); }
  if (d.on) { if (d.up) playCard(d.el); else { lift = -1; layHand(); } return; }
  if (d.far < 10) { // a tap. With many cards the strips get thin, so the first tap only lifts.
    const i = hands[ME].indexOf(d.el);
    if (hands[ME].length < 2 || fan().gap >= 34 || d.was === i) return playCard(d.el);
  }
  layHand();
}
T.addEventListener('pointerup', (e) => release(e, false));
T.addEventListener('pointercancel', (e) => release(e, true));
T.addEventListener('lostpointercapture', (e) => { if (e.target === T) release(e, true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && drag) release({ pointerId: drag.id }, true); });
T.addEventListener('contextmenu', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
pile.onclick = () => { if (!ready() || s.turn !== ME || s.drawn !== null) return refuse(stock[stock.length - 1]); lift = -1; if (act(ME, { t: 'draw' })) { sfx.play('tick'); offer = 'going'; pile.className = $('say').textContent = ''; layStock(180); } layHand(); }; // the card comes out at once and waits there for the server
$('keep').onclick = () => act(ME, { t: 'keep' });
// These go away at the first tap: people tap twice when nothing seems to happen.
for (const t of ['call', 'catch']) $(t).onclick = () => { if ($(t).hidden) return; $(t).hidden = true; act(ME, { t }); };
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || !$('chat').hidden) return;
  if (!s || s.winner !== null || picking || !$('rules').hidden) { if (e.key === 'Escape' && picking) $('pick').click(); return; }
  const n = hands[ME].length;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { lift = lift < 0 ? 0 : (lift + (e.key === 'ArrowRight' ? 1 : n - 1)) % n; layHand(130, OUT); }
  else if ((e.key === 'Enter' || e.key === 'ArrowUp') && document.activeElement.tagName !== 'BUTTON') { const el = document.activeElement.closest?.('.card.mine') || hands[ME][lift]; if (el) playCard(el); }
  else if (e.key === 'd') pile.click();
});

// ---------- start and end ----------
function clear() {
  gen++; chain = Promise.resolve(); running = 0; drag = fly = null; picking = null; lift = -1;
  cards.innerHTML = seatsEl.innerHTML = fx.innerHTML = ''; hands = []; heap = []; stock = []; seats = [];
  $('stack').style.opacity = 0; $('pick').hidden = $('over').hidden = true; pile.className = ''; offer = '';
}
function setSeats() {
  T.classList.remove('idle'); $('home').hidden = $('lobby').hidden = true;
  hands = s.players.map(() => []);
  s.players.forEach((p, i) => {
    if (!i) return;
    const d = node('seat', `<i><u>${face(p)}</u></i><span>${esc(p.name)}</span> <b>0</b>`);
    d.classList.toggle('gone', !!p.gone); seats[i] = d; seatsEl.append(d);
  });
}
async function start(game) {
  const mine = gen; s = game; running++;
  const names = s.players, own = s.players[0].hand, open = top(s);
  setSeats();
  const real = s.turn;
  stock = [0, 1, 2, 3].map(() => makeCard(null));
  layAll(); controls(); sfx.play('shuffle');
  stock.forEach((el, i) => el.firstChild.animate([{ transform: `translateY(${-vh * 0.6}px) ` }, { transform: 'none' }], { duration: 380, delay: i * 50, easing: SPRING, fill: 'backwards' }));
  await sleep(560);
  const a = pilePos(), pace = Math.max(24, 62 - names.length * 5);
  for (let r = 0; r < 7; r++) for (let i = 0; i < names.length; i++) {
    if (mine !== gen) return;
    if (!i && s.watch) continue;
    const el = makeCard(i ? null : own[r]);
    put(el, { x: a.x, y: a.y - 6, s: 1, z: 57 }); el.getBoundingClientRect();
    hands[i].push(el); sfx.play('tick');
    if (i) layRival(i, 330); else layHand(330, OUT);
    counts(); await sleep(pace);
  }
  await sleep(260); if (mine !== gen) return;
  const f = makeCard(open), d = heapPos(); put(f, { x: a.x, y: a.y - 6, s: 1, z: 57 }); f.getBoundingClientRect(); f.classList.add('up');
  put(f, { x: d.x, y: d.y, r: -2, s: 1, z: 20 }, { dur: 380, hop: 10 }); heap.push(f);
  await sleep(320); if (mine !== gen) return;
  sfx.play('slap');
  await sleep(260); if (mine !== gen) return;
  await SHOW.turn({ p: real }); if (mine !== gen) return; running--; if (!running) settle();
}
function finish() {
  controls(); const w = s.winner, name = s.players[w].name;
  const rows = s.players.slice(s.guest ? 1 : 0).map((p) => ({ ...p, won: p.wins })).sort((x, y) => y.won - x.won);
  // Won because nobody else was left: say so, or it looks like a mistake.
  const all = s.players.filter((p, i) => i || !s.guest), out = all.filter((p) => p.gone);
  const why = out.length < all.length - 1 ? '' : all.length > 2 ? 'Everybody else is out' : out[0] === s.players[ME] ? (out[0].gone === 'slow' ? 'You took too long' : 'You were away too long') : nice(out[0].name) + ({ left: ' left', slow: ' took too long' }[out[0].gone] || ' was away too long');
  $('over').innerHTML = `<h2${name.length > 10 && w !== ME ? ' class="long"' : ''}>${w === ME ? 'You win!' : nice(name) + ' wins'}</h2>${why && `<p>${why}</p>`}<ol>${rows.map((p) => `<li data-id="${p.id ?? ''}"><u>${face(p)}</u><b>${esc(p.name)}</b><span>${p.won} ${p.won === 1 ? 'win' : 'wins'}</span></li>`).join('')}</ol><button class="go" id="again">Rematch</button><button class="plain" id="change">Change players</button>`;
  $('over').hidden = false;
  $('over').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
  $('again').onclick = () => online.deal(); $('change').onclick = () => online.lobby();
  online.place();
}
$('leave').onclick = () => online?.leave();
let onBar = () => {};
$('how').onclick = () => { $('rules').hidden = false; }; $('gotit').onclick = () => { $('rules').hidden = true; };
const muteIcon = () => { $('mute').innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5V14.5H7.5L12 18.5V5.5L7.5 9.5Z" fill="currentColor"/>${sfx.muted ? '<path d="M16 9.5 21 14.5M21 9.5 16 14.5"/>' : '<path d="M15.5 9Q17.5 12 15.5 15M18.5 6.5Q22 12 18.5 17.5"/>'}</svg>`; };
$('mute').onclick = () => { sfx.setMuted(!sfx.muted); muteIcon(); sfx.play('tick'); };
addEventListener('resize', () => { if ($('chat').hidden) layAll(); }); // the keyboard must not squeeze the table
document.querySelectorAll('.logo').forEach((e) => { e.innerHTML = STROKE; });
document.querySelectorAll('#kinds li').forEach((e) => { const [c, v] = e.dataset.card.split(' '), i = document.createElement('i'); i.innerHTML = front({ c, v }); e.prepend(i); });
muteIcon();
document.fonts.ready.then(() => layAll());
