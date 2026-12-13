import { createRequire } from 'node:module'; import path from 'node:path'; import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'noop.js'))('playwright');
const { paths } = JSON.parse(fs.readFileSync('examples/pony/found.json')); const url = pathToFileURL(path.resolve('built/today/app.html')).href;
const b = await chromium.launch(); const jobs = []; for (let i = 0; i < 40; i++) for (const id of ['change.saved', 'change.save_failed', 'change.shown']) for (const phone of [0, 1]) jobs.push([id, phone]);
const times = []; let slow = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) { const [id, phone] = jobs.shift();
  const page = await (await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1200, height: 800 }, hasTouch: !!phone, reducedMotion: 'reduce' })).newPage();
  await page.addInitScript(() => { globalThis.T = []; globalThis.R = 0; const raf = requestAnimationFrame; const l = () => { R++; raf(l); }; raf(l); let fm; Object.defineProperty(globalThis, 'flowMock', { configurable: true, get: () => fm, set: (v) => { fm = v; const c = v.call; T.push(['mock', performance.now() | 0]); } });
    const M = () => new MutationObserver((l) => { T.push([performance.now() | 0, R, ...l.slice(0, 3).map((m) => `${m.type} ${m.target.id || m.target.className || m.target.nodeName} ${m.attributeName || ''}`)]); if (T.length > 400) T.splice(200, 1); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true }); M(); });
  for (let n = 0; n < 2; n++) { const t = Date.now(); await page.goto('about:blank'); await page.goto(`${url}?${encodeURIComponent(JSON.stringify({ scenario: paths[id].scenario, steps: paths[id].steps, still: true }))}`, { waitUntil: 'commit' });
    const ok = await page.waitForFunction(() => globalThis.flowMock?.ready, null, { timeout: 20000, polling: 20 }).then(() => true, () => false); const d = Date.now() - t; times.push(d);
    if (d > 4000 && slow++ < 6) { const r = await page.evaluate(() => ({ R, now: performance.now() | 0, vis: document.visibilityState, msgs: document.querySelectorAll('.msg').length, sheet: document.querySelector('#sheet').innerText, states: flowMock?.states(), trouble: flowMock?.trouble, loud: flowMock?.loud, gate: document.querySelector('#gate').innerText, T: T.slice(0, 30).concat(['…'], T.slice(-30)) })).catch((e) => e.message); console.log(id, phone, n, d, ok, JSON.stringify(r)); } }
  await page.context().close(); } }));
times.sort((a, c) => a - c); console.log('n', times.length, 'median', times[times.length >> 1], 'p95', times[times.length * .95 | 0], 'max', times.at(-1)); await b.close();
