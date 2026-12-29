// Card drawings: one flat color, one lighter edge, one white symbol.
export const HEX = { r: '#d8473d', y: '#dd9a26', g: '#3a9660', b: '#3f7fe0', w: '#262b3a' };
const EDGE = { r: '#e96f64', y: '#efb956', g: '#62b583', b: '#74a5f0', w: '#59617a' };
export const NAME = { r: 'red', y: 'yellow', g: 'green', b: 'blue' };
// The mark: "one" in Japanese, a single brush stroke. It is the logo and the back of every card.
export const STROKE = '<path class="mark" d="M2 54L8 43.5C9 42 11 42.5 13 43.5C18 46 24 46.5 31 46C50 44.6 66 41.5 78 37C82 35.5 85 35 88 37L97 43.5C100 46 98.500 49.500 94 50C70 52 45 54.500 21 59C12 60.500 0 60 2 54Z"/>';
const CREAM = '#fff8ea';
const text = (t, x, y, size) => `<text x="${x}" y="${y}" font-family="Figtree" font-weight="800" font-size="${size}" fill="${CREAM}" text-anchor="middle">${t}</text>`;
const PIC = {
  skip: `<circle cx="50" cy="50" r="37" fill="none" stroke="${CREAM}" stroke-width="15"/><path d="M25 75 75 25" stroke="${CREAM}" stroke-width="15"/>`,
  rev: `<g fill="${CREAM}" stroke="${CREAM}" stroke-width="5" stroke-linejoin="round"><path d="M10 19H60V5L92 27 60 49V35H10Z"/><path d="M90 65H40V51L8 73 40 95V81H90Z"/></g>`,
};
const pic = (v, x, y, s) => `<g transform="translate(${x - s / 2} ${y - s / 2}) scale(${s / 100})">${PIC[v]}</g>`;

// Wild: the stroke in every color. The brighter shades keep them clear on the dark card.
export const ORDER4 = ['r', 'y', 'g', 'b'];
export const BRIGHT = { r: '#ec5a4f', y: '#f2b23c', g: '#4fb87a', b: '#5b97f5' };
const strokes = (x, y, s) => ORDER4.map((k, i) => `<g transform="translate(${x} ${y + (i - 1.5) * 31 * s}) scale(${1.35 * s}) translate(-50 -48)" fill="${BRIGHT[k]}">${STROKE}</g>`).join('');
const plate = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${HEX.w}"/>`;

// A small Ichi card, for the draw cards: you see what you are about to get.
const mini = (x, y, turn, fill, mark, edge, w = 66) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${w / 66})"><rect x="-33" y="-49" width="66" height="98" rx="10" fill="${fill}" stroke="${edge}" stroke-width="6"/><g transform="translate(-20 -20) scale(.4)" fill="${mark}">${STROKE}</g></g>`;

// `color` is the color picked for a wild that has been played.
export function front({ c, v }, color) {
  const k = color || c;
  let art;
  if (v === 'wild') art = (color ? plate(26, 84, 148, 146, 22) + plate(16, 18, 50, 50, 10) : '') + strokes(100, 157, color ? 0.86 : 1) + strokes(41, 43, 0.3);
  else if (v === '+4') art = [-30, -10, 10, 30].map((t, i) => mini(100 + Math.sin(t * Math.PI / 180) * 84, 242 - Math.cos(t * Math.PI / 180) * 84, t, HEX[ORDER4[i]], CREAM, CREAM, 50)).join('') + text('+4', 43, 60, 46);
  else if (v === '+2') art = mini(80, 172, -12, CREAM, HEX[k], HEX[k], 78) + mini(120, 160, 10, CREAM, HEX[k], HEX[k], 78) + text('+2', 43, 60, 46);
  else if (PIC[v]) art = pic(v, 100, 156, 112) + pic(v, 40, 44, 44);
  else art = text(v, 100, 205, 158) + text(v, 34, 64, 56);
  return `<svg viewBox="0 0 200 300" aria-hidden="true"><rect width="200" height="300" fill="${EDGE[k]}"/><rect x="10" y="10" width="180" height="280" rx="17" fill="${HEX[k]}"/>${art}</svg>`;
}
export const BACK = `<svg viewBox="0 0 200 300" aria-hidden="true"><rect class="rim" width="200" height="300"/><rect class="body" x="7" y="7" width="186" height="286" rx="20"/><g transform="translate(50 99)">${STROKE}</g></svg>`;
