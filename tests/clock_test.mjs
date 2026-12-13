// clock_test.mjs — the time inside a page (clock.mjs), in a real browser: what a page has
// come to when it is read, how long that took by its own clock, and what was still due.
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
  const at = (f) => p.evaluate(f); const rest = () => at(async () => { await globalThis.flowTime.rest(); const text = document.getElementById('t').textContent; return { text, due: await globalThis.flowTime.goesOn() }; });
  try { return await fn({ p, at, rest }); } finally { await context.close(); }
}
const test = async (name, fn, how) => { try { await page(fn, how); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
// the page does this; when it is read it says that, and this was still due
const comes = (name, does, says, due = null) => test(name, async ({ at, rest }) => { await at(does); const got = await rest(); if (says !== null) assert.equal(got.text, says); assert.equal(got.due, due); });

// ---- animations ----
await comes('an animation of a second is seen at its end', () => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }).onfinish = () => say(`over at ${ms()}`); }, 'over at 1000');
await comes('one of two seconds was not over, and is where it is after one and a half', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 2000 }); setTimeout(() => say(a.currentTime), 1500); }, '1500', 'an animation that was not over');
await comes('a delay counts', () => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, delay: 800 }).onfinish = () => say(Math.round(ms())); }, '1400');
await comes('so does how fast it goes', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 }); a.playbackRate = 0.5; a.onfinish = () => say(ms()); }, '1200');
await comes('and where the app puts it', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900 }); a.currentTime = 500; a.onfinish = () => say(ms()); }, '400');
await comes('and when the app says that it began', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); a.startTime = performance.now() - 600; a.onfinish = () => say(`${ms()} from ${a.currentTime}`); }, '400 from 1000');
await comes('it can go back', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); setTimeout(() => a.reverse(), 300); a.onfinish = () => say(ms()); }, '600');
await comes('the app is told that it runs', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); const from = a.startTime; setTimeout(() => say(`${a.playState} ${a.currentTime} ${a.startTime - from} ${a.pending}`), 500); }, 'running 500 0 false');
await comes('what the app paused stays where it is', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); setTimeout(() => { a.pause(); }, 250); setTimeout(() => say(`${a.playState} ${a.currentTime}`), 900); }, 'paused 250');
await comes('and goes on from there', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700 }); setTimeout(() => a.pause(), 250); setTimeout(() => a.play(), 900); a.onfinish = () => say(ms()); }, '1350');
await comes('what the app ended is over', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); a.onfinish = () => say(ms()); setTimeout(() => a.finish(), 100); }, '100');
await comes('what the app called off does not end', () => { const a = d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 }); a.onfinish = () => say('over'); setTimeout(() => a.cancel(), 100); a.oncancel = () => say(a.playState); }, 'idle');
await comes('one that a style sheet starts ends too', () => { document.head.insertAdjacentHTML('beforeend', '<style>@keyframes k { from { opacity: 0; } } .on { animation: k 900ms; }</style>'); d.className = 'on'; d.onanimationend = () => say(Math.round(ms())); }, '900');
await test('from when the page’s clock knows of it, however long that took', async ({ p, at, rest }) => { await at(() => { document.head.insertAdjacentHTML('beforeend', '<style>@keyframes k { from { opacity: 0; } } .on { animation: k 900ms; }</style>'); d.className = 'on'; d.onanimationend = () => say(Math.round(ms())); }); await p.waitForTimeout(300); assert.equal((await rest()).text, '900'); });
await comes('and a transition', () => { d.style.transition = 'opacity 900ms'; d.getBoundingClientRect(); d.style.opacity = 0.5; d.ontransitionend = () => say(getComputedStyle(d).opacity); }, '0.5');
await test('one without an end is always shown at the same moment', async ({ at, rest }) => {
  await at(() => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, iterations: Infinity }); }); assert.equal((await rest()).due, 'an animation without an end');
  assert.deepEqual(await at(() => document.getAnimations().map((a) => a.currentTime)), [225]);
});
await test('one that follows scrolling is left alone', async ({ at, rest }) => {
  await at(() => { document.body.style.height = '3000px'; d.animate([{ opacity: 0 }, { opacity: 1 }], { timeline: new ScrollTimeline({ source: document.scrollingElement }) }); }); assert.equal((await rest()).due, null);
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
await comes('what is due after it has not', () => { setTimeout(() => say('come'), 1600); }, 'Wait', 'a timer due in 0.1 s');
await comes('what goes on is read at the same moment, though it would end', () => { let n = 0; const id = setInterval(() => { say(++n); if (n === 9) clearInterval(id); }, 1000); }, '1', 'a timer every 1 s');
await comes('also beside something that goes on and changes nothing', () => { const on = () => requestAnimationFrame(on); on(); let n = 0; const id = setInterval(() => { say(++n); if (n === 10) clearInterval(id); }, 1000); }, '1', 'a timer every 1 s');
await comes('also a first time that is far off', () => { setInterval(() => say('come'), 60_000); }, 'Wait', 'a timer every 60 s');
await comes('and in a shadow tree', () => { const s = d.attachShadow({ mode: 'closed' }); globalThis.flowTime.watch(s); let n = 0; setInterval(() => { s.innerHTML = `<b>${++n}</b>`; }, 200); }, 'Wait', 'a timer every 0.2 s');
await comes('and in a field', () => { const i = document.body.appendChild(document.createElement('input')); let n = 0; setInterval(() => { i.value = ++n; }, 200); }, 'Wait', 'a timer every 0.2 s');
await comes('what goes on and changes nothing does not matter', () => { const on = () => requestAnimationFrame(on); on(); setInterval(() => say('Today'), 300); }, 'Today');
await comes('a poll that changes nothing does not matter either, however long it takes', () => { setInterval(() => {}, 5000); setTimeout(() => {}, 300_000); }, 'Wait');
await comes('what a loop does within ten seconds is known', () => { const from = Date.now(); const on = () => { if (Date.now() - from > 9000) say('come'); requestAnimationFrame(on); }; on(); }, 'Wait', 'something done frame by frame');
await comes('a task that is put off is a timer', () => { scheduler.postTask(() => say(ms()), { delay: 700 }); }, '700');
await comes('unless it starts an animation later on', () => { const on = () => requestAnimationFrame(on); on(); setTimeout(() => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 3000 }).onfinish = () => say('over'); }, 2000); }, 'Wait', 'a timer due in 0.5 s');
await comes('the time of day goes along', () => { const from = Date.now(); setTimeout(() => say(`${Date.now() - from} ${new Date() - from}`), 700); }, '700 700');
await comes('an event has the time when it came, whenever it is asked', () => { d.addEventListener('x', (e) => { const from = performance.now(); setTimeout(() => say(e.timeStamp - from), 400); e.timeStamp; }); d.dispatchEvent(new Event('x')); }, '0');

// ---- in real time, beside the clock ----
await test('the page itself is waited for', async ({ p, rest }) => { await p.goto('http://localhost/slow', { waitUntil: 'commit' }); assert.deepEqual(await rest(), { text: 'come', due: null }); });
await comes('a style sheet is waited for', () => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'late.css?after=700'; l.onload = () => say('come'); document.head.append(l); }, 'come');
await comes('and an image', () => { const i = new Image(); i.onload = () => say('come'); i.src = 'late.gif?after=700'; document.body.append(i); }, 'come');
await comes('and a font', () => { document.head.insertAdjacentHTML('beforeend', '<style>@font-face { font-family: F; src: url(late.woff2?after=700); } #d { font-family: F; }</style>'); d.textContent = 'x'; document.fonts.onloadingdone = () => say('come'); document.fonts.onloadingerror = () => say('come'); }, 'come');
await comes('and the browser’s own database', () => { const r = indexedDB.open('x', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => { const t = r.result.transaction('s', 'readwrite'); const s = t.objectStore('s'); let n = 0; const on = () => { if (n < 20_000) s.put(n, n++).onsuccess = on; }; on(); t.oncomplete = () => say('kept'); }; }, 'kept');
await comes('and a key that takes long to make', () => { (async () => { const key = await crypto.subtle.importKey('raw', new Uint8Array(8), 'PBKDF2', false, ['deriveBits']); await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: new Uint8Array(8), iterations: 2_000_000 }, key, 256); say('made'); })(); }, 'made');
await comes('messages a script sends to itself take no time of the page’s', () => { const { port1, port2 } = new MessageChannel(); let n = 0; port1.onmessage = () => { if (++n < 10_000) port2.postMessage(0); }; port2.postMessage(0); setTimeout(() => say(n), 10); }, '10000');
await comes('nor does scrolling smoothly', () => { document.body.style.height = '3000px'; scrollTo({ top: 900, behavior: 'smooth' }); setTimeout(() => say(scrollY), 10); }, '900');
const W = 'a worker that may still say something'; await comes('and a worker, from when it is started', () => { worker('const t = Date.now(); while (Date.now() - t < 700); postMessage(1)').onmessage = () => say('counted'); }, 'counted', W);
await comes('and each time it is told something', () => { const w = worker('onmessage = () => { const t = Date.now(); while (Date.now() - t < 700); postMessage(1); }; postMessage(0)'); let n = 0; w.onmessage = () => { if (++n < 3) w.postMessage(0); say(n); }; }, '3', W);
await comes('one that never answers is said', () => { worker('1'); }, 'Wait', W);
await comes('unless it was ended', () => { worker('1').terminate(); }, 'Wait');
await comes('what the clock does not know of has a quarter of a second', () => { setTimeout(() => fetch('late.txt?after=100').then(() => say('come'))); }, 'come');
await comes('an animation it starts has its time too', () => { setTimeout(() => fetch('late.txt?after=150').then(() => { d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 }).onfinish = () => say('over'); })); }, 'over');
await test('also when it only draws', async ({ at, rest }) => {
  await at(() => { const c = document.body.appendChild(document.createElement('canvas')); window.g = c.getContext('2d'); fetch('late.txt?after=150').then(() => { window.g.fillRect(0, 0, 9, 9); fetch('late.txt?after=150').then(() => window.g.fillRect(20, 0, 9, 9)); }); }); await rest();
  assert.equal(await at(() => window.g.getImageData(22, 2, 1, 1).data[3]), 255);
});

// ---- a press ----
for (const finger of [false, true]) await test(`time goes on between the parts of a press (${finger ? 'finger' : 'mouse'})`, async ({ p, at, rest }) => {
  await at(() => { window.log = []; for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) d.addEventListener(type, (e) => window.log.push([type, ms(), e.timeStamp - performance.now()])); });
  if (finger) await p.touchscreen.tap(50, 100); else await p.mouse.click(50, 100); await p.waitForFunction(() => window.log.length === 5); await rest();
  const log = await at(() => window.log); const when = Object.fromEntries(log); assert.ok(log.every((x, i) => x[2] === 0 && (!i || x[1] > log[i - 1][1])), JSON.stringify(log));
  if (finger) assert.ok(when.pointerup - when.pointerdown >= 50, JSON.stringify(log));
}, { finger });

await browser.close(); console.log(failures ? `\n${failures} clock test(s) failed` : '\nall clock tests passed'); process.exitCode = failures ? 1 : 0;
