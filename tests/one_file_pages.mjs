// one_file_pages.mjs — small pages of two builds for the tests of one-file.mjs, written by
// page.mjs itself. Each state is a page that looks for what the run before it left, says
// "found" or "clean", and then leaves the same thing behind. In a frame of its own every
// one is clean, so a one file that says otherwise did not keep the two apart.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildId } from '../.flowchad/skills/flow-mock/scripts/page.mjs';

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills/flow-mock/scripts');
const runtime = fs.readFileSync(path.join(scripts, '../runtime/mock.js'), 'utf8').replace(/^export /gm, '');
const CHANNEL = "const c = new BroadcastChannel('left');";

// state: [what it leaves, how it is found]. `late` writes into the page of another run.
export const LEFT = {
  globals: ["window.left = 1; delete window.Option;", "'left' in window || !window.Option"],
  builtins: ["Array.prototype.left = 1; Date.prototype.getDay = () => 9; Intl.left = 1;", "[].left || new Date().getDay() === 9 || Intl.left"],
  marks: ["performance.mark('left'); document.left = document.documentElement.left = document.head.left = 1;", "performance.getEntriesByName('left').length || document.left || document.documentElement.left || document.head.left"],
  listeners: ["for (const on of [window, document, document.documentElement, document.head]) on.addEventListener('left', () => late('a listener'));", "[window, document, document.documentElement, document.head].forEach((on) => on.dispatchEvent(new Event('left')))"],
  handlers: ["onstorage = () => late('a handler');", "dispatchEvent(new Event('storage')) && false"],
  intervals: ["setInterval(() => late('an interval'), 30);"],
  timeouts: ["let n = 0; const on = () => { late('a timeout'); if (++n < 90) setTimeout(on, 30); }; mock.after = on;"],
  frames: ["const on = () => { late('a frame'); requestAnimationFrame(on); }; on();"],
  idle: ["const on = () => { late('an idle call'); requestIdleCallback(on); }; on();"],
  observers: ["new MutationObserver(() => late('an observer')).observe(document, { subtree: true, childList: true });"],
  messages: ["const c = new MessageChannel(); c.port1.onmessage = () => { late('a message'); c.port2.postMessage(0); }; c.port2.postMessage(0);"],
  channels: [`${CHANNEL} c.onmessage = () => late('a channel');`, `(() => { ${CHANNEL} c.postMessage(0); })()`],
  styles: ["document.head.insertAdjacentHTML('beforeend', '<style>#seen { color: rgb(255, 0, 0); }</style>');", "red()"],
  sheets: ["const s = new CSSStyleSheet(); s.replaceSync('#seen { color: rgb(255, 0, 0); }'); document.adoptedStyleSheets = [s];", "red()"],
  classes: ["document.documentElement.className = 'left'; document.body.className = 'left';", "document.querySelector('.left')"],
  names: ["document.title = 'left'; location.hash = 'left'; history.replaceState({ left: 1 }, '');", "document.title !== 'Small' || location.hash || history.state"],
  storage: ["localStorage.setItem('left', 1); sessionStorage.setItem('left', 1); window.name = 'left';", "localStorage.getItem('left') || sessionStorage.getItem('left') || window.name === 'left'"],
  moving: ["document.documentElement.animate([{ opacity: 1 }, { opacity: 0.9 }], { duration: 1e6, iterations: Infinity });", "document.documentElement.getAnimations().length"],
  gone: ["document.querySelector('meta[name=viewport]')?.remove(); document.head.replaceChildren(); document.body.style.margin = 0;"],
  // not what is left behind, but what a page without a frame would show otherwise
  heights: ["style('#a { height: 10vh; background: #ccc; }'); more('<div id=\"a\"></div><div style=\"height:20vh;background:#999\"></div><div id=\"b\">b</div>'); const s = document.createElement('style'); document.head.append(s); s.sheet.insertRule('#b { min-height: 30dvh; background: #666; }'); more('<p>' + innerHeight + ' ' + document.documentElement.clientHeight + ' ' + visualViewport.height + '</p>');"],
  scrolled: ["more('<div style=\"height:3000px;background:repeating-linear-gradient(#fff 0 200px, #9bd 200px 400px)\"></div><p style=\"position:fixed;left:0;bottom:0;margin:0\">at the bottom</p><p style=\"position:sticky;top:0\" id=\"s\"></p>'); onscroll = () => { $('s').textContent = [scrollY, document.documentElement.scrollTop, document.scrollingElement.scrollHeight > 3000].join(' '); }; scrollTo(0, 700);"],
  margins: ["style('body { margin: 30px 20px; } #root { padding: 1px; }');"],
  files: ["const l = document.createElement('link'); l.rel = 'stylesheet'; l.onload = () => more('<p>the sheet came</p>'); l.href = new URL('assets/more.css', document.baseURI).href; const ahead = l.cloneNode(); ahead.rel = 'preload'; ahead.as = 'style'; ahead.href = l.href; ahead.onload = () => document.head.append(l); document.head.append(ahead); const icon = document.createElement('link'); icon.rel = 'icon'; icon.href = '/icon.png'; document.head.append(icon); more('<img alt=\"\" width=\"40\" height=\"40\" src=\"' + new URL('assets/dot.svg', document.baseURI).href + '\">');"],
  loads: ["document.addEventListener('DOMContentLoaded', () => more('<p>read</p>')); addEventListener('load', () => more('<p>loaded</p>'));"],
  keyboard: ["more('<input aria-label=\"Name\" id=\"i\">'); $('i').onfocus = () => more('<p>in the field</p>'); $('i').focus();"],
  once: ["const c = new AbortController(); let n = 0; const on = () => { n++; }; addEventListener('a', on, { signal: c.signal }); c.abort(); addEventListener('a', on); addEventListener('b', on, { once: true }); for (const t of ['a', 'b', 'b']) dispatchEvent(new Event(t)); removeEventListener('a', on); dispatchEvent(new Event('a')); more('<p>' + n + '</p>');"],
  waits: ["more('<button id=\"again\">Reload</button><p id=\"got\"></p>'); $('again').onclick = () => location.reload(); mock.call('load').then(() => { $('got').textContent = 'answered'; }, () => { $('got').textContent = 'refused'; });"],
};
const SAYS = { globals: ['differs', 'Only the proposal shows “the proposal”.'], builtins: ['moving', 'Same when read, but this page was still changing (a timer every 5 s): look at both.'], marks: ['unknown', 'Not compared: something.'] };

const app = (word, cases) => `${runtime}
let S; const mock = installMock({ reads: { load: () => 1 }, writes: {}, data: () => null, onPage: () => true, scenarios: { ${Object.keys(cases).map((s) => `${s}() { S = '${s}'; }`).join(', ')} },
  regions: { c: { ${Object.keys(cases).map((s) => `'c.${s}': (see) => see.sees('#m', '${s}.')`).join(', ')} } } });
const $ = (id) => document.getElementById(id); const root = $('root'); const more = (html) => root.insertAdjacentHTML('beforeend', html); const style = (text) => document.head.insertAdjacentHTML('beforeend', '<style>' + text + '</style>');
const late = (what) => { if (!root.isConnected && $('late') && !$('late').textContent.includes(what)) $('late').append(what + ' of another run. '); };
const red = () => getComputedStyle($('seen')).color === 'rgb(255, 0, 0)';
const FOUND = { ${Object.entries(cases).map(([s, [, found]]) => `${s}: () => ${found || 'false'}`).join(',\n')} };
mock.gallery({ render() {
  root.innerHTML = '<p id="m">' + S + '. ${word}</p><p id="seen">Seen</p>';
  $('seen').textContent = FOUND[S]() ? 'found' : 'clean';
  ({ ${Object.entries(cases).map(([s, [leaves]]) => `${s}() { ${leaves} }`).join(',\n')} })[S]();
} })?.then(() => mock.after?.());
`;
const HTML = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Small</title><link rel="stylesheet" href="app.css"></head>\n<body><div id="root"></div><p id="late"></p><script src="app.js"></script></body></html>\n';

// Writes `<dir>/page`, as page.mjs makes it, and returns its path. `change` may work on the
// two builds before that.
export function write(dir, cases = LEFT, change = () => {}) {
  const put = (name, text) => { const to = path.join(dir, name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
  for (const [key, word] of [['b', 'The old'], ['a', 'The new']]) {
    put(`${key}/app.html`, HTML); put(`${key}/app.js`, app(word, cases)); put(`${key}/NOTICES.txt`, 'none');
    put(`${key}/app.css`, 'body { margin: 0; font: 16px/1.5 sans-serif; background: url(assets/dot.svg) no-repeat 100% 0; }');
    put(`${key}/assets/more.css`, `#m { color: ${key === 'a' ? 'green' : 'purple'}; background: url("dot.svg"); }`); put(`${key}/assets/dot.svg`, '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="9" fill="#c60"/></svg>');
  }
  change(put); const states = Object.keys(cases); const paths = Object.fromEntries(states.map((s) => [`c.${s}`, { scenario: s, steps: [] }]));
  put('flows/c.md', `# C\n\n\`\`\`mermaid\nstateDiagram-v2\n${states.map((s) => `    state "c.${s}<br/>The ${s}" as ${s}`).join('\n')}\n    [*] --> ${states[0]}\n${states.slice(1).map((s) => `    ${states[0]} --> ${s} : go`).join('\n')}\n\`\`\`\n`);
  put('plan.mjs', 'export const title = "Small"; export const intro = ""; export const left = "Gone."; export const source = "S"; export const search = "Small"; export const calls = { load: "load the list" };');
  put('report.json', JSON.stringify({ paths }));
  put('sides.json', JSON.stringify({ builds: { before: buildId(path.join(dir, 'b')), after: buildId(path.join(dir, 'a')) }, states: Object.fromEntries(states.map((s) => { const [verdict, says] = SAYS[s] ?? ['same', 'The same words.']; return [`c.${s}`, { verdict, says, path: paths[`c.${s}`] }]; })) }));
  const made = spawnSync(process.execPath, [path.join(scripts, 'page.mjs'), ...'--before b --after a --sides sides.json --out page --flows flows --plan plan.mjs --report report.json'.split(' ')], { cwd: dir, encoding: 'utf8' });
  if (made.status) throw new Error(made.stderr); return path.join(dir, 'page');
}

// Each thing in apart.mjs that keeps two runs apart, or makes the page be as in a frame:
// what to take out of a packed file, and the states in which it then shows. Some hold
// more than once: what an ended run had going is called off, is not let through, and may
// start nothing new between two runs.
const ALIVE = ['const alive = (r) => r && r === run;', 'const alive = (r) => r;'];
export const GUARDS = {
  'the window as it was': { out: [['links.clear(); asItWas();', 'links.clear();']], sees: ['globals', 'builtins', 'marks'] },
  listeners: { out: [ALIVE, ['r.undo.push(() => native.remove.call(target, type, heard, capture));', ';']], sees: ['listeners'] },
  handlers: { out: [['if (o[key]) o[key] = null;', '']], sees: ['handlers'] },
  timers: { out: [ALIVE, ["if (!r || typeof fn !== 'function') return 0;", 'if (!r) return set(fn, ...more);'], ['for (const [id, clear] of r.timers) clear(id);', '']], sees: ['intervals', 'timeouts'] },
  frames: { out: [ALIVE, ['if (!r) return 0; const id = set(', 'if (!r) return set(fn, ...more); const id = set('], ['if (due.delete(id)) clear(id);', '']], sees: ['frames', 'idle'] },
  observers: { out: [ALIVE, ['r?.undo.push(() => o.disconnect());', '']], sees: ['observers'] },
  'what stays open': { out: [['if (run) run.undo.push(() => close(o)); else close(o);', '']], sees: ['messages', 'channels'] },
  styles: { out: [['if (!headWas.includes(node)) node.remove();', ';']], sees: ['styles'] },
  sheets: { out: [['document.adoptedStyleSheets = [];', '']], sees: ['sheets'] },
  'the marks on html': { out: [['for (const { name } of [...root.attributes]) root.removeAttribute(name);', '']], sees: ['classes'] },
  'the address': { out: [['history.state !== null) put(address);', 'history.state !== null) {}']], sees: ['names'] },
  animations: { out: [['a.effect?.target === root) a.cancel();', 'a.effect?.target === root) {}']], sees: ['moving'] },
  'heights of the screen': { out: [['const to = ofScreen(style.cssText);', 'return;']], sees: ['heights'] },
  'its height in numbers': { out: [['() => inner.call(window) - barHeight', '() => inner.call(window)']], sees: ['heights'] },
  scrolling: { out: [["on = (el) => (el === root ? document.body : el)", 'on = (el) => el']], sees: ['scrolled'] },
  'the margin of body': { out: [["body.style.setProperty('margin', '0', 'important'); moved = body;", '']], sees: ['margins'] },
  'its own files': { out: [['link.after(style);', '']], sees: ['files'] },
  'its start': { out: [["document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));", '']], sees: ['loads'] },
  'a listener that was called off': { out: [['if (known.get(fn) === heard) known.delete(fn);', '']], sees: ['once'] },
};
export function broken(html, out) { for (const [from, to] of out) { if (!html.includes(from)) throw new Error(`apart.mjs has no “${from}” any more`); html = html.replaceAll(from, () => to); } return html; }
