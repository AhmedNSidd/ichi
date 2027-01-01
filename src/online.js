// A table of real people. The server decides everything; this file only passes moves on and shows the news.
const VERSION = '/*VERSION*/';
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
let myKey = store('ichi-key');
if (!myKey) { myKey = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join(''); store('ichi-key', myKey); }
const post = async (path, body = {}, ms = 10000) => {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms); // a dead line must not block the game
  const r = await fetch('api/' + path, { method: 'POST', signal: stop.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: myKey, ...body }) }).finally(() => clearTimeout(t));
  const j = await r.json().catch(() => ({ error: 'no answer' }));
  if (!r.ok) throw new Error(j.error);
  return j;
};
// Opened inside Telegram: it tells us who you are, and which table the tapped message belongs to.
const hash = new URLSearchParams(location.hash.slice(1)), tgData = hash.get('tgWebAppData');
const tgStart = tgData && (new URLSearchParams(tgData).get('start_param') || hash.get('tgWebAppStartParam'));
let tg = null;
// Telegram has its own button in that corner: it becomes "back" while you sit at a table, instead of a second X below it.
function back() { if (!tg.isVersionAtLeast('6.1')) return; T.classList.add('tg'); tg.BackButton.onClick(() => $('leave').click()); onBar = () => ($('leave').hidden ? tg.BackButton.hide() : tg.BackButton.show()); onBar(); }
if (tgData) {
  const js = document.createElement('script'); js.src = 'https://telegram.org/js/telegram-web-app.js';
  js.onload = () => { tg = window.Telegram?.WebApp; for (const f of [() => tg.ready(), () => tg.expand(), () => tg.disableVerticalSwipes(), () => tg.setHeaderColor('#10172c'), () => tg.setBackgroundColor('#10172c'), () => tg.setBottomBarColor('#10172c'), back]) try { f(); } catch {} };
  document.head.append(js);
}
// After an update the server has a newer page than the one that is still open: load it, and come back to the same table.
const session = (k, v) => { try { const old = sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else if (v !== undefined) sessionStorage.setItem(k, v); return old; } catch { return undefined; } };
function renew(v, code) {
  if (!v || v === VERSION || session('ichi-version') === v) return false; // tried once already
  if (session('ichi-version', v) === undefined) return false;
  session('ichi-back', code); location.reload(); return true;
}
const address = (code) => { if (!tgData) history.replaceState(null, '', code ? '?t=' + code : location.pathname); };
let toastT;
function toast(t, stay) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); if (!stay) toastT = setTimeout(() => { e.hidden = true; }, 2600); }
const WHY = { 'table is full': 'This table is full', 'no such table': 'This table is closed', 'nobody to play with': 'You need one more player', 'sign in again': 'Close Ichi and open it again', 'too many tables': 'Too many new tables. Try again in a few minutes.' };
const known = (e) => e.message in WHY; // the server said no. Anything else is the connection.
const sorry = (e) => toast(WHY[e.message] || (e.name === 'Error' && e.message !== 'no answer' ? 'That did not work. Try again.' : 'No connection. Try again.'));

// Opening Ichi: the first call can get lost, for example when Telegram closes the old page at the same moment. Try again before asking for a tap.
async function firm(path, body) {
  for (const ms of [3000, 5000, 0]) try { return await post(path, body, ms || undefined); } catch (e) {
    if (known(e) || !ms) throw e;
    if (ms > 3000) toast('Connecting…', true);
    await new Promise((r) => setTimeout(r, ms / 8));
  }
}
// One way in: you always end up at a table. The one you were invited to, the one you were sitting at, or a new one.
async function sit(code) {
  try {
    code ||= (await firm('new', tgData ? { init: tgData } : {})).code;
    const r = await firm(code + '/join', tgData ? { init: tgData } : { name: store('ichi-name') });
    if (r.key) myKey = r.key;
    if ($('toast').textContent === 'Connecting…') $('toast').hidden = true;
  } catch (e) { if (!known(e)) { sorry(e); return door(code); } address(); sorry(e); return code && e.message !== 'sign in again' ? sit() : door(); } // no connection: the same table again, not a new one
  address(code);
  online = table(code);
}
// The door: outside Telegram we have to ask for a name. Inside it only shows up when something went wrong.
function door(code) {
  $('home').hidden = false; $('lobby').hidden = true; $('bar').hidden = false; $('leave').hidden = true;
  $('name').hidden = !!tgData; $('name').value = store('ichi-name') || '';
  $('nameform').onsubmit = (e) => { e.preventDefault(); const n = $('name').value.trim(); if (!tgData) { if (!n) return $('name').focus(); store('ichi-name', n); $('name').blur(); } $('home').hidden = true; sfx.unlock(); sit(code); };
}

function table(code) {
  let who = { seats: [] }, seq = -1, view = null, ends = 0, unread = 0, waiting = false, moves = 0, lost = false, hops = 0, was = 0;
  const pidOf = (id) => (s ? s.players.findIndex((p) => p.id === id) : -1);
  const take = (v) => { view = v; ends = v.left === null ? Infinity : performance.now() + v.left; v.players[0].real = v.players[0].name; v.players[0].name = 'You'; };
  const send = (what, body) => post(`${code}/${what}`, body);
  // For what must arrive on a bad line: tried again quickly, because a dead line gives no answer at all, and a phone may hold several dead ones. `on` says whether it still matters.
  // The server has to take the same thing twice without harm (see `once` in room.js).
  const refused = (e) => e.name === 'Error' && e.message !== 'no answer', token = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  async function sure(what, body, on = () => true, times = [2500, 2500, 2500, 3000, 4000, 6000]) {
    for (let i = 0; ; i++) try { return await post(`${code}/${what}`, body, times[i]); } catch (e) {
      if (ended || refused(e) || i === times.length - 1 || !on()) throw e;
      listen(2000); await new Promise((r) => setTimeout(r, e.name === 'AbortError' ? 100 : 1200)); if (ended || !on()) throw e;
    }
  }

  let live = null, heard = 0, ended = false;
  const gone = () => { if (!lost) { lost = true; toast('Reconnecting…', true); } };
  // The server says something every 5 seconds. A phone that changed networks or slept may not notice that its line is dead.
  function connect() {
    live?.close(); heard = Date.now(); live = new EventSource(`api/${code}/live?key=${myKey}`);
    live.onopen = () => { heard = Date.now(); if (lost) { lost = false; $('toast').hidden = true; } };
    live.onerror = () => { gone(); if (live.readyState === 2) { heard = Date.now() + 60000; regain(); } };
    live.onmessage = ({ data }) => { heard = Date.now(); const m = JSON.parse(data); ON[m.t]?.(m); };
  }
  const listen = (ms) => { if (!ended && Date.now() - heard > ms) { gone(); connect(); } };
  const awake = () => { if (!document.hidden) listen(7000); }, wired = () => listen(2000);
  document.addEventListener('visibilitychange', awake); addEventListener('online', wired);
  // A table from Telegram opens again under the same code, so everybody meets there again.
  async function regain(tries = 12) {
    try { await post(code + '/join', tgData ? { init: tgData } : { name: store('ichi-name') }); if (!ended) connect(); } catch (e) {
      if (ended) return;
      if (!known(e) && tries) return setTimeout(regain, 2500, tries - 1);
      const no = known(e); quit(); if (!no) { sorry(e); return door(code); }
      toast(e.message === 'no such table' ? 'This table was closed' : WHY[e.message]); address(); e.message === 'sign in again' ? door() : sit();
    }
  }
  // Only the clock or the line changed, nothing on the table: then nothing is drawn anew, and a move that is on its way goes on.
  const state = (v) => JSON.stringify([v.turn, v.dir, v.color, v.pending, v.drawn, v.open, v.winner, v.watch, v.discard, v.players.map((p, i) => [p.id, p.called, p.gone, i ? p.hand.length : p.hand])]);
  const ON = {
    hello(m) {
      if (renew(m.v, code)) return;
      who = m; hush(); $('lines').innerHTML = ''; for (const y of m.chat) if (y.id === m.me) unsent.delete(y.once); m.chat.forEach(line); for (const x of unsent.values()) line(x);
      if (computer && m.phase === 'lobby' && m.seats.length === 1) send('bot', { add: true }).catch(() => {});
      computer = false;
      if (!m.view || !m.seated && m.phase !== 'playing') { waiting = false; seq = m.seq; return lobby(); }
      if (seq === m.seq) return; // nothing new: a move that is still on its way goes on
      const was = s && !running && state(view); seq = m.seq; take(m.view);
      if (was && was === state(view)) { s = view; place(); away(); if (!waiting) controls(); return; }
      waiting = false; m.phase === 'lobby' ? lobby() : rebuild();
    },
    who(m) { who = m; if (s && m.phase === 'lobby') { toast('That round is over'); return lobby(); } chairs(); away(); place(); marks(); if (!s && $('lobby').hidden) lobby(); },
    bye() { quit(); address(); sit(); }, // left on another phone
    late({ last }) { toast(last ? 'Time’s up! Miss the next turn too and you’re out' : 'Time’s up! This turn was played for you'); },
    deal(m) { seq = m.seq; waiting = false; take(m.view); clear(); $('lobby').hidden = $('rules').hidden = $('tip').hidden = true; $('emotes').hidden = $('aim').hidden = true; if (document.hidden) return rebuild(); chain = start(view); place(); away(); },
    ev(m) {
      const played = s && !s.watch; seq = m.seq; take(m.view); s = view; if (m.ev.some((e) => ['play', 'turn', 'out', 'win'].includes(e.t) || e.t === 'draw' && e.why === 'turn')) waiting = false; // not at a call or a catch: your card may still be on its way
      if (played && s.watch) { toast(`You ${s.players[ME].gone === 'slow' ? 'took too long' : 'were away'}, so you’re out of this round`); place(); }
      // Back from another app: show how things stand, not everything that happened meanwhile.
      if (document.hidden || running > 6) { if (s.turn === ME && s.winner === null && m.ev.some((x) => x.t === 'turn')) sfx.play('turn'); return rebuild(); }
      if (picking && (s.turn !== ME || s.winner !== null)) { picking = null; $('pick').hidden = true; }
      const e = m.ev[0], mine = e?.t === 'draw' && e.p === ME && ['turn', 'penalty'].includes(e.why);
      if (mine) { taken = topPose(); drawing = true; }
      perform(m.ev); drawing = false;
    },
    emote({ id, e, to }) {
      const p = pidOf(id); if (to !== undefined) { const q = pidOf(to); if (p >= 0 && q >= 0) toss(p, q); return; }
      sfx.play('tick'); if (p >= 0) emote(p, e);
    },
    typing({ id }) { if (id !== who.me) writes(id); },
    chat({ m }) {
      hush(m.id); if (m.id === who.me && m.once) { unsent.delete(m.once); $('lines').querySelector(`[data-once="${CSS.escape(m.once)}"]`)?.remove(); } line(m); if (m.id === who.me) return;
      sfx.play('tick');
      if (!$('chat').hidden && !shut) return;
      unread++; dot();
      const p = pidOf(m.id); if (p > 0 && $('lobby').hidden && $('over').hidden) hint(p, m.text);
    },
  };

  // ---------- keeping the table true to the server ----------
  const ids = (a) => a.map((c) => c.id).sort((a, b) => a - b).join();
  const same = () => ids(hands[ME].map((e) => e.card)) === ids(s.players[ME].hand) && s.players.every((p, i) => !i || p.hand.length === hands[i].length);
  function rebuild() { // after a lost connection: put everything where it belongs, without the show
    clear(); s = view; $('rules').hidden = true; setSeats();
    s.players.forEach((p, i) => p.hand.forEach((c) => hands[i].push(makeCard(i ? null : c))));
    stock = [0, 1, 2, 3].map(() => makeCard(null));
    const f = makeCard(top(s), true); f.querySelector('.front').innerHTML = front(top(s), top(s).c === 'w' ? s.color : undefined);
    put(f, { ...heapPos(), r: -2, s: 1, z: 20 }); heap.push(f);
    layAll(); counts(); stackBadge(); seats.forEach((e, i) => e && e.classList.toggle('on', i === s.turn));
    place(); away(); settle();
  }
  // The final screen: who already wants a rematch.
  let begins = 0;
  function marks() {
    begins = who.starts === null || who.starts === undefined ? 0 : performance.now() + who.starts;
    if (who.phase !== 'over') return;
    // Whoever came during the round, or since, is on the list too.
    const list = $('over').querySelector('ol'), rows = () => [...list?.children || []];
    for (const li of rows()) if (li.dataset.came && !who.seats.some((x) => x.id === +li.dataset.id)) li.remove();
    if (list) for (const x of who.seats) if (!rows().some((li) => +li.dataset.id === x.id)) {
      const li = document.createElement('li'); li.dataset.id = x.id; li.dataset.came = 1;
      li.innerHTML = `<u>${face(x)}</u><b>${x.id === who.me ? 'You' : esc(x.name)}</b><span>${x.wins ? x.wins + (x.wins === 1 ? ' win' : ' wins') : 'Joining'}</span>`; list.append(li);
    }
    for (const li of $('over').querySelectorAll('li')) { const x = who.seats.find((y) => y.id === +li.dataset.id); li.classList.toggle('ready', !!x?.ready); li.classList.toggle('gone', !x || !x.here); }
    waitText();
  }
  function waitText() {
    if (who.phase !== 'over') return;
    const mine = who.seats.find((x) => x.id === who.me)?.ready, left = Math.max(0, Math.ceil((begins - performance.now()) / 1000));
    const text = !mine ? (who.seated ? 'Rematch' : 'Play') : begins ? `Starting in ${left}` : 'Waiting for the others';
    // Nobody is left to play with: back to the table, where others can join and computers can be added.
    const alone = !who.seats.some((x) => x.id !== who.me && x.here);
    if ($('change')) $('change').hidden = alone;
    if (alone && $('again')) { $('again').textContent = 'Back to the table'; $('again').classList.remove('wait'); $('again').onclick = lobby; return; }
    if ($('again')) $('again').onclick = deal;
    for (const b of [$('again'), $('start')]) if (b) { b.textContent = text; b.classList.toggle('wait', !!mine); }
  }
  function away() { who.seats.forEach((x) => { const p = pidOf(x.id); if (p > 0) seats[p]?.classList.toggle('away', !x.here); }); if (s) s.players.forEach((p, i) => { if (i && !who.seats.some((x) => x.id === p.id)) seats[i]?.classList.add('away'); }); }

  // ---------- lobby ----------
  function lobby() { clear(); s = null; T.classList.add('idle'); $('home').hidden = true; $('lobby').hidden = false; controls(); chairs(); place(); }
  function chairs() {
    const list = who.seats, wait = who.phase === 'playing' && !who.seated, enough = list.filter((x) => x.here).length > 1;
    $('next').hidden = !wait;
    $('chairs').innerHTML = '';
    for (const x of list) {
      const b = node('chair' + (x.here ? '' : ' away'), `<u>${face(x)}</u><span>${x.id === who.me ? 'You' : esc(x.name)}</span>`);
      if (x.bot && !wait) { const k = document.createElement('button'); k.textContent = '×'; k.setAttribute('aria-label', `Remove ${x.name}`); k.onclick = () => send('bot', { id: x.id }).catch(sorry); b.append(k); }
      $('chairs').append(b);
    }
    if (!wait && list.length < 7) { const b = document.createElement('button'); b.className = 'chair add'; b.innerHTML = '<u>+</u><span>Computer</span>'; b.onclick = () => { sfx.play('tick'); send('bot', { add: true }).catch(sorry); }; $('chairs').append(b); }
    // One big button: whatever comes next.
    $('start').hidden = wait || !enough; $('invite').hidden = !!tgData || list.length >= 7; $('invite').className = enough || wait ? 'plain' : 'go';
    const chat = store('ichi-chat') === code; // a full table, or a private one with a computer, has nothing left to say
    $('alone').hidden = !tgData || wait || list.length >= 7 || enough && !chat;
    $('alone').textContent = !chat ? 'To play with friends, send /ichi in your group' : enough ? 'Others can still join from the chat' : 'Waiting for others to join from the chat'; if (who.phase === 'over') waitText(); else { $('start').textContent = 'Deal'; $('start').classList.remove('wait'); }
  }
  let dealing = false;
  function deal() { // the button answers at once, also when the server takes its time
    if (dealing) return; dealing = true; const me = who.seats.find((x) => x.id === who.me);
    if (who.phase === 'over' && me) { me.ready = true; marks(); } else $('start').classList.add('wait');
    sure('deal', {}, () => who.phase !== 'playing').catch((e) => { // refused: somebody else dealt at the same moment
      if (ended || e.message === 'a round is going on' || who.phase === 'playing') return;
      if (me) me.ready = false; $('start').classList.remove('wait'); marks(); sorry(e);
    }).finally(() => { dealing = false; });
  }
  $('start').onclick = () => { sfx.unlock(); deal(); };
  // In Telegram a game belongs to the chat where /ichi was typed. Only the plain web page has a link to pass on.
  $('invite').onclick = async () => { const url = location.origin + location.pathname + '?t=' + code; try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast(url); } };

  // ---------- emotes and chat ----------
  // Talking and leaving only make sense when there is somebody else.
  const company = () => who.seats.some((x) => !x.bot && x.id !== who.me);
  function place() {
    $('leave').hidden = !$('lobby').hidden && !company(); onBar();
    const low = !$('lobby').hidden || !$('over').hidden; $('talk').hidden = !company() && !$('lines').children.length; eyes(); if (company()) dress(); $('talk').className = low ? 'low' : ''; $('feel').hidden = low || !!s?.watch; if (low) $('emotes').hidden = $('aim').hidden = true; if (!$('over').hidden) marks();
  }
  function dot() { const e = $('write').querySelector('em'); e.hidden = !unread; e.textContent = unread > 9 ? '9+' : unread; }
  function line(m) {
    const li = document.createElement('li'), b = document.createElement('b'), t = document.createElement('time'), box = $('lines');
    b.textContent = m.id === who.me ? 'You' : m.name; if (m.id === who.me) li.className = 'me';
    if (unsent.has(m.once)) { li.dataset.once = m.once; li.classList.add('going'); }
    t.textContent = new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const say = document.createElement('bdi'); say.textContent = m.text; li.append(b, say, t); box.insertBefore(li, box.querySelector('.writes'));
    while (box.children.length > 80) box.firstChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  function hint(p, text) {
    fx.querySelector(`.said[data-p="${p}"]`)?.remove();
    const c = seatPos(p), d = node('said'); d.dataset.p = p; const q = document.createElement('p'); q.dir = 'auto'; q.textContent = text; d.append(q); fx.append(d);
    const w = d.offsetWidth, x = Math.max(8, Math.min(vw - w - 8, c.x - w / 2)); d.style.transform = `translate(${x}px,${c.y + 42}px)`;
    d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); setTimeout(() => d.remove(), 2600 + Math.min(2600, text.length * 45));
  }
  // Somebody is typing: three moving dots, in the chat and at their place on the table, until the message comes or they stop.
  const writers = new Map();
  let typed = 0;
  function hush(id) {
    if (id === undefined) return [...writers.keys()].forEach((x) => hush(x));
    clearTimeout(writers.get(id)); writers.delete(id);
    document.querySelectorAll(`.writes[data-id="${+id}"]`).forEach((e) => e.remove());
  }
  function writes(id) {
    const x = who.seats.find((y) => y.id === id); if (!x) return;
    clearTimeout(writers.get(id)); writers.set(id, setTimeout(hush, 4500, id));
    const dots = '<i class="dots"><s></s><s></s><s></s></i>', box = $('lines'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    if (!box.querySelector(`.writes[data-id="${id}"]`)) { const li = document.createElement('li'); li.className = 'writes'; li.dataset.id = id; li.setAttribute('aria-label', x.name + ' is typing'); li.innerHTML = `<b>${esc(x.name)}</b>${dots}`; box.append(li); if (low) bottom(); }
    const p = pidOf(id); if (p < 1 || !$('lobby').hidden || !$('over').hidden || fx.querySelector(`.said[data-p="${p}"]`)) return;
    const c = seatPos(p), d = node('said writes', dots); d.dataset.p = p; d.dataset.id = id; fx.append(d);
    d.style.transform = `translate(${Math.max(8, Math.min(vw - d.offsetWidth - 8, c.x - d.offsetWidth / 2))}px,${c.y + 47}px)`; d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  }
  $('text').oninput = () => { const now = Date.now(); if (now - typed < 2500 || !$('text').value.trim() || !company()) return; typed = now; send('typing').catch(() => {}); };
  $('emotes').innerHTML = '';
  for (const e of Object.keys(FACES)) { const b = document.createElement('button'); b.setAttribute('aria-label', e); b.textContent = e; b.onclick = () => { $('emotes').hidden = true; feel(e); }; $('emotes').append(b); }
  { const b = document.createElement('button'); b.id = 'throw'; b.setAttribute('aria-label', 'Throw a chappal'); b.innerHTML = CHAPPAL; b.onclick = () => { $('emotes').hidden = true; aim(); }; $('emotes').append(b); }
  // The server takes one emote every 1.2 seconds. A second tap right after the first waits for its turn instead of getting lost.
  let next = 0;
  function feel(e, to) { const now = Date.now(); next = Math.max(now, next); setTimeout(() => { if (!ended) send('emote', { e, to }).catch(() => {}); }, next - now); next += 1400; }
  // With one other player the chappal flies at once. With more, their pictures light up and one of them is tapped.
  function aim() {
    if (!s) return; const list = s.players.map((_, i) => i).filter((i) => i !== 0 && !s.players[i].gone), to = (i) => feel('🩴', s.players[i].id), box = $('aim');
    if (list.length < 2) return list.forEach(to);
    box.replaceChildren(...list.map((i) => { const b = document.createElement('button'), c = seatPos(i); b.style.left = c.x + 'px'; b.style.top = c.y - 3 + 'px'; b.setAttribute('aria-label', s.players[i].name); b.onclick = () => to(i); return b; }));
    box.hidden = false; toast('Who gets it?'); addEventListener('resize', () => { box.hidden = true; }, { once: true });
  }
  $('aim').onclick = (e) => { e.stopPropagation(); $('aim').hidden = $('toast').hidden = true; }; // anywhere else: changed your mind
  // The menu shows a still picture of every face at its clearest moment: many of them begin as a plain smile. The moving ones (3 MB together)
  // are fetched ahead for the table. On a slow line the phone's own emoji stands there until each picture has arrived.
  function dress() {
    for (const b of $('emotes').children) {
      if (b.id === 'throw' || b.dataset.film) continue;
      const e = b.getAttribute('aria-label'), i = new Image(); b.dataset.film = 1; i.alt = ''; i.draggable = false;
      i.onload = () => { b.replaceChildren(i); film(e); }; i.onerror = () => { delete b.dataset.film; }; i.src = `e/${FACES[e]}-still.webp`;
    }
  }
  document.onpointerdown = (e) => { if (!$('emotes').hidden && !e.target.closest('#emotes, #feel')) $('emotes').hidden = true; };
  $('feel').onclick = () => { const e = $('emotes'); e.hidden = !e.hidden; e.style.top = Math.max(8, parseFloat($('talk').style.top) - e.offsetHeight - 6) + 'px'; };
  // Who is watching: the number for everybody, the names at a tap.
  const watchers = () => who.seats.filter((x) => x.watch);
  function eyes() { const n = s ? watchers().length : 0; $('eyes').hidden = !n; $('eyes').querySelector('b').textContent = n; }
  $('eyes').onclick = () => toast('Watching: ' + watchers().map((x) => (x.id === who.me ? 'you' : x.name)).join(', '));
  // The chat glides together with the phone's keyboard. The phone reports the keyboard's size late and in jumps,
  // so the last known size is used at once when typing starts or ends, and corrected if it turns out different.
  const vv = window.visualViewport, typing = () => document.activeElement === $('text');
  let full = 0, tall = 0, wide = 0, keys = +store('ichi-keys') || 300, since = 0, shut = 0;
  // Phones do it in two ways: on some the keyboard covers the page, on others it makes the page itself smaller.
  // The second kind may also scroll the whole table to show the field, which would push the chat's X off the screen.
  function still() {
    if (T.scrollTop) T.scrollTop = 0; if (document.scrollingElement.scrollTop) window.scrollTo(0, 0);
    const h = T.clientHeight; if (T.clientWidth !== wide) { wide = T.clientWidth; tall = 0; } tall = Math.max(tall, h);
    return h;
  }
  still(); T.onscroll = still;
  function raise(kb) {
    const room = full - kb, box = $('chatbox');
    const top = kb && vv ? Math.max(0, vv.offsetTop) : 0; // the top of the chat always stays in sight
    box.style.height = Math.min(Math.max(260, Math.min(full * 0.58, 440)), kb ? Math.max(room - 110, 190) : room - 10, Math.max(room - top - 4, 120)) + 'px';
    box.style.transform = `translateY(${-kb}px)`; box.classList.toggle('typing', kb > 0);
  }
  function fit() {
    const h = still(); if ($('chat').hidden || shut) return;
    if (!typing() || h > full) { full = h; $('chat').style.height = h + 'px'; }
    if (!typing()) return raise(0);
    const kb = vv ? Math.max(0, Math.round(full - vv.offsetTop - vv.height)) : 0;
    if (kb > 120) { if (kb !== keys) { keys = kb; store('ichi-keys', kb); } raise(kb); } else if (performance.now() - since > 700) raise(0); // a real keyboard at a desk
  }
  function bottom() { $('lines').scrollTop = $('lines').scrollHeight; }
  function talk(on) {
    $('emotes').hidden = true; clearTimeout(shut); shut = 0;
    if (on) {
      full = still(); $('chat').style.height = full + 'px'; $('chat').classList.remove('out'); $('chat').hidden = false;
      unread = 0; dot(); raise(0); bottom(); clock();
      if (!matchMedia('(pointer: coarse)').matches) $('text').focus();
    } else {
      $('chat').classList.add('out'); $('text').blur();
      shut = setTimeout(() => { shut = 0; $('chat').hidden = true; $('chat').classList.remove('out'); if (T.clientWidth !== vw || T.clientHeight !== vh) layAll(); }, 260);
    }
  }
  $('text').onfocus = () => { since = performance.now(); if (still() > tall - 120 && matchMedia('(pointer: coarse)').matches) raise(keys); setTimeout(fit, 750); };
  $('text').onblur = () => { if (!shut && !$('chat').classList.contains('out')) raise(0); };
  $('write').onclick = () => talk(true); $('chatx').onclick = () => talk(false);
  $('chat').onclick = (e) => { if (e.target === $('chat')) talk(false); else if (e.target.closest('#lines, #chat header') && !String(getSelection())) $('text').blur(); };
  // Your message stands there at once, a little fainter until it has arrived. A bad line is tried again; the server takes each message only once.
  const unsent = new Map();
  async function deliver(text) {
    const once = token(); unsent.set(once, { id: who.me, text, at: Date.now(), once }); line(unsent.get(once));
    try {
      await sure('chat', { text, once }, () => unsent.has(once)); setTimeout(() => { if (!ended && unsent.has(once)) connect(); }, 900); // arrived, but no news of it: a dead line
    } catch (x) {
      if (ended || !unsent.has(once)) return;
      unsent.delete(once); $('lines').querySelector(`[data-once="${once}"]`)?.remove();
      if (!$('text').value) $('text').value = text; toast(x.message === 'too fast' ? 'Slow down a little' : 'Not sent. Try again.');
    }
  }
  function speak() {
    const text = $('text').value.trim(); if (!text) return;
    $('text').value = ''; typed = 0; deliver(text);
  }
  // Not sent as a form: that makes iPhones close the keyboard after every message.
  $('text').onkeydown = (e) => { if (e.key === 'Escape') talk(false); if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); speak(); } };
  $('chatform').onsubmit = (e) => { e.preventDefault(); speak(); };
  const go = $('chatform').querySelector('button');
  go.onpointerdown = go.onmousedown = (e) => e.preventDefault(); // pressing it must not take the keyboard away
  go.ontouchend = (e) => { e.preventDefault(); speak(); };
  vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);

  // ---------- your moves ----------
  function clock() { // speaks up when time is running out: at 15 and at 5 seconds your cards hop. On the last chance it says so all the time.
    const mine = s && s.winner === null && s.turn === ME && ready(), n = Math.ceil((ends - performance.now()) / 1000);
    waitText();
    const last = mine && s.last && !s.watch, left = n <= 15 ? ` · ${Math.max(0, n)}` : '', text = !mine || s.watch ? '' : 'Your turn' + (last ? '' : left);
    $('chatturn').textContent = text;
    if (text && n <= 15) $('say').textContent = text;
    $('warn').hidden = !last; if (last) $('warn').textContent = `Play or you’re out${left}`;
    const near = warnAt && $('emotes').hidden && $('chat').hidden; $('warn').className = near ? 'near' : ''; $('warn').style.top = near ? warnAt + 'px' : ''; T.classList.toggle('warned', !!(last && near)); // close to the cards, unless something is open there
    if (!text || n > was + 1) hops = 0; // another turn
    was = n; const due = !text || n > 15 ? 0 : n > 5 ? 1 : 2; if (due > hops) { hops = due; nudge(); }
  }
  const tick = setInterval(() => { clock(); listen(13000); }, 500);
  function move(a) {
    const turn = !['call', 'catch'].includes(a.t);
    if (turn && waiting) return false;
    if (turn) { waiting = true; moves++; }
    const mine = moves;
    // The server took the move, but the news of it does not come: the line is dead without the phone knowing. Get a new one at once.
    sure('move', { a, once: token() }, () => mine === moves && (waiting || !turn)).then((r) => { if (r.seq > seq) setTimeout(() => { if (!ended && r.seq > seq) connect(); }, 900); }).catch((e) => {
      if (ended || mine !== moves || turn && !waiting) return; // the news of it was faster than the answer
      if (!refused(e)) { sorry(e); listen(2000); } else connect(); // refused: the table is not as it looks here, so fetch it
      if (!turn) return;
      waiting = false; fly = null; if (offer === 'going') offer = ''; if (s && hands[ME]) { lift = -1; layHand(); controls(); }
    });
    return true;
  }
  function quit() { ended = true; hush(); live?.close(); document.removeEventListener('visibilitychange', awake); removeEventListener('online', wired); clearInterval(tick); vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit); clearTimeout(shut); T.onscroll = null; $('chat').classList.remove('out'); $('text').blur(); online = null; clear(); s = null; T.classList.add('idle'); $('talk').hidden = $('emotes').hidden = $('chat').hidden = $('lobby').hidden = $('warn').hidden = true; T.classList.remove('warned'); }
  function leave() {
    if (!$('chat').hidden && !shut) return talk(false); // Telegram's Back button closes the chat first
    const go = async () => { address(); const left = send('leave').catch(() => {}); quit(); await left; sit(); };
    if (!s || s.watch || s.winner !== null || !company()) return go();
    const rest = s.players.filter((p, i) => i && !p.gone), people = rest.filter((p) => who.seats.some((x) => x.id === p.id && !x.bot));
    const ask = 'Leave this game? ' + (!people.length ? 'That ends the round.' : rest.length === 1 ? `Then ${rest[0].name} wins.` : 'The round goes on without you.');
    if (tg?.isVersionAtLeast('6.2')) tg.showConfirm(ask, (yes) => yes && go()); else if (confirm(ask)) go();
  }
  connect();
  return { move, same, rebuild, lobby, leave, clock, place, deal };
}

const DONATE = '/*DONATE*/'; $('heart').hidden = !DONATE.startsWith('https://'); // whoever runs the game may set a tip link
$('heart').onclick = () => { $('tip').hidden = false; }; $('tipno').onclick = () => { $('tip').hidden = true; };
$('tipgo').onclick = () => { $('tip').hidden = true; if (tg) tg.openLink(DONATE); else window.open(DONATE, '_blank', 'noopener'); };
const asked = session('ichi-back', null) || (tgData ? tgStart : new URLSearchParams(location.search).get('t')), wanted = /^[a-z0-9]{4,12}$/.test(asked || '') ? asked : undefined;
if (tgData && wanted && wanted === tgStart) store('ichi-chat', wanted);
let computer = !!tgData && !wanted && new URLSearchParams(location.search).has('computer'); // opened with "Play against the computer"
layAll(); if (tgData || store('ichi-name')) sit(wanted); else door(wanted);
