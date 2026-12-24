// sides_page_test.mjs — two builds of a very small app, held against each other in a
// real browser, and the page that shows them side by side.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/sides_page_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { findBrowser } from '../.flowchad/skills/flow-walk/scripts/browser.mjs';
import { serve } from '../.flowchad/skills/flow-mock/scripts/photograph.mjs';
import { mountStory } from '../.flowchad/skills/flow-mock/scripts/gallery.mjs';
import { app, openClosed, pick, side } from '../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const here = path.dirname(fileURLToPath(import.meta.url)); const scripts = path.join(here, '../.flowchad/skills/flow-mock/scripts');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sides-page-'));
let failures = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const put = (f, text) => { const to = path.join(tmp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); return to; };

// A list that loads or fails, and a form with a message that goes when its field is
// left. The proposal offers Try again, keeps the press, and has no Help any more.
const runtime = fs.readFileSync(path.join(scripts, '../runtime/mock.js'), 'utf8').replace(/^export /gm, '');
const tiny = (after) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><h1>App</h1><div id="root"></div><script>${runtime}
const mock = installMock({ reads: { load: () => ['An item'] }, writes: {}, data: () => null, scenarios: { usual() {} }, onPage: () => true, regions: { f: {
  'f.loading': (see) => see.sees('#root', 'Wait'), 'f.shown': (see) => see.sees('li'), 'f.failed': (see) => see.sees('#root', 'Broken'), 'f.form': (see) => see.sees('input'), 'f.help': (see) => see.sees('#root', 'Call us') } } });
const root = document.querySelector('#root'); const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
const load = () => { root.innerHTML = '<p>Wait</p>'; mock.call('load').then(shown, () => { root.innerHTML = '<p>Broken</p>${after ? '<button id="again">Try again</button>' : ''}'; on('again', load); }); };
const shown = () => { root.innerHTML = '<ul><li>An item</li></ul><button id="new">New</button>${after ? '' : '<button id="help">Help</button>'}'; on('new', form); on('help', () => { root.innerHTML = '<p>Call us</p>'; }); };
const form = () => { root.innerHTML = '<input aria-label="Name"><p style="height:120px;margin:0">Taken</p><button id="send">Send</button>'; const i = root.querySelector('input'); i.focus(); i.onblur = () => root.querySelector('p')?.remove(); ${after ? "document.getElementById('send').onmousedown = (e) => e.preventDefault();" : ''} on('send', shown); };
mock.gallery({ render: load });
</script></body>`;
for (const [dir, after] of [['b', false], ['a', true]]) { put(`${dir}/app.html`, tiny(after)); put(`${dir}/NOTICES.txt`, 'none'); }
const ORDER = ['loading', 'shown', 'failed', 'form', 'help'];
put('flows/f.md', `# F\n\n\`\`\`mermaid\nstateDiagram-v2\n${ORDER.map((s) => `    state "f.${s}<br/>The ${s}" as ${s}`).join('\n')}\n    [*] --> loading\n    loading --> shown : answers\n    loading --> failed : fails\n    shown --> form : New\n    shown --> help : Help\n\`\`\`\n`);
put('plan.mjs', 'export const title = "Tiny"; export const intro = ""; export const left = "Gone."; export const source = "S"; export const search = "Tiny"; export const calls = { load: "load the list" };');
const answer = { do: 'answer', call: 'load' }; const way = (...steps) => ({ scenario: 'usual', steps });
put('report.json', JSON.stringify({ paths: { 'f.loading': way(), 'f.shown': way(answer), 'f.failed': way({ do: 'fail', call: 'load' }), 'f.form': way(answer, { do: 'click', control: 'button:New' }), 'f.help': way(answer, { do: 'click', control: 'button:Help' }) } }));
const run = (script, ...args) => spawnSync(process.execPath, [path.join(scripts, script), ...args], { cwd: tmp, encoding: 'utf8', env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
const ALL = ['--before', 'b', '--after', 'a', '--flows', 'flows', '--plan', 'plan.mjs', '--report', 'report.json'];
const measured = run('sides.mjs', ...ALL, '--out', 'found'); const found = measured.status === 2 ? null : JSON.parse(fs.readFileSync(path.join(tmp, 'found/sides.json'), 'utf8')).states;

await test('what differs is read off the two pages', () => {
  assert.equal(measured.status, 1, measured.stdout); // Help is gone from the proposal
  assert.deepEqual(Object.values(found).map((s) => s.verdict), ['same', 'differs', 'differs', 'differs', 'unknown']);
  assert.match(found['f.failed'].says, /Only the proposal shows “Try again”/); assert.match(found['f.form'].says, /press “Send” with [^:]+: today the first press is lost, in the proposal it works.*look the same until then/i);
  assert.match(found['f.help'].says, /The proposal could not be brought to this state.*Help/);
});
const made = run('page.mjs', ...ALL, '--sides', 'found/sides.json', '--out', 'out'); assert.equal(made.status, 0, made.stdout);
await test('every state is picked in a closed frame, on a phone and on a desktop', () => { const r = run('photograph-sides.mjs', '--page', 'out', '--out', 'pictures'); assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^8 times both sides were in the state that was picked, in a closed frame; 2 times one was not, and the page says so; 0 things wrong/m); // Help, at two sizes
});
// Playwright's own build goes first, so the installed Chrome is named: it treats such a frame otherwise (browser.mjs).
const installed = findBrowser(); if (installed?.source !== 'system') console.log('skip the same in an installed Chrome: there is none');
else await test(`the same in the installed ${installed.name}`, () => { process.env.FLOWCHAD_BROWSER = installed.path; const r = run('photograph-sides.mjs', '--page', 'out', '--out', 'pictures-installed'); delete process.env.FLOWCHAD_BROWSER;
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /^8 times both sides .* 0 things wrong/m);
});

// What a tool that did not look would call the same. Each state is a page of its own;
// AFTER is the proposal.
const CASES = {
  control: ["root.innerHTML = m();", 'same', /^The same words.*Nothing was pressed\.$/],
  below: ["root.innerHTML = m() + '<div style=\"height:2000px\"></div><div style=\"height:200px;background:' + (AFTER ? 'red' : 'green') + '\"></div>';", 'differs', /where one has to scroll/],
  above: ["root.innerHTML = m() + '<div style=\"height:100px;background:' + (AFTER ? 'red' : 'green') + '\"></div><div style=\"height:2000px\"></div><button>End</button>';", 'differs', /drawn differently/],
  inside: ["root.innerHTML = m() + '<div style=\"height:1500px\"></div><div style=\"height:200px;overflow:auto\"><div style=\"height:700px\"></div><div style=\"height:50px;background:' + (AFTER ? 'red' : 'green') + '\"></div></div>';", 'differs', /where one has to scroll/],
  // a few pixels, always there: taking the pictures again must not talk it away
  speck: ["root.innerHTML = m() + '<div style=\"width:3px;height:3px;background:' + (AFTER ? '#fff' : '#eee') + '\"></div>';", 'differs', /drawn differently: under 0\.1% of the picture\..*taken again, 4 times and 4 times: they never became alike/],
  endless: ["root.innerHTML = m() + '<div style=\"height:40000px\"></div>';", 'unknown', /Not compared: what comes after 20 screens of scrolling \(on both sides\)/],
  restless: ["root.innerHTML = m() + '<i></i>'; const i = root.querySelector('i'); const on = () => { i.dataset.n = i.dataset.n === '1' ? '2' : '1'; requestAnimationFrame(on); }; on();", 'moving', /^Same when read, but this page was still changing \(something done frame by frame\): look at both, .*timers run\.$/],
  link: ["root.innerHTML = m() + '<a href=\"#' + (AFTER ? 'b' : 'a') + '\">More</a>';", 'differs', /link “More” has href “#a” today and href “#b” in the proposal/],
  works: ["form(); $('i').focus(); $('send').onclick = done;", 'same', /the same comes of a press on each of the 2 things/],
  dead: ["form(); $('i').focus(); $('i').onblur = () => { if (AFTER) $('t').style.visibility = 'hidden'; else $('t').remove(); }; $('send').onclick = AFTER ? () => {} : done;", 'differs', /Press “Send” with [^:]+: today the first press is lost, in the proposal it does nothing/],
  unfocused: ["form(); $('i').onblur = () => $('t').remove(); $('send').onclick = done; if (!AFTER) $('i').focus();", 'differs', /the keyboard is in the textbox “Name” today and nowhere in the proposal.*Press “Send” with [^:]+: today the first press is lost, in the proposal it works/],
  throws: ["form(); $('i').focus(); $('send').onclick = () => { if (AFTER) setTimeout(() => { throw new Error('boom'); }); };", 'differs', /Press “Send” with [^:]+: today it does nothing, in the proposal it ends in a script error/],
  // lost in a low window only, whatever it is pressed with
  low: ["form('<style>@media (min-height: 700px) { #t { display: none; } }</style>'); $('i').focus(); $('i').onblur = () => { if (!AFTER) $('t').remove(); }; $('send').onclick = done;", 'differs', /^Press “Send” with a finger at 390 × 620: today the first press is lost, in the proposal it works\. Not so with a mouse at 1200 × 800\. At another window size, or scrolled further, that can be otherwise\./],
  named: ["form('<p><a id=\"l\" href=\"#\">Send</a></p>'); $('i').focus(); $('i').onblur = () => { if (AFTER) return; $('t').style.height = '0'; $('t').style.marginBottom = '120px'; $('send').style.position = 'relative'; $('send').style.top = '-120px'; }; $('send').onclick = done; $('l').onclick = (e) => { e.preventDefault(); done(); };", 'differs', /Press “Send \(button\)” with [^:]+: today the first press is lost, in the proposal it works/],
  short: ["form('<style>@media (max-height: 700px) { #send { display: none; } }</style>'); $('i').focus(); $('send').onclick = done;", 'unknown', /Not compared: a press on “Send”, which cannot be reached there/],
  covered: ["form('<style>#over { display: none; } @media (max-height: 700px) { #over { display: block; position: fixed; inset: 0; } }</style><div id=\"over\"></div>'); $('i').focus(); $('send').onclick = done;", 'unknown', /Not compared: a press on “Name”, which cannot be reached there \(on both sides\); a press on “Send”, which cannot be reached there/],
  // html and body both set, and it is the body that scrolls
  body: ["root.innerHTML = m() + '<style>html, body { height: 100%; margin: 0; overflow-x: hidden; }</style><div style=\"height:2000px\"></div><div style=\"height:200px;background:' + (AFTER ? 'red' : 'green') + '\"></div>';", 'differs', /where one has to scroll/],
  row: ["root.innerHTML = m() + '<ul><li><a href=\"/home\">Home</a></li><li><a href=\"' + (AFTER ? '/wrong' : '/billing') + '\">Billing</a></li></ul>';", 'differs', /link “Billing” has href “\/billing” today and href “\/wrong” in the proposal/],
  rows: ["form('<ul><li>a <button>Remove</button></li><li>b <button>Remove</button></li></ul><ul><li>c <button id=\"x\">Remove</button></li></ul>'); $('i').focus(); for (const b of root.querySelectorAll('li button')) b.onclick = () => { if (!(AFTER && b.id)) b.parentNode.remove(); };", 'differs', /^Press “Remove #3” with [^:]+: today it changes something but leads to no other state, in the proposal it does nothing/],
  toggle: ["form('<button role=\"switch\" aria-checked=\"false\" aria-label=\"Dark\" id=\"x\"></button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) $('x').setAttribute('aria-checked', 'true'); };", 'differs', /^Press “Dark” with [^:]+: today it changes something.*in the proposal it does nothing/],
  styled: ["form('<button id=\"x\">Dark</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) $('x').className = 'on'; };", 'differs', /^Press “Dark” with [^:]+: today it changes something.*in the proposal it does nothing/],
  reveal: ["form('<button id=\"x\">Show password</button>'); $('i').type = 'password'; $('i').focus(); $('x').onclick = () => { if (!AFTER) $('i').type = 'text'; };", 'differs', /^Press “Show password” with [^:]+: today it changes something.*in the proposal it does nothing/],
  kind: ["root.innerHTML = m() + '<input aria-label=\"Code\" type=\"' + (AFTER ? 'password' : 'text') + '\">';", 'differs', /textbox “Code” has type “text” today and type “password” in the proposal/],
  menu: ["form('<button id=\"x\">More</button>'); $('i').focus(); $('x').onpointerdown = () => { if (!AFTER) root.insertAdjacentHTML('beforeend', '<div style=\"position:fixed;inset:0\"><div role=\"menu\">Rename</div></div>'); };", 'differs', /^Press “More” with [^:]+: today it changes something but leads to no other state, in the proposal it does nothing/],
  heading: ["root.innerHTML = m() + '<h2 tabindex=\"-1\">Plans</h2>'; if (!AFTER) root.querySelector('h2').focus();", 'differs', /the keyboard is in the h2 “Plans” today and nowhere in the proposal/],
  tick: ["form('<label><input type=\"checkbox\" id=\"x\"> Agree</label><details><summary>Why</summary>Because</details>'); $('i').focus(); if (AFTER) { $('x').onclick = (e) => e.preventDefault(); root.querySelector('summary').onclick = (e) => e.preventDefault(); }", 'differs', /Press .*“Why”.*: today it changes something.*in the proposal it does nothing/],
  wide: ["form(); $('send').onclick = AFTER ? () => {} : done; if (innerWidth > 600) $('i').focus();", 'differs', /^Press “Send” with [^:]+: today it works, in the proposal it does nothing\./],
  clock: ["root.innerHTML = m() + '<p>' + new Date().toISOString() + ' ' + Math.random() + '</p>';", 'same', /^The same words/],
  varies: ["root.innerHTML = m() + '<p>' + performance.timeOrigin + '</p>';", 'unknown', /Not compared: “[\d.]+…?”, which varies by itself/],
  shade: ["root.innerHTML = m() + '<canvas width=\"3\" height=\"3\"></canvas>'; const g = root.querySelector('canvas').getContext('2d'); g.fillStyle = AFTER ? 'rgb(200,200,200)' : 'rgb(201,200,200)'; g.fillRect(0, 0, 3, 3);", 'same', /On a phone, 9 pixels differ by one shade, which nobody can see\. On a desktop, 9 pixels/],
  step: ["root.innerHTML = m() + '<div style=\"width:60px;height:60px;background:rgb(' + (AFTER ? 200 : 201) + ',200,200)\"></div>';", 'differs', /drawn differently/],
  shadow: ["root.innerHTML = m() + '<x-a></x-a>'; root.querySelector('x-a').attachShadow({ mode: 'closed' }).innerHTML = '<a href=\"' + (AFTER ? '/b' : '/a') + '\">In</a>';", 'differs', /link “In” has href “\/a” today/],
  smooth: ["root.innerHTML = m() + '<style>html { scroll-behavior: smooth; }</style><div style=\"height:3000px\"></div><button>Far</button>';", 'same', /^The same words/, [{ do: 'click', control: 'button:Far' }]],
  asks: ["form(); $('i').focus(); $('send').onclick = () => { mock.call('save', AFTER ? 1 : 2); };", 'differs', /Press “Send” with [^:]+: in the proposal something else comes of it/],

  // ---- a second and a half for what moves ----
  fade: ["root.innerHTML = m() + '<button id=\"o\">Open</button>'; $('o').onclick = () => { root.innerHTML = m() + box('#06c'); $('d').animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 300 }); };", 'same', /^The same words/, [{ do: 'click', control: 'button:Open' }]],
  faded: ["root.innerHTML = m() + box('#06c'); $('d').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900 }).finished.then(() => { $('d').style.background = AFTER ? 'red' : 'green'; });", 'differs', /drawn differently/],
  pulse: ["root.innerHTML = m() + box('#06c'); $('d').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, iterations: Infinity });", 'moving', /^Same when read, but this page was still changing \(an animation without an end\): look at both, .*timers run\.$/],
  spinner: ["root.innerHTML = m() + '<svg width=\"90\" height=\"90\" viewBox=\"0 0 48 48\"><circle cx=\"24\" cy=\"24\" r=\"18\" fill=\"none\" stroke=\"#06c\" stroke-width=\"6\" stroke-dasharray=\"60 60\"><animateTransform attributeName=\"transform\" type=\"rotate\" from=\"0 24 24\" to=\"360 24 24\" dur=\"0.9s\" repeatCount=\"indefinite\"/></circle></svg>';", 'moving', /^Same when read, but this page was still changing \(an animation without an end\): look at both, .*timers run\.$/],
  // drawn frame by frame by the time of day, as a chart does: at first there are no bars
  bars: ["chart(AFTER ? [2, 5, 9] : [9, 5, 3], 1000);", 'differs', /drawn differently/],
  bars_same: ["chart([9, 5, 3], 4600);", 'moving', /^Same when read, but this page was still changing \(something done frame by frame\): look at both, .*timers run\.$/],
  bars_endless: ["chart([9, 5, 3], Infinity);", 'moving', /^Same when read, but this page was still changing \(something done frame by frame\): look at both, .*timers run\.$/],
  // bars of a style of their own that take longer than anything waits in the app
  grow: ["root.innerHTML = m() + '<div style=\"display:flex;align-items:end;height:200px\">' + (AFTER ? [40, 90, 180] : [180, 90, 40]).map((h) => '<i style=\"width:40px;height:' + h + 'px;background:#06c;transform-origin:bottom\"></i>').join('') + '</div>'; for (const b of root.querySelectorAll('i')) b.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 2000, fill: 'both' });", 'differs', /drawn differently/],
  forever: ["root.innerHTML = m() + box('#06c'); $('d').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 20000 });", 'moving', /^Same when read, but this page was still changing \(an animation that was not over\): look at both, .*timers run\.$/],
  // a library that says itself when its animation began
  began: ["root.innerHTML = m() + box('#06c'); const a = $('d').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 800, fill: 'both' }); requestAnimationFrame(() => { a.startTime = performance.now(); });", 'same', /^The same words/],
  counts: ["root.innerHTML = m() + '<p id=\"t\">Counting</p>'; new Worker(URL.createObjectURL(new Blob(['const t = Date.now(); while (Date.now() - t < 300); postMessage(1)']))).onmessage = () => { $('t').textContent = AFTER ? '13' : '12'; };", 'moving', /^Different when read, while still changing \(a worker that may still say something\): look at both, .*timers run\. When read the proposal showed “13”/],
  counted: ["root.innerHTML = m() + '<p id=\"t\">Counting</p>'; new Worker(URL.createObjectURL(new Blob(['const t = Date.now(); while (Date.now() - t < 60); postMessage(1)']))).onmessage = () => { $('t').textContent = '12'; };", 'moving', /^Same when read, but this page was still changing \(a worker that may still say something\): look at both, .*timers run\.$/],
  silent: ["root.innerHTML = m(); new Worker(URL.createObjectURL(new Blob(['1'])));", 'moving', /^Same when read, but this page was still changing \(a worker that may still say something\): look at both, .*timers run\.$/],
  nested: ["root.innerHTML = m() + '<x-a></x-a>'; const s = root.querySelector('x-a').attachShadow({ mode: 'open' }); let n = 0; setInterval(() => { s.innerHTML = '<b>' + ++n + '</b>'; }, 200);", 'moving', /^Same when read, but this page was still changing \(a timer every 0\.2 s\): look at both, .*timers run\.$/],
  idle: ["root.innerHTML = m() + '<p id=\"t\"></p>'; const on = () => requestAnimationFrame(on); on(); setInterval(() => { $('t').textContent = 'Today'; }, 1000);", 'same', /^The same words/],
  gif: ["root.innerHTML = m() + '<img width=\"90\" src=\"data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==\">';", 'unknown', /Not compared: the picture, in which a GIF or a video may move by itself \(on both sides\)/],
  glide: ["root.innerHTML = m() + '<button id=\"o\">Down</button><div style=\"height:3000px\"></div><p id=\"t\">End</p>'; $('o').onclick = () => $('t').scrollIntoView({ behavior: 'smooth' });", 'same', /^The same words/, [{ do: 'click', control: 'button:Down' }]],
  // an animation the app insists on, though the checker turns those of style sheets off
  insists: ["root.innerHTML = m() + '<style>@keyframes k { from { opacity: 1; } to { opacity: 0; } } #d { animation: k 900ms infinite !important; }</style>' + box('#06c');", 'moving', /^Same when read, but this page was still changing \(an animation without an end\): look at both, .*timers run\.$/],
  // the second step needs what comes only when the first one's animation is over
  after_it: ["root.innerHTML = m() + '<button id=\"o\">Open</button>'; $('o').onclick = () => { root.innerHTML = m() + box('#06c'); $('d').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 800 }).onfinish = () => { root.innerHTML = m() + '<button>Close</button>'; }; };", 'same', /^The same words/, [{ do: 'click', control: 'button:Open' }, { do: 'click', control: 'button:Close' }]],
  // which of two comes first is a matter of the page's clock, not of how fast this machine is
  order: ["root.innerHTML = m() + '<p id=\"t\">timer</p>'; let first = !AFTER; const tell = (w) => { if (!first) $('t').textContent = w; first = true; }; $('t').animate([{ opacity: 1 }, { opacity: 1 }], { duration: 110 }).onfinish = () => tell('animation'); setTimeout(() => tell('timer'), 100);", 'same', /^The same words/],
  // a finger's press has no time for what comes 25 ms later, and a mouse's always has
  late: ["form(); $('i').focus(); $('i').onblur = () => setTimeout(() => $('t').remove(), 25); $('send').onclick = done;", 'same', /the same comes of a press on each of the 2 things/],
  quick: ["form(); $('i').focus(); const gone = () => $('t')?.remove(); $('i').onblur = () => { if (AFTER) setTimeout(gone, 25); else gone(); }; $('send').onclick = done;", 'differs', /^Press “Send” with a finger at 390 × 620: today the first press is lost, in the proposal it works\. Not so with a mouse/],
  unending: ["form(); $('i').focus(); $('send').onclick = () => { let n = 0; setInterval(() => { $('t').textContent = ++n; }, 200); };", 'moving', /^Same when read, but after a press on “Send” this page was still changing \(a timer every 0\.2 s\): look at both, .*timers run\.$/],
  fading: ["form(); $('i').focus(); $('send').onclick = () => { root.insertAdjacentHTML('beforeend', box('#06c')); $('d').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); };", 'same', /the same comes of a press on each of the 2 things/],

  // ---- still changing when read: neither the same nor different ----
  // the bar of a message runs down, and takes the message away
  toast: ["root.innerHTML = m() + '<button id=\"o\">Save</button>'; $('o').onclick = () => { root.insertAdjacentHTML('beforeend', '<div role=\"status\" id=\"s\">' + (AFTER ? 'Could not save' : 'Saved') + '<div id=\"b\" style=\"height:4px;width:200px;background:#06c\"></div></div>'); $('b').animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 4000 }).onfinish = () => $('s').remove(); };", 'moving', /^Different when read, while still changing \(an animation that was not over\): look at both, .*timers run\. When read the proposal showed “Could not save”\. When read today’s page showed “Saved”\.$/, [{ do: 'click', control: 'button:Save' }]],
  // the same message on both sides, that goes after some seconds
  toast_same: ["root.innerHTML = m() + '<button id=\"o\">Save</button>'; $('o').onclick = () => { root.insertAdjacentHTML('beforeend', '<div id=\"s\">Saved</div>'); setTimeout(() => $('s').remove(), 4000); };", 'moving', /^Same when read, but this page was still changing \(a timer due in 4 s\): look at both, .*timers run\.$/, [{ do: 'click', control: 'button:Save' }]],
  // sayings that take turns; the proposal only fades its message in
  quote: ["quotes('We would not go back', 3000); $('o').onclick = () => { root.insertAdjacentHTML('beforeend', '<p role=\"alert\" id=\"e\">Enter your email</p>'); if (AFTER) $('e').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 }); };", 'moving', /^Same when read, but this page was still changing \(a timer every 3 s\): look at both, .*timers run\.$/, [{ do: 'click', control: 'button:Sign in' }]],
  carousel: ["quotes(AFTER ? 'We would go back' : 'We would not go back', 5000);", 'moving', /^Same when read, but this page was still changing \(a timer every 5 s\): look at both, .*timers run\.$/],
  slides: ["root.innerHTML = m() + '<div id=\"l\" style=\"width:100px;overflow:hidden;white-space:nowrap\">' + ['#06c', AFTER ? 'red' : 'green'].map((c) => '<div style=\"display:inline-block;width:100px;height:60px;background:' + c + '\"></div>').join('') + '</div>'; setInterval(() => $('l').scrollBy({ left: 100, behavior: 'smooth' }), 5000);", 'moving', /still changing \(a timer every 5 s\): look at both, .*timers run\./],
  pauses: ["root.innerHTML = m() + '<p id=\"t\">One</p>'; const from = Date.now(); const on = () => { if (Date.now() - from > 6000) $('t').textContent = AFTER ? 'Two' : 'Zwei'; requestAnimationFrame(on); }; on();", 'moving', /^Same when read, but this page was still changing \(something done frame by frame\): look at both, .*timers run\.$/],
  twice_told: ["root.innerHTML = m() + '<p id=\"t\">Wait</p>'; new Worker(URL.createObjectURL(new Blob(['postMessage(1); setTimeout(() => postMessage(2), 9000)']))).onmessage = (e) => { $('t').textContent = e.data === 1 ? 'Half' : AFTER ? '13' : '12'; };", 'moving', /^Same when read, but this page was still changing \(a worker that may still say something\): look at both, .*timers run\.$/],
  // put off by another way than a timer
  posted: ["root.innerHTML = m() + '<p id=\"t\">Wait</p>'; scheduler.postTask(() => { $('t').textContent = AFTER ? 'B' : 'A'; }, { delay: 400 });", 'differs', /^Only the proposal shows “B”/],
  posted_late: ["root.innerHTML = m() + '<p id=\"t\">Wait</p>'; scheduler.postTask(() => { $('t').textContent = AFTER ? 'B' : 'A'; }, { delay: 5000 });", 'moving', /^Same when read, but this page was still changing \(a timer due in 2 s\): look at both, .*timers run\.$/],
  // asks again and again, and nobody answers: nothing to see comes of it
  polls: ["root.innerHTML = m(); let n = 0; setInterval(() => { n++; new Promise(() => {}); }, 5000); setTimeout(() => { n = 0; }, 300000);", 'same', /^The same words/],
  // asked again and again by timeouts that set the next one, held by mock.js
  asks_again: ["root.innerHTML = m() + '<button id=\"o\">Export</button><p id=\"t\"></p>'; $('o').onclick = () => { $('t').textContent = 'Exporting'; let n = 0; const ask = () => { if (++n === 3) $('t').textContent = AFTER ? 'The export failed' : 'This takes longer than usual'; else setTimeout(ask, 2000); }; setTimeout(ask, 2000); };", 'moving', /^Same when read, but this page was still changing \(a timer due in 6 s\): look at both, .*timers run\.$/, [{ do: 'click', control: 'button:Export' }]],
  asks_in_vain: ["root.innerHTML = m(); const ask = () => { new Promise(() => {}); setTimeout(ask, 2000); }; ask();", 'same', /^The same words/],
  // a held timer that the app calls off when another has come
  called_off: ["root.innerHTML = m() + '<p id=\"t\">One</p>'; let id; const set = () => { id = setTimeout(() => { $('t').textContent += '!'; }, 5000); }; set(); setInterval(() => { clearTimeout(id); set(); }, 3000);", 'same', /^The same words/],
  // what starts only once it is scrolled to
  in_view: ["inView(() => { let k = 0; setInterval(() => { $('q').textContent = ['One', AFTER ? 'Zwei' : 'Two', 'Three'][k = (k + 1) % 3]; }, 5000); }, 'One');", 'moving', /^Same when read, but this page was still changing \(a timer every 5 s\): look at both, .*timers run\.$/],
  typed: ["inView(() => { let n = 0; const all = 'It saves us hours every week, and the whole team uses it'; const id = setInterval(() => { $('q').textContent = all.slice(0, ++n); if (n === all.length) clearInterval(id); }, 90); }, '');", 'moving', /^Same when read, but this page was still changing \(a timer every 0\.09 s\): look at both, .*timers run\.$/],
  // a page at rest with a difference, and a press after which it is not
  one_moves: ["form('<button id=\"x\">Count</button>' + (AFTER ? '<p>New</p>' : '')); $('i').focus(); $('x').onclick = () => { let n = 0; setInterval(() => { $('t').textContent = ++n; }, 200); };", 'differs', /^Only the proposal shows “New”\. After a press on “Count” the page was still changing when read \(a timer every 0\.2 s\): look at both, .*timers run\./],
  // the proposal takes a moment longer, and is drawn the same
  a_bit_later: ["root.innerHTML = m() + '<p>Text</p><button id=\"o\">Open</button>'; $('o').onclick = () => { $('o').remove(); const go = () => root.insertAdjacentHTML('beforeend', '<div role=\"dialog\">Name it</div>'); if (AFTER) setTimeout(go, 600); else go(); };", 'same', /^The same words/, [{ do: 'click', control: 'button:Open' }]],

  // ---- nothing is shared: what one visit keeps, no other finds ----
  kept: ['TIP', 'same', /^The same words/, [{ do: 'click', control: 'button:Got it' }]],
  tip: ['TIP', 'same', /^The same words.*Nothing was pressed\.$/],

  // ---- after a press ----
  // a button that takes no press in its first half second, against a double press
  guard: ["root.innerHTML = m() + '<button id=\"o\">Open</button>'; $('o').onclick = () => { const opened = Date.now(); form(); $('i').focus(); $('send').onclick = () => { if (!AFTER || Date.now() - opened > 500) done(); }; };", 'same', /the same comes of a press on each of the 2 things/, [{ do: 'click', control: 'button:Open' }]],
  guarded: ["const opened = Date.now(); root.innerHTML = m() + '<button id=\"o\">Open</button>'; $('o').onclick = () => { if (!AFTER || Date.now() - opened > 500) root.innerHTML = m() + '<button>Close</button>'; };", 'same', /^The same words/, [{ do: 'click', control: 'button:Open' }]],
  // as Vue does: what hears of a press only after something else did, hears nothing in the same millisecond
  after_parent: ["form('<div id=\"p\"><button id=\"x\">Add</button></div>'); $('i').focus(); let at = Date.now(); $('i').onblur = () => { at = Date.now(); }; $('p').onclick = () => { if (AFTER && Date.now() > at) $('t').textContent = 'One more'; };", 'differs', /^Press “Add” with a finger at 390 × 620 or a mouse at 1200 × 800: today it does nothing, in the proposal it changes something/],
  preview: ["form('<canvas id=\"c\" width=\"900\" height=\"900\"></canvas><button id=\"x\">Preview</button><p id=\"s\"></p>'); $('i').focus(); $('x').onclick = () => $('c').toBlob((b) => { const f = new FileReader(); f.onload = () => { $('s').textContent = 'Ready ' + f.result.length; }; f.readAsDataURL(b); });", 'same', /the same comes of a press on each of the 3 things/],
  speckled: ["form('<canvas id=\"c\" width=\"60\" height=\"60\"></canvas><button id=\"x\">Roll</button>'); $('i').focus(); $('x').onclick = () => { const g = $('c').getContext('2d'); g.fillStyle = 'hsl(' + Math.floor(performance.timeOrigin * 10) % 360 + ' 90% 50%)'; g.fillRect(0, 0, 60, 60); };", 'unknown', /Not compared: a press on “Roll”, which does not come to the same twice/],
  early: ["root.innerHTML = m() + '<p>' + (AFTER && confirm('Go on?') ? 'Yes' : 'No') + '</p>';", 'differs', /^(?!.*“Yes”).*message of the browser “asks “Go on\?””/],
  pointed: ["form('<style>#send:hover { background: ' + (AFTER ? 'red' : 'green') + '; }</style>'); $('i').focus(); $('send').onclick = () => {};", 'same', /the same comes of a press on each of the 2 things/],
  confirms: ["form('<button id=\"x\">Delete</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER || confirm('Delete it for good?')) done(); };", 'differs', /^Press “Delete” with [^:]+: today the browser says nothing, in the proposal the browser asks “Delete it for good\?”\./],
  alerts: ["form('<button id=\"x\">Check</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) alert('All is well'); };", 'differs', /^Press “Check” with [^:]+: today the browser says “All is well”, in the proposal the browser says nothing\./],
  answered: ["form('<button id=\"x\">Delete</button>'); $('i').focus(); $('x').onclick = () => { if (confirm('Sure?') && prompt('Why?', 'old') === 'old' && !AFTER) done(); };", 'differs', /^Press “Delete” with [^:]+: today it works, in the proposal it does nothing/],
  address: ["form('<button id=\"x\">Filter</button>'); $('i').focus(); $('x').onclick = () => { history.pushState({}, '', AFTER ? '#wrong' : '#open'); };", 'differs', /^Press “Filter” with [^:]+: in the proposal something else comes of it/],
  far: ["form('<style>.on #far { background: ' + (AFTER ? 'red' : 'green') + '; }</style><button id=\"x\">Mark</button><div style=\"height:2500px\"></div><div id=\"far\">Far</div>'); $('i').focus(); $('x').onclick = () => { root.className = 'on'; };", 'differs', /^Press “Mark” with [^:]+: in the proposal something else comes of it/],
  far_mark: ["form('<style>.on #far::before { color: ' + (AFTER ? 'red' : 'green') + '; } #far::before { content: \"!\"; }</style><button id=\"x\">Mark</button><div style=\"height:2500px\"></div><div id=\"far\">Far</div>'); $('i').focus(); $('x').onclick = () => { root.className = 'on'; };", 'differs', /^Press “Mark” with [^:]+: in the proposal something else comes of it/],
  painted: ["form('<canvas id=\"c\" width=\"60\" height=\"60\"></canvas><button id=\"x\">Paint</button>'); $('i').focus(); $('x').onclick = () => { const g = $('c').getContext('2d'); g.fillStyle = AFTER ? 'red' : 'green'; g.fillRect(0, 0, 60, 60); };", 'differs', /^Press “Paint” with [^:]+: in the proposal something else comes of it/],
  words: ["form('<button id=\"x\">Add</button>'); $('i').focus(); $('x').onclick = () => root.insertAdjacentHTML('beforeend', '<a href=\"' + (AFTER ? '/b' : '/a') + '\">More</a>');", 'differs', /^Press “Add” with [^:]+: in the proposal something else comes of it/],
  moved: ["form('<input id=\"j\" aria-label=\"Other\"><button id=\"x\">Go on</button>'); $('i').focus(); $('x').onclick = () => $(AFTER ? 'i' : 'j').focus();", 'differs', /^Press “Go on” with [^:]+: in the proposal something else comes of it/],
  scrolls: ["form('<div id=\"l\" style=\"height:60px;overflow:hidden\"><div style=\"height:300px\"></div></div><button id=\"x\">Down</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) $('l').scrollTop = 90; };", 'differs', /^Press “Down” with [^:]+: today it changes something but leads to no other state, in the proposal it does nothing/],
  frame: ["form('<button id=\"x\">Play</button>'); $('i').focus(); $('x').onclick = () => root.insertAdjacentHTML('beforeend', '<iframe srcdoc=\"A\"></iframe>');", 'unknown', /Not compared: a press on “Play”, after which there is something that is not read: what is inside a frame/],
  asking: ["form('<button id=\"x\">Load</button>'); $('i').focus(); $('x').onclick = () => { fetch('/more').catch(() => {}); };", 'unknown', /Not compared: a press on “Load”, after which the mockup has a gap: The page asked for \/more/],
  chance: ["form('<button id=\"x\">Roll</button>'); $('i').focus(); $('x').onclick = () => root.append(String(performance.timeOrigin));", 'unknown', /Not compared: a press on “Roll”, which does not come to the same twice \(on both sides\)/],
  opens: ["form('<button id=\"x\">Site</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) open('/site'); };", 'differs', /^Press “Site” with [^:]+: today it leaves the page, in the proposal it does nothing/],
  reloads: ["form('<button id=\"x\">Site</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) location.reload(); };", 'differs', /^Press “Site” with [^:]+: today it leaves the page, in the proposal it does nothing/],
  goes: ["form('<button id=\"x\">Site</button>'); $('i').focus(); $('x').onclick = () => { if (!AFTER) location.href = '/site'; };", 'differs', /^Press “Site” with [^:]+: today it leaves the page, in the proposal it does nothing/],
  reloads_both: ["form('<button id=\"x\">Site</button>'); $('i').focus(); $('x').onclick = () => { location.hash = ''; location.reload(); };", 'same', /./],
  // the same address in two folders is the same, and another one is not
  goes_both: ["form('<button id=\"x\">Next</button>'); $('i').focus(); $('x').onclick = () => { location.href = 'next.html'; };", 'same', /the same comes of a press on each of the 3 things/],
  goes_elsewhere: ["form('<button id=\"x\">Next</button>'); $('i').focus(); $('x').onclick = () => { location.search = AFTER ? '?tab=2' : '?tab=1'; };", 'differs', /^Press “Next” with [^:]+: in the proposal something else comes of it/],
  submits: ["root.innerHTML = m() + '<form><input id=\"i\" name=\"n\" aria-label=\"Name\"><button>Find</button></form>'; $('i').focus();", 'same', /the same comes of a press on/],
  downloads: ["form('<button id=\"x\">Save</button>'); $('i').focus(); $('x').onclick = () => { if (AFTER) return done(); const a = document.createElement('a'); a.href = 'data:text/plain,x'; a.download = 'x.txt'; a.click(); };", 'differs', /^Press “Save” with [^:]+: today it does nothing, in the proposal it works/],
  follows: ["form('<a href=\"/site\" id=\"x\">Site</a>'); $('i').focus(); $('x').onclick = (e) => { if (AFTER) e.preventDefault(); };", 'differs', /^Press “Site” with [^:]+: today it leaves the page, in the proposal it does nothing/],
  other_state: ["const l = innerHeight < 700; form(); if (l) $('m').textContent = 'done.'; $('i').focus();", 'unknown', /Not compared: .*before which the page was not in this state again/],

  // ---- what is read ----
  ticked: ["root.innerHTML = m() + '<input type=\"checkbox\" aria-label=\"Agree\">'; root.querySelector('input').checked = AFTER;", 'differs', /checkbox “Agree” has no checked today and checked in the proposal/],
  partly: ["root.innerHTML = m() + '<input type=\"checkbox\" aria-label=\"All\">'; root.querySelector('input').indeterminate = AFTER;", 'differs', /checkbox “All” has no indeterminate today and indeterminate in the proposal/],
  filled: ["root.innerHTML = m() + '<input aria-label=\"Code\">'; root.querySelector('input').value = AFTER ? 'b' : 'a';", 'differs', /textbox “Code” has value “a” today and value “b” in the proposal/],
  refers: ["root.innerHTML = m() + '<p id=\"a\">One</p><p id=\"b\">Two</p><button aria-describedby=\"' + (AFTER ? 'b' : 'a') + '\">Go</button>';", 'differs', /button “Go” has aria-describedby /],
  made_up: ["root.innerHTML = m() + '<button name=\"' + (AFTER ? ':r1:' : ':r2:') + '\">Go</button>';", 'same', /^The same words/],
  shades: ["root.innerHTML = m() + '<canvas width=\"9\" height=\"9\"></canvas>'; const g = root.querySelector('canvas').getContext('2d'); g.fillStyle = AFTER ? 'rgb(200,200,200)' : 'rgb(205,200,200)'; g.fillRect(0, 0, 9, 9);", 'differs', /drawn differently/],
  more: ["root.innerHTML = m() + '<div style=\"height:3000px\"></div>'; onscroll = () => { fetch('/more').catch(() => {}); };", 'unknown', /Not compared: the page as it scrolls, where it says: The page asked for \/more/],
  twice: ["root.innerHTML = m() + '<b></b>'.repeat(Math.floor(performance.timeOrigin * 10) % 997);", 'unknown', /Not compared: .*the page, which is not the same on two visits/],

  // ---- what can be pressed ----
  nohand: ["form('<div id=\"x\">Pro plan</div>'); $('i').focus(); $('x').onclick = AFTER ? () => {} : done;", 'differs', /^Press “Pro plan” with [^:]+: today it works, in the proposal it does nothing/],
  listens: ["root.innerHTML = m() + '<div id=\"x\">Pro plan</div>'; if (!AFTER) $('x').addEventListener('click', done);", 'differs', /only today’s page has div “Pro plan”, which listens for a press, there/],
  hand: ["form('<div id=\"x\" style=\"cursor:pointer\">Pro plan</div>'); $('i').focus(); root.onclick = (e) => { if (e.target.id === 'x' && !AFTER) done(); };", 'differs', /^Press “Pro plan” with [^:]+: today it works, in the proposal it does nothing/],
  holds: ["form('<div id=\"x\">All <button>Plans</button></div>'); $('i').focus(); $('x').addEventListener('click', () => {});", 'same', /the same comes of a press on each of the 3 things/],
  // what listens for everything listens for others
  ears: ["form('<div id=\"x\">Board</div>'); $('i').focus(); for (let n = 0; n < 25; n++) $('x').addEventListener(n ? 'own' + n : 'click', () => {});", 'same', /the same comes of a press on each of the 2 things/],
  inner: ["form('<x-a id=\"a\"></x-a>'); const s = $('a').attachShadow({ mode: 'closed' }); s.innerHTML = '<button>Inside</button>'; s.firstChild.onclick = AFTER ? () => {} : done; $('i').focus();", 'differs', /^Press “Inside” with [^:]+: today it works, in the proposal it does nothing/],
  off: ["root.innerHTML = m() + '<button style=\"color:#000;background:#ccc;border:0\"' + (AFTER ? ' disabled' : '') + '>Go</button>';", 'differs', /button “Go” has no disabled today and disabled in the proposal/],
  over: ["root.innerHTML = m() + '<button>Go</button><div style=\"position:fixed;inset:0' + (AFTER ? '' : ';pointer-events:none') + '\"></div>';", 'differs', /button “Go” has no out of reach today and out of reach in the proposal/],
  sideways: ["root.innerHTML = m() + '<div style=\"width:300px;overflow-x:auto;white-space:nowrap\"><div style=\"display:inline-block;width:900px;height:40px\"></div><div style=\"display:inline-block;width:80px;height:40px;background:' + (AFTER ? 'red' : 'green') + '\"></div></div>';", 'differs', /where one has to scroll/],
  tall: ["root.innerHTML = m() + '<div style=\"height:1900px;overflow:auto\"><div style=\"height:3000px\"></div></div>';", 'unknown', /Not compared: a part that scrolls by itself and does not fit on the screen/],
  calmer: ["root.innerHTML = m() + (matchMedia('(prefers-reduced-motion: reduce)').matches ? '' : '<p>' + AFTER + '</p>');", 'same', /^The same words/],
};
// a tip that is kept in the browser's own database once it was closed
const TIP = "const db = (fn) => { const r = indexedDB.open('tips', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => fn(r.result); }; root.innerHTML = m() + '<p id=\"tip\">Drag a row to move it <button id=\"x\">Got it</button></p>'; $('x').onclick = () => { db((d) => d.transaction('s', 'readwrite').objectStore('s').put(1, 'seen')); $('tip').remove(); }; db((d) => { const q = d.transaction('s').objectStore('s').get('seen'); q.onsuccess = () => { if (q.result) $('tip')?.remove(); }; });";
for (const c of Object.values(CASES)) if (c[0] === 'TIP') c[0] = TIP;
const cases = (after) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>* { outline: none !important; }</style><body><div id="root"></div><script>${runtime}
let S; const AFTER = ${after}; const mock = installMock({ reads: {}, writes: { save: () => null }, data: () => null, onPage: () => true,
  scenarios: { ${Object.keys(CASES).map((s) => `${s}() { S = '${s}'; }`).join(', ')} }, regions: { c: { ${[...Object.keys(CASES), 'done'].map((s) => `'c.${s}': (see) => see.sees('#m', '${s}.')`).join(', ')} } } });
const root = document.querySelector('#root'); const $ = (id) => document.getElementById(id); const m = () => '<p id="m">' + S + '.</p>'; const done = () => { root.innerHTML = '<p id="m">done.</p>'; };
const form = (more = '') => { root.innerHTML = m() + '<input id="i" aria-label="Name"><p id="t" style="height:120px;margin:0">Taken</p><button id="send">Send</button>' + more; };
const quotes = (two, ms) => { const says = ['It saves us hours', two, 'The whole team uses it']; let k = 0; root.innerHTML = m() + '<button id="o">Sign in</button><blockquote id="q">' + says[0] + '</blockquote>'; setInterval(() => { $('q').textContent = says[k = (k + 1) % 3]; }, ms); };
const inView = (start, text) => { root.innerHTML = m() + '<div style="height:1500px"></div><blockquote id="q" style="height:60px">' + text + '</blockquote>'; new IntersectionObserver((list, o) => { if (list.some((e) => e.isIntersecting)) { o.disconnect(); start(); } }).observe($('q')); };
const box = (color) => '<div id="d" style="width:200px;height:200px;background:' + color + '"></div>';
const chart = (bars, ms) => { root.innerHTML = m() + '<canvas id="c" width="120" height="120"></canvas>'; const g = $('c').getContext('2d'); const from = Date.now();
  const draw = () => { const p = Date.now() - from; g.clearRect(0, 0, 120, 120); bars.forEach((b, i) => g.fillRect(i * 40, 0, 30, ms === Infinity ? 20 + p % 90 : b * 10 * Math.min(1, p / ms))); if (p < ms) requestAnimationFrame(draw); }; draw(); };
mock.gallery({ render: () => ({ ${Object.entries(CASES).map(([s, [code]]) => `${s}() { ${code} }`).join(',\n')} })[S]() });
</script></body>`;
for (const [dir, after] of [['cb', false], ['ca', true]]) { put(`${dir}/app.html`, cases(after)); put(`${dir}/NOTICES.txt`, 'none'); }
put('cases/c.md', `# C\n\n\`\`\`mermaid\nstateDiagram-v2\n${Object.keys(CASES).map((s) => `    state "c.${s}<br/>The ${s}" as ${s}`).join('\n')}\n    [*] --> control\n${Object.keys(CASES).slice(1).map((s) => `    control --> ${s} : go`).join('\n')}\n\`\`\`\n`);
put('cases.json', JSON.stringify({ paths: Object.fromEntries(Object.keys(CASES).map((s) => [`c.${s}`, { scenario: s, steps: CASES[s][3] || [] }])) }));
const tried = run('sides.mjs', '--before', 'cb', '--after', 'ca', '--flows', 'cases', '--plan', 'plan.mjs', '--report', 'cases.json', '--out', 'cfound', '--workers', '12');
const told = fs.existsSync(path.join(tmp, 'cfound/sides.json')) ? JSON.parse(fs.readFileSync(path.join(tmp, 'cfound/sides.json'), 'utf8')).states : {};
for (const [s, [, verdict, says]] of Object.entries(CASES)) await test(`held against each other: ${s}`, () => { const got = told[`c.${s}`]; assert.ok(got, tried.stdout); assert.equal(got.verdict, verdict, got.says); assert.match(got.says, says); });

await test('once a finger\'s press is over, the mouse goes away from what was pressed and stays away', async () => {
  const { clock } = await import('../.flowchad/skills/flow-mock/scripts/clock.mjs'); const { eyes } = await import('../.flowchad/skills/flow-mock/scripts/read.mjs'); const b = await chromium.launch();
  try {
    const page = await (await b.newContext({ viewport: { width: 390, height: 620 }, hasTouch: true })).newPage(); await page.addInitScript({ content: `(${clock})(${Date.now()}); (${eyes})(); globalThis.flowMock = { configuration: () => ({}) };` });
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body><p>Words</p><button>Send</button>' })); await page.goto('http://app.test/');
    const { point } = await page.evaluate(() => globalThis.flowEyes.ready('button:Send', false)); await page.touchscreen.tap(...point); assert.equal(await page.evaluate(() => globalThis.flowEyes.tapped()), true);
    await page.mouse.move(...await page.evaluate(() => globalThis.flowEyes.off())); await page.waitForTimeout(400); assert.equal(await page.evaluate(() => document.querySelector('button').matches(':hover')), false);
  } finally { await b.close(); }
});
await test('at one window size a finger and a mouse lose the same press, and in another size neither does', async () => {
  const b = await chromium.launch();
  try { for (const [height, hasTouch, ends] of [[620, true, 'c.low'], [620, false, 'c.low'], [800, true, 'c.done'], [800, false, 'c.done']]) {
    const page = await (await b.newContext({ viewport: { width: 390, height }, hasTouch })).newPage(); assert.equal(await mountStory(page, `file://${tmp}/cb/app.html`, { story: 'low', props: { steps: [], still: true } }), '');
    const r = await page.locator('#send').boundingBox(); const at = [r.x + r.width / 2, r.y + r.height / 2]; if (hasTouch) await page.touchscreen.tap(...at); else await page.mouse.click(...at, { delay: 50 });
    assert.equal(await page.evaluate(() => globalThis.flowMock.settled().then(() => Object.values(globalThis.flowMock.states()).flat().join(' '))), ends, `${height}, ${hasTouch ? 'finger' : 'mouse'}`);
  } } finally { await b.close(); }
});

const browser = await chromium.launch(); const { url, close } = await serve(path.join(tmp, 'out'));
const chip = (host) => host.locator('#what .chip').innerText(); const lit = (host, key) => side(host, key).getAttribute('data-states');
await test('on a desktop either side can be used, and the other stays where it is', async () => {
  const { page, host } = await openClosed(browser, url, { width: 1200, height: 800 });
  assert.equal(await host.locator('h1 + p').textContent(), '3 of 5 states differ, 1 could not be compared, 1 is the same.');
  await pick(host, 'f.failed'); assert.equal(await chip(host), 'Differs'); await app(host, 'after').getByRole('button', { name: 'Try again' }).click();
  await host.waitForFunction(() => document.querySelector('[data-side=after]').dataset.states === 'f.shown'); assert.equal(await lit(host, 'before'), 'f.failed');
  assert.equal(await side(host, 'after').locator('h2 span').innerText(), 'now: The shown');
  await pick(host, 'f.help'); assert.equal(await chip(host), 'Not compared'); assert.match(await side(host, 'after').locator('.say.bad').innerText(), /could not be reached/);
  await pick(host, 'f.loading'); assert.equal(await chip(host), 'Same'); await side(host, 'before').getByRole('button', { name: 'Fail' }).click();
  await host.waitForFunction(() => document.querySelector('[data-side=before]').dataset.states === 'f.failed'); assert.equal(await lit(host, 'after'), 'f.loading');
  await host.locator('#next').click(); assert.equal(await host.locator('#what b').innerText(), 'The shown'); await page.context().close();
});
// In a frame the browser does not give an app the keyboard before it is touched. The app
// is told that it has it (runtime/mock.js), or the fault that is listed would not show.
await test('a first press in a closed frame loses what it loses on the page itself, and the other side is left alone', async () => {
  const { page, host } = await openClosed(browser, url, { width: 1200, height: 800 }); await pick(host, 'f.form');
  const send = (key) => app(host, key).getByRole('button', { name: 'Send' }); const taken = (key) => app(host, key).getByText('Taken').count();
  await send('before').click({ delay: 50 }); await page.waitForTimeout(400);
  assert.equal(await lit(host, 'before'), 'f.form', 'the press was not lost'); assert.equal(await taken('before'), 0); assert.equal(await taken('after'), 1, 'the other side was told');
  await send('after').click({ delay: 50 }); await host.waitForFunction(() => document.querySelector('[data-side=after]').dataset.states === 'f.shown'); await page.context().close();
});
await test('from 360 to 600 pixels one side is in sight at a time, at its full size', async () => {
  for (const width of [360, 600]) {
    const { page, host } = await openClosed(browser, url, { width, height: 740 }); await pick(host, 'f.failed');
    for (const key of ['before', 'after']) { await host.locator(`[data-show=${key}]`).tap(); assert.equal(await host.locator(`[data-side=${key === 'before' ? 'after' : 'before'}]`).evaluate((x) => x.inert), true); assert.equal(Math.round((await side(host, key).locator('iframe').boundingBox()).width), width); }
    await app(host, 'after').getByRole('button', { name: 'Try again' }).tap(); await host.waitForFunction(() => document.querySelector('[data-side=after]').dataset.states === 'f.shown'); await page.context().close();
  }
});
await test('on a phone a long explanation leaves the app the screen, and all of it is one tap away', async () => {
  const { page, host } = await openClosed(browser, url, { width: 390, height: 844 });
  const long = 'Only the proposal shows “Try again”. '.repeat(12).trim(); await host.evaluate((text) => { states.get('f.failed').says = text; }, long);
  const high = async () => (await side(host, 'after').locator('iframe').boundingBox()).height; const more = host.locator('#more');
  const cut = () => host.evaluate(() => { const p = document.querySelector('#why'); return p.scrollHeight > p.clientHeight + 1; });
  await pick(host, 'f.failed'); assert.ok(await high() >= 844 * 0.6, `the app has ${await high()} of 844 pixels`); assert.equal(await cut(), true); assert.equal(await more.innerText(), 'More');
  assert.ok((await more.boundingBox()).height >= 44); await more.tap(); assert.equal(await cut(), false); assert.equal(await host.locator('#why').innerText(), long); assert.equal(await more.innerText(), 'Less'); assert.equal(await lit(host, 'after'), 'f.failed', 'reading it lost the state');
  await more.tap(); assert.equal(await cut(), true);
  for (const [text, open] of [['Only the proposal shows “quarterly_report_final_version_for_the_board_2026_and_one_more.pdf”.', false], [long.repeat(6), true]]) {
    await host.evaluate((x) => { states.get('f.failed').says = x; }, text); await pick(host, 'f.failed'); if (open) await more.tap();
    assert.equal(await host.evaluate(() => { const p = document.querySelector('#why'); return p.scrollWidth > p.clientWidth; }), false, 'a long word is cut at the side');
    const foot = await host.locator('#switch').boundingBox(); assert.ok(foot.y + foot.height <= 845, 'Today and Proposed were pushed off the screen');
  }
  const end = () => host.evaluate(() => { const p = document.querySelector('#why'); p.scrollTop = 9999; return p.scrollTop; }); const top = () => host.evaluate(() => document.querySelector('#why').scrollTop);
  assert.ok(await end() > 0); await more.tap(); assert.equal(await top(), 0, 'Less shows the middle of the text');
  await more.tap(); assert.ok(await end() > 0); await pick(host, 'f.failed'); assert.equal(await top(), 0, 'the next text opens in its middle');
  await pick(host, 'f.loading'); assert.equal(await more.isVisible(), false, 'nothing is cut there'); await page.context().close();
  const wide = await openClosed(browser, url, { width: 1200, height: 800 }); await wide.host.evaluate((text) => { states.get('f.failed').says = text; }, long); await pick(wide.host, 'f.failed');
  assert.equal(await wide.host.locator('#more').isVisible(), false); assert.equal(await wide.host.evaluate(() => { const p = document.querySelector('#why'); return p.scrollHeight <= p.clientHeight + 1; }), true); await wide.page.context().close();
});
await test('it opens from disk on the state its address names', async () => {
  const page = await browser.newPage(); await page.goto(`file://${tmp}/out/index.html#f-form`); await page.waitForFunction(() => document.body.dataset.busy === 'no');
  for (const key of ['before', 'after']) assert.equal(await page.locator(`[data-side=${key}]`).getAttribute('data-states'), 'f.form');
});
close(); await browser.close();

console.log(failures ? `\n${failures} sides page test(s) failed` : '\nall sides page tests passed');
process.exitCode = failures ? 1 : 0;
