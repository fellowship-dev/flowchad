// clock_test.mjs — the time inside a page (clock.mjs), in a real browser: what a page has
// come to when it is said to be at rest, and how long that took by its own clock.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/clock_test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { clock } from '../.flowchad/skills/flow-mock/scripts/clock.mjs';

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const AT = Date.UTC(2026, 0, 2); const browser = await chromium.launch(); let failures = 0;
const PIXEL = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');
// `say(text)` in the page writes what it has come to; `ms()` is the page's time since it began
async function page(fn, { finger = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 600, height: 600 }, hasTouch: finger }); const p = await context.newPage();
  await p.addInitScript({ content: `(${clock})(${AT});` });
  await p.route('**/*', async (r) => {
    const { pathname, searchParams } = new URL(r.request().url()); if (searchParams.has('after')) await new Promise((go) => setTimeout(go, +searchParams.get('after')));
    const [contentType, body] = { '/late.css': ['text/css', 'b {}'], '/late.gif': ['image/gif', PIXEL], '/late.woff2': ['font/woff2', 'no font, which is an answer too'], '/late.txt': ['text/plain', 'x'], '/late.js': ['text/javascript', 'document.getElementById("t").textContent = "come"'], '/slow': ['text/html', '<!doctype html><body><p id="t">Wait</p><script src="late.js?after=700"></script>'] }[pathname] || ['text/html', '<!doctype html><body style="margin:0"><p id="t">Wait</p><div id="d" style="width:200px;height:200px"></div>'];
    await r.fulfill({ contentType, body }).catch(() => {});
  });
  await p.goto('http://localhost/'); await p.evaluate(() => globalThis.flowTime.rest());
  await p.evaluate(() => { const from = performance.now(); Object.assign(window, { d: document.getElementById('d'), ms: () => performance.now() - from, say: (text) => { document.getElementById('t').textContent = text; }, worker: (code) => new Worker(URL.createObjectURL(new Blob([code]))) }); });
  const at = (f) => p.evaluate(f); const rest = () => at(async () => ({ rests: await globalThis.flowTime.rest(), text: document.getElementById('t').textContent, why: globalThis.flowTime.why() }));
  try { return await fn({ p, at, rest }); } finally { await context.close(); }
}
const test = async (name, fn, how) => { try { await page(fn, how); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
// the page does this; at rest it says that, or it never comes to rest and this is why
const comes = (name, does, says, why = null) => test(name, async ({ at, rest }) => { await at(does); const got = await rest(); if (says !== null) assert.equal(got.text, says); assert.equal(got.rests, !why); assert.equal(got.why, why); });

// ---- animations ----
await comes('an animation of eight seconds is seen at its end', () => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 8000 }).onfinish = () => say(`over at ${ms()}`); }, 'over at 8000');
await comes('one that would take longer than ten is not at rest', () => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 12_000 }); }, 'Wait', 'never came to rest');
await comes('a delay counts', () => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 1200 }).onfinish = () => say(Math.round(ms())); }, '1800');
await comes('so does how fast it goes', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 800 }); a.playbackRate = 0.5; a.onfinish = () => say(ms()); }, '1600');
await comes('and where the app puts it', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900 }); a.currentTime = 500; a.onfinish = () => say(ms()); }, '400');
await comes('and when the app says that it began', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); a.startTime = performance.now() - 600; a.onfinish = () => say(`${ms()} from ${a.currentTime}`); }, '400 from 1000');
await comes('it can go back', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); setTimeout(() => a.reverse(), 300); a.onfinish = () => say(ms()); }, '600');
await comes('the app is told that it runs', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); const from = a.startTime; setTimeout(() => say(`${a.playState} ${a.currentTime} ${a.startTime - from} ${a.pending}`), 500); }, 'running 500 0 false');
await comes('what the app paused stays where it is', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); setTimeout(() => { a.pause(); }, 250); setTimeout(() => say(`${a.playState} ${a.currentTime}`), 900); }, 'paused 250');
await comes('and goes on from there', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); setTimeout(() => a.pause(), 250); setTimeout(() => a.play(), 900); a.onfinish = () => say(ms()); }, '1650');
await comes('what the app ended is over', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); a.onfinish = () => say(ms()); setTimeout(() => a.finish(), 100); }, '100');
await comes('what the app called off does not end', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); a.onfinish = () => say('over'); setTimeout(() => a.cancel(), 100); a.oncancel = () => say(a.playState); }, 'idle');
await comes('one that a style sheet starts ends too', () => { document.head.insertAdjacentHTML('beforeend', '<style>@keyframes k { from { opacity: 0; } } .on { animation: k 1900ms; }</style>'); d.className = 'on'; d.onanimationend = () => say(Math.round(ms())); }, '1900');
await test('from when the page’s clock knows of it, however long that took', async ({ p, at, rest }) => { await at(() => { document.head.insertAdjacentHTML('beforeend', '<style>@keyframes k { from { opacity: 0; } } .on { animation: k 1900ms; }</style>'); d.className = 'on'; d.onanimationend = () => say(Math.round(ms())); }); await p.waitForTimeout(300); assert.equal((await rest()).text, '1900'); });
await comes('and a transition', () => { d.style.transition = 'opacity 1800ms'; d.getBoundingClientRect(); d.style.opacity = 0.5; d.ontransitionend = () => say(getComputedStyle(d).opacity); }, '0.5');
await test('one without an end is always shown at the same moment', async ({ at, rest }) => {
  await at(() => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, iterations: Infinity }); }); assert.equal((await rest()).rests, true);
  assert.deepEqual(await at(() => document.getAnimations().map((a) => a.currentTime)), [225]);
});
await test('one that follows scrolling is left alone', async ({ at, rest }) => {
  await at(() => { document.body.style.height = '3000px'; d.animate([{ opacity: 0 }, { opacity: 1 }], { timeline: new ScrollTimeline({ source: document.scrollingElement }) }); }); assert.equal((await rest()).rests, true);
  await at(() => scrollTo(0, 1200)); await rest(); assert.ok(Math.abs(await at(() => +getComputedStyle(d).opacity) - 0.5) < 0.02);
});
await test('while time is passed on, it is as far as that', async ({ at }) => {
  assert.deepEqual(await at(async () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); await globalThis.flowTime.pass(250); return [ms(), a.currentTime, getComputedStyle(d).opacity]; }), [250, 250, '0.25']);
});

// ---- timers ----
await comes('timers run in the order of their time, then of their making', () => { const did = []; const on = (x) => () => { did.push(x); say(did.join()); }; setTimeout(on('c'), 30); setTimeout(on('a'), 10); setTimeout(on('b'), 10); requestAnimationFrame(on('f')); }, 'a,b,f,c');
await comes('also those that a finger’s press left behind', () => { const did = []; const on = (x) => () => { did.push(x); say(did.join()); }; setTimeout(on('b'), 30); setTimeout(on('a'), 10); d.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' })); }, 'a,b');
await comes('one that another calls off at the same moment does not run', () => { let b; setTimeout(() => clearTimeout(b), 10); b = setTimeout(() => say('ran'), 10); }, 'Wait');
await comes('what is due within a second and a half has come', () => { setTimeout(() => say('come'), 1450); }, 'come');
await comes('what is due after it has not', () => { setTimeout(() => say('come'), 1600); }, 'Wait');
await comes('what goes on and ends within ten seconds has ended', () => { let n = 0; const id = setInterval(() => { say(++n); if (n === 9) clearInterval(id); }, 1000); }, '9');
await comes('also beside something that goes on and changes nothing', () => { const on = () => requestAnimationFrame(on); on(); let n = 0; const id = setInterval(() => { say(++n); if (n === 10) clearInterval(id); }, 1000); }, '10');
await comes('what goes on is never at rest', () => { let n = 0; setInterval(() => say(++n), 1000); }, null, 'never came to rest');
await comes('nor in a shadow tree', () => { const s = d.attachShadow({ mode: 'closed' }); globalThis.flowTime.watch(s); let n = 0; setInterval(() => { s.innerHTML = `<b>${++n}</b>`; }, 200); }, null, 'never came to rest');
await comes('nor in a field', () => { const i = document.body.appendChild(document.createElement('input')); let n = 0; setInterval(() => { i.value = ++n; }, 200); }, null, 'never came to rest');
await comes('what goes on and changes nothing does not matter', () => { const on = () => requestAnimationFrame(on); on(); setInterval(() => say('Today'), 300); }, 'Today');
await test('a page that never came to rest stays that, whatever stops later', async ({ at, rest }) => { await at(() => { let n = 0; window.id = setInterval(() => say(++n), 200); }); await rest(); await at(() => clearInterval(window.id)); assert.equal((await rest()).rests, false); });
await comes('unless it starts an animation, which is seen at its end', () => { const on = () => requestAnimationFrame(on); on(); setTimeout(() => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 3000 }).onfinish = () => say('over'); }, 2000); }, 'over');
await comes('the time of day goes along', () => { const from = Date.now(); setTimeout(() => say(`${Date.now() - from} ${new Date() - from}`), 700); }, '700 700');
await comes('an event has the time when it came, whenever it is asked', () => { d.addEventListener('x', (e) => { const from = performance.now(); setTimeout(() => say(e.timeStamp - from), 400); e.timeStamp; }); d.dispatchEvent(new Event('x')); }, '0');

// ---- in real time, beside the clock ----
await test('the page itself is waited for', async ({ p, rest }) => { await p.goto('http://localhost/slow', { waitUntil: 'commit' }); assert.deepEqual(await rest(), { rests: true, text: 'come', why: null }); });
await comes('a style sheet is waited for', () => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'late.css?after=700'; l.onload = () => say('come'); document.head.append(l); }, 'come');
await comes('and an image', () => { const i = new Image(); i.onload = () => say('come'); i.src = 'late.gif?after=700'; document.body.append(i); }, 'come');
await comes('and a font', () => { document.head.insertAdjacentHTML('beforeend', '<style>@font-face { font-family: F; src: url(late.woff2?after=700); } #d { font-family: F; }</style>'); d.textContent = 'x'; document.fonts.onloadingdone = () => say('come'); document.fonts.onloadingerror = () => say('come'); }, 'come');
await comes('and the browser’s own database', () => { const r = indexedDB.open('x', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => { const t = r.result.transaction('s', 'readwrite'); const s = t.objectStore('s'); let n = 0; const on = () => { if (n < 20_000) s.put(n, n++).onsuccess = on; }; on(); t.oncomplete = () => say('kept'); }; }, 'kept');
await comes('and a key that takes long to make', () => { (async () => { const key = await crypto.subtle.importKey('raw', new Uint8Array(8), 'PBKDF2', false, ['deriveBits']); await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: new Uint8Array(8), iterations: 2_000_000 }, key, 256); say('made'); })(); }, 'made');
await comes('messages a script sends to itself take no time of the page’s', () => { const { port1, port2 } = new MessageChannel(); let n = 0; port1.onmessage = () => { if (++n < 10_000) port2.postMessage(0); }; port2.postMessage(0); setTimeout(() => say(n), 10); }, '10000');
await comes('nor does scrolling smoothly', () => { document.body.style.height = '3000px'; scrollTo({ top: 900, behavior: 'smooth' }); setTimeout(() => say(scrollY), 10); }, '900');
await comes('and a worker, from when it is started', () => { worker('const t = Date.now(); while (Date.now() - t < 700); postMessage(1)').onmessage = () => say('counted'); }, 'counted');
await comes('and each time it is told something', () => { const w = worker('onmessage = () => { const t = Date.now(); while (Date.now() - t < 700); postMessage(1); }; postMessage(0)'); let n = 0; w.onmessage = () => { if (++n < 3) w.postMessage(0); say(n); }; }, '3');
await comes('one that never answers is said', () => { worker('1'); }, 'Wait', 'waited in vain for a worker');
await comes('unless it was ended', () => { worker('1').terminate(); }, 'Wait');
await comes('what the clock does not know of has a quarter of a second', () => { setTimeout(() => fetch('late.txt?after=100').then(() => say('come'))); }, 'come');
await test('also when it only draws', async ({ at, rest }) => {
  await at(() => { const c = document.body.appendChild(document.createElement('canvas')); window.g = c.getContext('2d'); fetch('late.txt?after=150').then(() => { window.g.fillRect(0, 0, 9, 9); fetch('late.txt?after=150').then(() => window.g.fillRect(20, 0, 9, 9)); }); }); await rest();
  assert.equal(await at(() => window.g.getImageData(22, 2, 1, 1).data[3]), 255);
});

// ---- a press ----
for (const finger of [false, true]) await test(`a person takes a second to press, and time goes on between the parts of it (${finger ? 'finger' : 'mouse'})`, async ({ p, at, rest }) => {
  await at(() => { window.log = []; for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) d.addEventListener(type, (e) => window.log.push([type, ms(), e.timeStamp - performance.now()])); }); await at(() => globalThis.flowTime.person());
  if (finger) await p.touchscreen.tap(50, 100); else await p.mouse.click(50, 100); await p.waitForFunction(() => window.log.length === 5); await rest();
  const log = await at(() => window.log); const when = Object.fromEntries(log); assert.ok(when.pointerdown >= 1000, JSON.stringify(log)); assert.ok(log.every((x, i) => x[2] === 0 && (!i || x[1] > log[i - 1][1])), JSON.stringify(log));
  if (finger) assert.ok(when.pointerup - when.pointerdown >= 50, JSON.stringify(log));
}, { finger });

await browser.close(); console.log(failures ? `\n${failures} clock test(s) failed` : '\nall clock tests passed'); process.exitCode = failures ? 1 : 0;
