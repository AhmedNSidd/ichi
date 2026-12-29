// Puts everything into one file: dist/index.html
import { createHash } from 'node:crypto';
import { readFileSync as read, writeFileSync, mkdirSync } from 'node:fs';
const strip = (f) => read(`src/${f}`, 'utf8').replace(/^import .*$/gm, '').replace(/^export (?=const|let|function|async)/gm, '');
const font = (name, f, w) => `@font-face{font-family:'${name}';font-weight:${w};src:url(data:font/woff2;base64,${read(`fonts/${f}.woff2`).toString('base64')}) format('woff2')}`;
const wrap = (f, names) => `const {${names}}=(()=>{${strip(f)}\nreturn {${names}}})();`;
const engine = 'playable,canPlay,top';
const art = 'HEX,NAME,front,BACK,STROKE,ORDER4,BRIGHT';
const snd = `const sfx=(()=>{${strip('sound.js')}\nreturn {play,buzz,unlock,setMuted,get muted(){return muted}}})();`;
const js = [wrap('engine.js', engine), wrap('art.js', art), snd, strip('table.js'), strip('online.js')].join('\n');
const css = font('Figtree', 'figtree', '500 800') + read('src/style.css', 'utf8');
mkdirSync('dist', { recursive: true });
const html = read('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js.replaceAll('</script', '<\\/script'));
// The page knows its own version, so that open pages can tell when there is a newer one.
writeFileSync('dist/index.html', html.replace('/*VERSION*/', createHash('sha256').update(html).digest('hex').slice(0, 12)));
console.log('dist/index.html', Math.round(html.length / 1024), 'KB');
