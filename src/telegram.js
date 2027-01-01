// Telegram: who is playing (signed by Telegram, so nobody can pretend) and the bot that hands out tables.
import { createHmac, timingSafeEqual, randomInt } from 'node:crypto';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { MAX } from './room.js';
setDefaultAutoSelectFamilyAttemptTimeout(3000); // Node gives up on an address after 250 ms, too short for Telegram from here
const mac = (key, text) => createHmac('sha256', key).update(text).digest();
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
export const CHAT_TABLE = /^g[a-z0-9]{9}$/; // tables that belong to a message in a chat: made again when somebody taps it later
export const chatTable = () => 'g' + Array.from({ length: 9 }, () => ABC[randomInt(ABC.length)]).join('');

export function person(init, token, now = Date.now()) {
  const q = new URLSearchParams(String(init)), hex = q.get('hash') || '', given = Buffer.from(/^[0-9a-f]{64}$/.test(hex) ? hex : '', 'hex');
  q.delete('hash');
  const text = [...q].map(([k, v]) => `${k}=${v}`).sort().join('\n'), good = mac(mac('WebAppData', token), text);
  if (given.length !== good.length || !timingSafeEqual(given, good)) throw new Error('sign in again');
  if (now / 1000 - q.get('auth_date') > 86400) throw new Error('sign in again');
  const u = JSON.parse(q.get('user') || '{}');
  if (!Number.isSafeInteger(u.id)) throw new Error('sign in again');
  return { key: mac(token, 'chair ' + u.id).toString('hex').slice(0, 48), name: u.first_name || u.username || 'Player', pic: /^https:\/\/t\.me\/i\/userpic\/[\w./-]+$/.test(u.photo_url || '') ? u.photo_url : null };
}

const ABOUT = 'Match the color or the number, hit your friends with a +4, and don’t forget to call “Ichi!” on your last card.';

// Now and then a connection does not come about, or a kept one was closed by the other side. Then we try again:
// at worst Telegram gets the same thing twice, which is better than a player who gets no answer.
const NOLINE = ['ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'ECONNREFUSED', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'];
export async function reach(url, o, tries = 3, get = fetch) {
  for (;;) try { return await get(url, o); } catch (e) {
    if (--tries < 1 || !NOLINE.includes(e.cause?.code)) { if (e.cause?.code) e.message += ` (${e.cause.code})`; throw e; }
    await new Promise((r) => setTimeout(r, 200));
  }
}

const html = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
export function caption(by, room) {
  const b = (x) => `<b>${html(x.name)}</b>`, here = room ? room.seats.filter((x) => !x.out && room.here(x)) : [], people = here.some((x) => !x.bot);
  if (room?.phase === 'playing') return { text: `<b>Ichi is on!</b>\n${room.table.map(b).join(', ')}`, button: 'Join the next round' };
  if (room?.phase === 'over') {
    const rows = [...new Set([...room.table, ...here])].sort((x, y) => y.wins - x.wins);
    return { text: `🏆 ${b(room.last)} won the game!\n\n<b>Scoreboard</b>\n${rows.map((x, i) => `${i + 1}. ${html(x.name)} – <b>${x.wins}</b> ${x.wins === 1 ? 'win' : 'wins'}`).join('\n')}`, button: 'Play again' };
  }
  const start = by ? `<b>${html(by)} started a game of Ichi!</b>` : '<b>Let’s play Ichi!</b>';
  return { text: start + (people ? `\nAt the table: ${here.map(b).join(', ')}` : '\nWho’s in?'), button: 'Join the table' };
}

export function startBot({ token, page, donate = '', saved = [], rooms = new Map(), log = console.log }) {
  const api = async (method, body = {}, ms = 15000) => {
    const r = await reach(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const j = await r.json();
    if (!j.ok) throw Object.assign(new Error(`${method}: ${j.description}`), { again: j.parameters?.retry_after });
    return j.result;
  };
  let me = '', on = true, from = 0;
  // A message in a chat that belongs to a table. It is kept up to date: who sits there, who plays, who won.
  const posts = new Map(); // table -> { by, refs: where the message was sent, shown: its text }
  for (const [code, p] of saved) posts.set(code, { ...p, room: rooms.get(code) || null });
  // A code for the group a table was sent to, so that groups can be counted without knowing them. '' when it was opened anywhere else.
  const where = (code) => { const c = posts.get(code)?.refs.find((r) => r.chat_id)?.chat_id; return c ? mac(token, 'group ' + c).toString('hex').slice(0, 12) : ''; };
  const save = () => [...posts].map(([code, { by, refs, shown, plain }]) => [code, { by, refs, shown, plain }]);
  // Every letter typed after @the-bot asks for a table. When there are too many: first the ones that were never sent, then the ones nobody sits at.
  const spare = (f) => [...posts].find(([, p]) => f(p))?.[0];
  const post = (code, by) => { if (!posts.has(code)) { if (posts.size > 500) posts.delete(spare((p) => !p.refs.length) || spare((p) => !p.room?.anyone) || posts.keys().next().value); posts.set(code, { by, refs: [], room: null, made: Date.now() }); } return posts.get(code); };
  // The picture is a link preview, and groups can forbid those ("Embed Links"). Telegram then refuses the whole message, so there it goes without (plain).
  const look = (code, plain) => {
    const p = posts.get(code), c = caption(p?.by, p?.room);
    return { text: c.text, parse_mode: 'HTML', link_preview_options: plain ? { is_disabled: true } : { url: page + 'banner.jpg', prefer_large_media: true, show_above_text: true }, reply_markup: { inline_keyboard: [[{ text: c.button, url: `https://t.me/${me}?startapp=${code}` }]] } };
  };
  async function refresh(code) {
    const p = posts.get(code); if (!p) return;
    p.t = null; const now = look(code), text = now.text + now.reply_markup.inline_keyboard[0][0].text;
    if (text === p.shown) return;
    p.shown = text; p.at = Date.now();
    for (const { plain, ...ref } of p.refs) await api('editMessageText', { ...ref, ...now, ...(plain && { link_preview_options: look(code, true).link_preview_options }) }).catch((e) => {
      if (/not modified/.test(e.message)) return;
      log('bot:', e.message);
      if (on && (e.again || !/^editMessageText:/.test(e.message)) && (p.tries = (p.tries || 0) + 1) < 6) { p.shown = ''; p.t ||= setTimeout(refresh, ((e.again || 5) + 1) * 1000, code); } // too many at once, or no connection: later
    });
    if (!p.t) p.tries = 0;
  }
  // Telegram allows about 20 changes a minute in a group, so quick changes are taken together.
  function changed(room) {
    const p = posts.get(room.code); if (!p) return;
    p.room = room; if (!p.t && p.refs.length) p.t = setTimeout(refresh, Math.max(1200, (p.at || 0) + 4000 * p.refs.length - Date.now()), room.code);
  }
  function closed(code) { const p = posts.get(code); if (p && p.room?.phase !== 'over') { p.room = null; p.t ||= setTimeout(refresh, 100, code); } } // everybody went away long ago
  // One group, one table: whoever sends /ichi while friends sit at a table, or right after somebody else did, gets that table. A full one stays among itself.
  const going = (chat) => [...posts].findLast(([, p]) => p.refs.some((r) => r.chat_id === chat) && (p.room ? p.room.anyone && p.room.seats.filter((x) => !x.out).length < MAX : Date.now() - p.made < 180000))?.[0];
  const keep = (code, by, ref) => { const p = post(code, by); p.refs.push(ref); if (p.room) { p.shown = ''; changed(p.room); } else p.shown = look(code).text + look(code).reply_markup.inline_keyboard[0][0].text; };
  const article = (code, plain) => { const { text, reply_markup, ...rest } = look(code, plain); return { type: 'article', id: code, title: 'Play Ichi', description: 'Tap here to send it to this chat', thumbnail_url: page + 'icon.png', thumbnail_width: 512, thumbnail_height: 512, input_message_content: { message_text: text, ...rest }, reply_markup }; };
  async function news(u) {
    // Here Telegram only tells the kind of chat, not which one or what it allows: in groups always without the picture.
    if (u.inline_query) { const code = chatTable(), plain = !['sender', 'private', 'channel'].includes(u.inline_query.chat_type); post(code, u.inline_query.from.first_name).plain = plain; return api('answerInlineQuery', { inline_query_id: u.inline_query.id, cache_time: 0, is_personal: true, results: [article(code, plain)] }); }
    if (u.chosen_inline_result) { const c = u.chosen_inline_result; return c.inline_message_id && CHAT_TABLE.test(c.result_id) && keep(c.result_id, c.from.first_name, { inline_message_id: c.inline_message_id, plain: posts.get(c.result_id)?.plain ?? true }); }
    const m = u.message, word = m?.text?.match(/^\/(\w+)(?:@(\w+))?/);
    if (!word || (word[2] && word[2].toLowerCase() !== me.toLowerCase())) return;
    if (m.chat.type !== 'private') {
      if (!['play', 'ichi'].includes(word[1].toLowerCase()) && !(word[1] === 'start' && /start(@\w+)? play$/i.test(m.text))) return; // "/start play" is what Telegram sends for the "add me to your group" link. /play stays for groups that know it, but other game bots have one too
      let plain = (await api('getChat', { chat_id: m.chat.id }, 4000).catch(() => null))?.permissions?.can_add_web_page_previews === false;
      const code = going(m.chat.id) || chatTable(), by = m.from?.first_name; post(code, by);
      const send = () => api('sendMessage', { chat_id: m.chat.id, message_thread_id: m.is_topic_message ? m.message_thread_id : undefined, ...look(code, plain) });
      const sent = await send().catch((e) => { if (plain || e.again || !/^sendMessage:/.test(e.message)) throw e; plain = true; return send(); }); // refused: once more without the picture
      return keep(code, by, { chat_id: m.chat.id, message_id: sent.message_id, plain });
    }
    if (word[1] === 'donate' && donate) return api('sendMessage', { chat_id: m.chat.id, text: 'Ichi is free and stays free. If you’d like to chip in: ' + donate, link_preview_options: { is_disabled: true } });
    return api('sendMessage', { chat_id: m.chat.id, text: ABOUT + '\n\nIn a group, send /ichi to start a game.', parse_mode: 'HTML', link_preview_options: { url: page + 'banner.jpg', prefer_large_media: true, show_above_text: true }, reply_markup: { inline_keyboard: [
      [{ text: 'Play against the computer', web_app: { url: page + '?computer' } }], // a computer already sits there
      [{ text: 'Play with a friend', switch_inline_query_chosen_chat: { query: '', allow_user_chats: true } }], // choose a person, and the table goes to the chat with them
      [{ text: 'Play in a group', url: `https://t.me/${me}?startgroup=play` }], // choose a group: the bot joins it and starts a game
    ] } });
  }
  (async () => {
    while (on && !me) try {
      me = (await api('getMe')).username;
      const play = { command: 'play', description: 'Play Ichi' };
      await api('setMyCommands', { commands: [{ command: 'ichi', description: 'Start a game of Ichi' }] });
      await api('setMyCommands', { commands: donate ? [play, { command: 'donate', description: 'Support Ichi' }] : [play], scope: { type: 'all_private_chats' } }); // never in groups
      await api('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Play', web_app: { url: page } } });
      await api('setMyShortDescription', { short_description: 'A quick card game for 2 to 7 players. Add me to your group and send /ichi.' });
      await api('setMyDescription', { description: ABOUT + '\n\nPlay with friends in a group, with one friend in your private chat, or against the computer. For 2 to 7 players.' });
      log('Bot @' + me); for (const r of rooms.values()) changed(r);
    } catch (e) { me = ''; log('bot start:', e.message); await new Promise((r) => setTimeout(r, 10000)); }
    while (on) try {
      for (const u of await api('getUpdates', { offset: from, timeout: 50, allowed_updates: ['message', 'inline_query', 'chosen_inline_result'] }, 65000)) { from = u.update_id + 1; news(u).catch((e) => log('bot:', e.message)); }
    } catch (e) { if (on) { log('bot news:', e.message); await new Promise((r) => setTimeout(r, 5000)); } }
  })();
  // Before a restart: tables only live in memory, so no message may keep saying that a round is going on.
  async function stop() { on = false; await Promise.all([...posts.keys()].map((c) => { const p = posts.get(c); clearTimeout(p.t); if (p.room?.phase !== 'over') p.room = null; return refresh(c); })); }
  return { changed, closed, stop, save, where };
}
