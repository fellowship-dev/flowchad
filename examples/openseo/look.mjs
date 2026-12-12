// temporary: first pictures
import path from 'node:path'; import fs from 'node:fs';
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'noop.js'))('playwright');
const [dir, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [w, h] of [[390, 844], [1200, 800]]) for (const sand of ['plain']) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('console', (m) => console.log(w, m.type(), m.text().slice(0, 600))); page.on('pageerror', (e) => console.log(w, 'PAGEERROR', e.stack?.slice(0, 900)));
  page.on('requestfailed', (r) => console.log(w, 'failed', r.url()));
  await page.addInitScript(() => { window.name = JSON.stringify({ still: true }); });
  await page.goto(pathToFileURL(path.resolve(dir, 'app.html')).href);
  const t = Date.now();
  const shot = async (n) => { try { console.log(w, n, await page.evaluate(async () => { const t = performance.now(); const ok = await flowMock.settled(); const c = flowMock.configuration(); return JSON.stringify({ ok, ms: performance.now() - t, on: c.on, states: c.states, waiting: c.waiting, time: c.time, loud: c.loud, controls: c.controls.map((x) => x.key), open: c.open, n: c.screen.length }); })); } catch (e) { console.log(w, n, 'ERR', e.message.slice(0, 500)); } await page.screenshot({ path: `${out}/${w}-${n}.png` }); };
  await page.waitForTimeout(1500);
  const go = (s) => page.evaluate((s) => flowMock.perform(s), s).catch((e) => console.log(w, JSON.stringify(s), e.message.slice(0, 300)));
  await shot('1-start');
  await go({ do: 'answer', call: 'getProjects' }); await shot('2-list');
  await go({ do: 'answer', call: 'getArchivedProjects' }); await shot('3-archived');
  await go({ do: 'click', control: 'button:New project' }); await shot('4-dialog');
  await go({ do: 'click', control: 'button:Create project' }); await shot('5-missing');
  await go({ do: 'fill', values: { 'textbox:Name': 'Default' } }); await shot('6-filled');
  await go({ do: 'click', control: 'button:Create project' }); await shot('7-saving');
  await go({ do: 'answer', call: 'createProject' }); await shot('8-refused');
  await go({ do: 'escape' }); await shot('9-closed');
  await go({ do: 'click', control: 'button:Restore' }); await shot('a-restoring');
  await go({ do: 'fail', call: 'restoreProject' }); await shot('b-notrestored');
  await go({ do: 'time' }); await shot('c-time');
  console.log(w, 'took', Date.now() - t);
  if (w === 1200) console.log(await page.evaluate(() => flowMock.configuration().screen));
  await page.close();
}
await browser.close();
