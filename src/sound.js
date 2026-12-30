// Every sound is made here on the fly, so there is nothing to download.
let ctx, out, noise;
export let muted = false;
try { muted = localStorage.getItem('lc-mute') === '1'; } catch {}
export function setMuted(m) { muted = m; try { localStorage.setItem('lc-mute', m ? '1' : '0'); } catch {} }
export function unlock() { // phones only allow sound after a tap
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      out = ctx.createDynamicsCompressor(); out.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') ctx.resume();
  } catch {}
}
function tone(f, at, len, { to = f, type = 'triangle', vol = 0.16 } = {}) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
function hiss(at, len, { f = 2400, to = f, q = 0.8, vol = 0.3 } = {}) {
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 0.7, len + 0.02);
}
const SOUND = {
  slap() { hiss(0, 0.07, { f: 1900 + Math.random() * 500, vol: 0.5 }); tone(190, 0, 0.09, { to: 80, type: 'sine', vol: 0.4 }); },
  draw() { hiss(0, 0.11, { f: 2600, to: 5200, vol: 0.16 }); },
  whoosh() { for (let i = 0; i < 4; i++) hiss(i * 0.13, 0.12, { f: 500 + i * 160, to: 1100 + i * 200, q: 1.5, vol: 0.2 }); },
  smack() { hiss(0, 0.05, { f: 1500, q: 0.6, vol: 0.9 }); hiss(0.012, 0.1, { f: 700, vol: 0.5 }); tone(210, 0, 0.1, { to: 70, type: 'sine', vol: 0.5 }); },
  knock() { for (const at of [0, 0.15]) { tone(330, at, 0.11, { to: 250, type: 'sine', vol: 0.3 }); hiss(at, 0.03, { f: 1400, vol: 0.12 }); } },
  tick() { hiss(0, 0.03, { f: 4200, vol: 0.08 }); },
  turn() { tone(587, 0, 0.12); tone(880, 0.09, 0.2); },
  no() { tone(170, 0, 0.1, { type: 'square', vol: 0.06 }); tone(140, 0.09, 0.13, { type: 'square', vol: 0.06 }); },
  reverse() { tone(300, 0, 0.2, { to: 900 }); tone(900, 0.17, 0.24, { to: 330 }); },
  skip() { tone(720, 0, 0.09); tone(420, 0.09, 0.18); },
  stack() { [392, 330, 262].forEach((f, i) => tone(f, i * 0.08, 0.2, { type: 'sawtooth', vol: 0.08 })); tone(90, 0, 0.4, { to: 45, type: 'sine', vol: 0.4 }); },
  color() { tone(660, 0, 0.1); tone(990, 0.06, 0.18); },
  call() { tone(784, 0, 0.12); tone(1175, 0.09, 0.3); },
  caught() { tone(330, 0, 0.35, { to: 110, type: 'sawtooth', vol: 0.12 }); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.1, 0.38, { vol: 0.18 })); },
  lose() { [440, 392, 330].forEach((f, i) => tone(f, i * 0.16, 0.36)); },
  shuffle() { for (let i = 0; i < 9; i++) hiss(i * 0.045, 0.05, { f: 1800 + i * 160, vol: 0.18 }); },
};
export function play(name) { if (!muted && ctx && ctx.state === 'running') try { SOUND[name](); } catch {} }
