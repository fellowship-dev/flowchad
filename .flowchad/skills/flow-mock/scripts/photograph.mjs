#!/usr/bin/env node
// photograph.mjs — use the page as a reader would: pick every state by its name,
// on a phone and on a desktop, and see that the app lands in it. Takes a picture
// of each, as a side that flow-diff's compare.mjs can read. Then once more inside
// a frame that may run scripts and nothing else, as a host may show it: there the
// last step to each state is done by hand, with a finger on the phone.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node photograph.mjs --page <folder> --out <folder> [--name <words>]
//
// Exit: 0 every state was reached each time, 1 one was not, 2 bad input.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';

export const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1200, height: 800 } };
// Where sides.mjs tries what a press comes to: on a phone the page of two builds keeps
// some of the height, so in what is left.
export const PRESSED_AT = { ...SIZES, phone: { ...SIZES.phone, height: 620 } };

// Pick a state in the host page and wait until the app has come to rest.
export async function pick(page, id) {
  if (await page.locator('#flaw').isVisible()) await page.locator('#flaw button').click();
  if (await page.locator('#now').isVisible()) await page.locator('#now').click();
  await page.locator(`[data-state="${id}"]`).click();
  await page.waitForFunction(() => document.body.dataset.busy === 'no', null, { timeout: 20000 });
  await page.waitForTimeout(350); // the app's own fades
  return (await page.evaluate(() => document.body.dataset.states)).split(' ');
}

// One step as a person does it: in the app itself, on the bar that stands for the
// server, or by waiting. Then the state must light up, if only for a moment.
async function byHand(host, app, step, id, touch) {
  await host.evaluate(() => { globalThis.lit = new Set(); new MutationObserver(() => document.body.dataset.states.split(' ').forEach((s) => globalThis.lit.add(s))).observe(document.body, { attributeFilter: ['data-states'] }); });
  const use = (el) => (touch ? el.tap({ timeout: 5000 }) : el.click({ timeout: 5000 }));
  const control = async (key) => { const el = (await app.evaluateHandle((k) => globalThis.flowMock.control(k), key)).asElement(); if (!el) throw new Error(`"${key}" is not there to use`); return el; };
  if (step.do === 'answer' || step.do === 'fail') {
    const row = host.locator('.say').filter({ hasText: await host.evaluate((c) => DATA.calls[c] || c, step.call) });
    await use(row.locator(`[data-server=${step.do}]`).first());
  } else if (step.do === 'click') await use(await control(step.control));
  else if (step.do === 'fill') for (const [key, text] of Object.entries(step.values)) await (await control(key)).fill(text);
  else if (step.do === 'return') await app.evaluate(() => globalThis.flowMock.perform({ do: 'return' }));
  else if (step.do === 'time') await use(app.locator('h1').first());
  else if (step.do === 'escape') await (await app.locator('body').elementHandle()).press('Escape');
  else await app.locator('body').click({ position: { x: 3, y: 3 }, force: true });
  await host.waitForFunction((s) => globalThis.lit.has(s), id, { timeout: 9000 });
}

// On a phone, what is wrong with a state stands in the bar's place, whole, and the
// app keeps the size it has without it.
async function flawShown(page, id) {
  const problems = await page.evaluate((i) => states.get(i).problems, id);
  const card = page.locator('#flaw'); if (!problems.length) return (await card.isVisible()) ? 'shows a problem that is not its own' : null;
  if (!(await card.isVisible())) return 'does not show its problem';
  if ((await card.locator('p').textContent()) !== problems.join(' ')) return 'shows another problem';
  const height = async () => (await page.locator('iframe').boundingBox()).height; const [box, with_] = [await card.boundingBox(), await height()];
  if (box.y + box.height > SIZES.phone.height + 1 || box.y < with_ - 1) return 'shows its problem over something else';
  await card.locator('button').click(); if (await card.isVisible()) return 'cannot close its problem';
  const without = await height(); return Math.abs(without - with_) > 1 ? `gives the app ${with_} pixels with its problem and ${without} without` : null;
}
// A press that the check found lost is in sight here, and lost here too.
async function stillLost(page, id) {
  const names = await page.evaluate((i) => states.get(i).controls, id); const wrong = [];
  for (const name of names) {
    await pick(page, id); const frame = await (await page.waitForSelector('iframe')).boundingBox();
    const app = await (await page.waitForSelector('iframe')).contentFrame(); const b = await app.getByRole('button', { name, exact: true }).boundingBox();
    if (!b || b.y < frame.y || b.y + b.height > frame.y + frame.height) { wrong.push(`"${name}" is out of sight`); continue; }
    await app.evaluate(() => { globalThis.flowMock.configuration(); }); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { delay: 50 }); await page.waitForTimeout(300);
    const lost = await app.evaluate(() => globalThis.flowMock.configuration().lost);
    if (lost !== name) wrong.push(`the press on "${name}" is not lost at this size`); else process.stdout.write(`  ${id}: the press on "${name}" is lost here too\n`);
  }
  return wrong.join(', ') || null;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const WRAP = (sandbox) => `<!doctype html><meta name="viewport" content="width=device-width"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style><iframe sandbox="${sandbox}" src="/index.html"></iframe>`;
// `dir` may also be one file, which then is the page. `policy`, when given, is the content
// security policy of every answer but the host's own page around it.
export async function serve(dir, policy, sandbox = 'allow-scripts') {
  const one = fs.statSync(dir).isFile();
  const server = http.createServer((q, r) => {
    const name = decodeURIComponent(new URL(q.url, 'http://x').pathname); const file = one && name === '/index.html' ? dir : path.join(dir, path.normalize(name));
    if (name === '/') { r.setHeader('content-type', 'text/html'); r.end(WRAP(sandbox)); return; }
    if (policy) r.setHeader('content-security-policy', policy);
    if (!fs.existsSync(file)) { r.statusCode = 404; r.end(); return; }
    r.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream'); r.end(fs.readFileSync(file));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

// Every state in the closed frame, its last step by hand.
async function boxed(browser, dir, out) {
  const { url, close } = await serve(path.resolve(dir)); let wrong = 0; let done = 0;
  for (const [size, viewport] of Object.entries(SIZES)) {
    const touch = size === 'phone';
    const page = await (await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, colorScheme: 'dark' })).newPage();
    const errors = new Set(); page.on('console', (m) => { if (m.type() === 'error') errors.add(m.text().slice(0, 200)); }); page.on('pageerror', (e) => errors.add(e.message.slice(0, 200)));
    await page.goto(url); const host = await (await page.waitForSelector('iframe')).contentFrame(); await host.waitForSelector('[data-state]', { state: 'attached' });
    const all = await host.evaluate(() => [...states.values()].filter((s) => s.path).map((s) => ({ id: s.id, ...s.path })));
    for (const { id, scenario, steps } of all) {
      const last = steps.at(-1);
      try {
        await host.evaluate(([p, i]) => go(p, i), [{ scenario, steps: steps.slice(0, -1) }, last ? null : id]);
        await host.waitForFunction(() => document.body.dataset.busy === 'no', null, { timeout: 20000 });
        const app = await (await host.waitForSelector('iframe')).contentFrame();
        if (last) await byHand(host, app, last, id, touch);
        else await host.waitForFunction((s) => document.body.dataset.states.split(' ').includes(s), id, { timeout: 3000 });
        done++;
      } catch (e) { wrong++; process.stdout.write(`  ! by hand, ${size}: ${id}: ${e.message.split('\n')[0]}\n`); await page.screenshot({ path: path.join(out, `failed-${id}-${size}.png`) }); }
    }
    // where the last state left the flow, the host offers the way back
    const back = host.locator('.say button', { hasText: 'Back to the page' });
    if (await back.isVisible()) {
      await (touch ? back.tap() : back.click());
      const there = await back.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
      if (!there) wrong++; process.stdout.write(`${there ? '' : '  ! '}${size}: Back to the page ${there ? 'works' : 'does nothing'}\n`);
    }
    await page.waitForTimeout(400); await page.screenshot({ path: path.join(out, `dark-${size}.png`) });
    if (touch) { await host.locator('#now').tap(); await page.screenshot({ path: path.join(out, 'dark-phone-list.png') }); }
    for (const e of errors) process.stdout.write(`  ${size}, in the closed frame: ${e}\n`);
    await page.close();
  }
  close();
  process.stdout.write(`${done} states reached with the last step by hand, in a closed frame, ${wrong} not reached\n`);
  return wrong;
}

async function main(argv) {
  const given = (name, or) => { const i = argv.indexOf(`--${name}`); return i < 0 ? or : argv[i + 1]; };
  const dir = given('page'); const out = given('out');
  if (!dir || !out) { process.stderr.write('usage: photograph.mjs --page <folder> --out <folder> [--name <words>]\n'); process.exitCode = 2; return; }
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch(); fs.mkdirSync(out, { recursive: true });
  const states = new Map(); let missed = 0;
  for (const [size, viewport] of Object.entries(SIZES)) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: size === 'phone' ? 2 : 1 });
    await page.goto(pathToFileURL(path.resolve(dir, 'index.html')).href);
    const ids = await page.locator('[data-state]').evaluateAll((all) => all.map((b) => [b.dataset.state, !b.disabled]));
    for (const [id, can] of ids) {
      if (!states.has(id)) states.set(id, { id, shots: {}, notes: {} });
      const state = states.get(id);
      if (!can) { missed++; state.notes[size] = 'The check never came to this state.'; continue; }
      const lit = await pick(page, id).catch((e) => [e.message.split('\n')[0]]);
      if (!lit.includes(id)) { missed++; state.notes[size] = `Not reached: the page is in ${lit.join(', ')}.`; process.stdout.write(`  ! ${size}: ${id} was picked, the page is in ${lit.join(', ')}\n`); }
      const share = (await page.locator('iframe').boundingBox()).height / viewport.height;
      if (share < 0.75) { missed++; process.stdout.write(`  ! ${size}: the app has only ${Math.round(share * 100)}% of the height in ${id}\n`); }
      state.shots[size] = `${id}-${size}.png`;
      await page.screenshot({ path: path.join(out, state.shots[size]) });
      for (const bad of [size === 'phone' && await flawShown(page, id), await stillLost(page, id)].filter(Boolean)) { missed++; process.stdout.write(`  ! ${size}: ${id}: ${bad}\n`); }
    }
    // an address with a state's name opens on it
    const told = await page.evaluate(() => [...states.values()].filter((s) => s.path && s.problems.length).map((s) => [s.id, s.hash]));
    const away = await page.evaluate(() => [...states.values()].filter((s) => s.path && s.path.steps.length).map((s) => [s.id, s.hash]));
    for (const [i, [id, hash]] of [away[0], ...told].entries()) {
      if (i) await page.evaluate((h) => { location.hash = h; }, hash); else { await page.goto('about:blank'); await page.goto(`${pathToFileURL(path.resolve(dir, 'index.html')).href}#${hash}`); }
      const there = await page.waitForFunction((s) => document.body.dataset.busy === 'no' && document.body.dataset.states.split(' ').includes(s), id, { timeout: 20000 }).then(() => true, () => false);
      if (!there) missed++; process.stdout.write(`${there ? '' : '  ! '}${size}: #${hash}${i ? ', written there later,' : ''} ${there ? 'opens' : 'does not open'} on ${id}\n`);
    }
    await page.close();
  }
  const wrong = await boxed(browser, dir, out);
  await browser.close();
  fs.writeFileSync(path.join(out, 'side.json'), `${JSON.stringify({ name: given('name', 'The mockup'), kind: 'drawing', states: [...states.values()] }, null, 2)}\n`);
  process.stdout.write(`${states.size} states picked at ${Object.keys(SIZES).length} sizes, ${missed} not reached\n`);
  if (missed || wrong) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
