// temporary: is the press on Cancel lost on a phone, with a finger and with a mouse?
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'noop.js'))('playwright');
const b = await chromium.launch(); const url = pathToFileURL(path.resolve('out/real/app.html')).href;
const steps = [{ do: 'answer', call: 'getProjects' }, { do: 'answer', call: 'getArchivedProjects' }, { do: 'click', control: 'button:New project' }, { do: 'fill', name: 'x', values: { 'textbox:Name': 'Default', 'textbox:Domain (optional)': '' } }, { do: 'click', control: 'button:Create project' }, { do: 'answer', call: 'createProject' }];
for (const [w, h] of [[1200, 900], [390, 844], [390, 784], [390, 705], [390, 640]]) for (const touch of [false, true]) for (const name of ['Cancel', 'Create project']) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch && w < 500 })).newPage();
  await p.goto(`${url}?${encodeURIComponent(JSON.stringify({ scenario: 'usual', steps }))}`); await p.waitForFunction(() => globalThis.flowMock?.ready); await p.waitForTimeout(300);
  const el = p.getByRole('button', { name, exact: true }); await el.scrollIntoViewIfNeeded(); const box = await el.boundingBox();
  if (touch) await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); else { await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); }
  await p.waitForTimeout(300); const c = await p.evaluate(() => globalThis.flowMock.configuration());
  console.log(`PROBE ${w}x${h} ${touch ? 'finger' : 'mouse'} ${name}: ${c.states.create} (at y ${Math.round(box.y)})`); await p.close();
}
await b.close();
