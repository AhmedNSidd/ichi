// Draws banner.jpg, the picture on Telegram invites: node art/banner.mjs banner.jpg (needs playwright)
import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs';
const { chromium } = createRequire(process.cwd() + '/')('playwright');
const { front, STROKE, BACK } = await import(new URL('../src/art.js', import.meta.url));
const [, , out, kind = 'fan'] = process.argv;
const font = readFileSync(new URL('../fonts/figtree.woff2', import.meta.url)).toString('base64');
const card = (c, x, y, r, w) => `<div class="c" style="width:${w}px;height:${w * 1.5}px;left:${x - w / 2}px;top:${y - w * 0.75}px;transform:rotate(${r}deg);border-radius:${w * 0.13}px">${c ? front(c) : BACK}</div>`;
const C = (t) => ({ c: t[0], v: t.slice(1) });
const logo = (x, y, s) => `<div class="l" style="left:${x}px;top:${y}px;transform:translate(-50%,-50%) scale(${s})"><svg viewBox="0 33 100 30" width="250" fill="#f6eddb">${STROKE}</svg><b>ichi</b></div>`;
const fan = (cards, cx, cy, R, spread, w) => cards.map((t, i) => { const a = (i - (cards.length - 1) / 2) * spread, r = a * Math.PI / 180; return card(C(t), cx + Math.sin(r) * R, cy - Math.cos(r) * R, a, w); }).join('');
const V = {
  fan: fan(['r7', 'yskip', 'g+2', 'brev', 'w+4'], 640, 1130, 640, 15, 290) + logo(640, 118, 0.62),
};
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(`<style>@font-face{font-family:Figtree;font-weight:500 800;src:url(data:font/woff2;base64,${font})}body{margin:0;width:1280px;height:720px;overflow:hidden;position:relative;background:radial-gradient(75% 95% at 50% 45%,#3a4b8c 0%,#212e5c 50%,#10172c 100%)}.c{position:absolute;overflow:hidden;box-shadow:0 14px 34px rgba(0,0,0,.42)}.c svg{display:block;width:100%;height:100%}.back,.rim{fill:#8a97c2}.body{fill:#3a4a80}.mark{fill:#cdd5ee}.c [fill] .mark{fill:inherit}.l{position:absolute;text-align:center;color:#f6eddb}.l svg{display:block;margin:0 auto 22px}.l .mark{fill:#f6eddb}.l b{font:800 190px/.72 Figtree;letter-spacing:-.045em;display:block}</style>${V[kind]}`);
await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: out, type: out.endsWith('jpg') ? 'jpeg' : 'png', ...(out.endsWith('jpg') && { quality: 92 }) }); await b.close();
