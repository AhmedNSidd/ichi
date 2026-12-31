<p align="center"><img src="banner.jpg" alt="Ichi" width="640"></p>

<p align="center">
  A quick card game for your Telegram group.<br>
  Match the color or the number, hit your friends with a +4,<br>
  and don't forget to call "Ichi!" on your last card.
</p>

<p align="center">
  <a href="https://t.me/playichibot"><b>Play @playichibot in Telegram</b></a>
</p>

<p align="center"><img src="docs/screens.png" alt="Ichi on a phone: the table with reactions, choosing a color, and the final screen" width="820"></p>

## Playing

Add [@playichibot](https://t.me/playichibot) to your group and send `/ichi`. Everybody who taps the button lands at the same table, right inside Telegram. Sending `/ichi` again while friends sit there leads to that table too. The message in the group keeps itself up to date: who sits there, who is playing, who won.

To play with one person, open the bot, press **Play with a friend** and choose them. The table is sent to your private chat.

- 2 to 7 people, and computer players to fill the table or to play alone
- Come in the middle of a round and you watch, then you're in the next one
- Animated reactions, a chat, and a chappal to throw at whoever deserves it
- Two people play without a clock: take your time, close the game, come back. With three or more nobody waits long for somebody who does not play: missed turns are quickly played for them, and after a clear warning the fourth in a row puts them out of the round
- Never played a game like this? **How to play** on the start screen explains it in a minute

You can also type `@playichibot` in any chat to send a table there.

## Run your own

You need a computer or server that stays on, with [Docker](https://docs.docker.com/get-docker/).

```bash
git clone https://github.com/AhmedNSidd/ichi.git && cd ichi
cp .env.example .env
docker compose up -d --build
```

Now you can play at `http://localhost:8080`, and other devices on your network can join with the link from the start screen.

For Telegram you also need a public `https` address that leads to port 8080, for example through Caddy or a tunnel. Then, in [@BotFather](https://t.me/BotFather):

1. Send `/newbot` and copy the token.
2. In the bot's settings, switch on the **Main Mini App** with your address.
3. If you want to send tables to any chat, switch on **inline mode**, and set **inline feedback** to 100% so those messages stay up to date.

Fill in `.env` and start it again.

| Setting | |
| --- | --- |
| `BOT_TOKEN` | From @BotFather. Without it, Ichi is a game in the browser |
| `PAGE` | Your public address, with a slash at the end |
| `DONATE_URL` | Optional tip link: a small heart on the start screen and `/donate` in the private chat |
| `NUMBERS_PORT` | Optional: count players, rounds and groups, and show them on a page on this port. Keep that port private |

If your web server passes visitors on to Ichi, let it set the `X-Real-IP` header. Ichi uses it to limit how many tables one address can open.

To update: `git pull && docker compose up -d --build`. Rounds go on where they were.

## Privacy

Ichi uses your Telegram first name and picture to show who sits at the table. Tables, chat and wins live in memory and are gone when everybody has left. During an update they are saved to a file for a minute.

Whoever runs Ichi can count what is played (`NUMBERS_PORT`, off unless set). @playichibot does: for every finished round it keeps the time and a code for each player and for the group. The codes only serve to count everybody once. Nobody is named.

## How it works

No libraries, no database, no framework. The page is one HTML file, and the server is plain Node.js.

| | |
| --- | --- |
| `src/engine.js` | The rules and the computer player, shared by page and server |
| `src/room.js` | One table: turns, clocks, who watches, what each player may see |
| `server.js` | Moves come in as POST, news goes out as server-sent events |
| `src/telegram.js` | Sign-in through Telegram, and the bot |
| `src/table.js`, `src/online.js` | The table on your screen, its animations, start screen and chat |
| `src/numbers.js` | Optional: how much is played |
| `src/art.js`, `src/sound.js` | Cards and sounds, all made in code |

The server decides everything. A phone only gets its own cards, and the number of cards of the others.

## Development

Node.js 24:

```bash
npm test                      # rules, tables and bot
npm run build && npm start    # http://localhost:8080
node test/fuzz.mjs 2500 1     # thousands of random tables, with people leaving and updates in between
bash test/phone/run.sh        # real rounds on simulated phones, see the top of that file
```

Found a bug? [Open an issue](https://github.com/AhmedNSidd/ichi/issues).

## License

[MIT](LICENSE). The animated reactions are [Noto Emoji](https://googlefonts.github.io/noto-emoji-animation/) by Google, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), made smaller. The font is [Figtree](https://github.com/erikdkennedy/figtree), [SIL Open Font License](fonts/OFL.txt). Ichi isn't affiliated with Telegram.
