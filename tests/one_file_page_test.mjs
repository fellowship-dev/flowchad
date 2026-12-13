// one_file_page_test.mjs — two builds in one file, used in a real browser as a strict host
// shows it: a frame that may only run scripts, no origin, nothing from outside.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/one_file_page_test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { packPage } from '../.flowchad/skills/flow-mock/scripts/one-file.mjs';
import { openClosed } from '../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';
import { bar, pickOne, rested, serveOne, turnTo, until } from '../.flowchad/skills/flow-mock/scripts/photograph-one-file.mjs';
import { GUARDS, LEFT, broken, write } from './one_file_pages.mjs';

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills/flow-mock/scripts/photograph-one-file.mjs');
let failures = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'one-file-page-')); const put = (name, html) => { const to = path.join(tmp, name); fs.writeFileSync(to, html); return to; };
const photograph = (file, page, out, ...more) => new Promise((done) => { let said = ''; const p = spawn(process.execPath, [script, '--file', file, '--page', page, '--out', path.join(tmp, out), ...more], { env: process.env }); for (const from of [p.stdout, p.stderr]) from.on('data', (x) => { said += x; }); p.on('close', (status) => done({ status, said })); });

const page = write(path.join(tmp, 'small')); const { html } = packPage(page); const file = put('small.html', html); const COUNT = Object.keys(LEFT).length;
await test('every state shows what its build shows in a frame of its own, whatever the other build left', async () => {
  const { status, said } = await photograph(file, page, 'pictures'); assert.equal(status, 0, said);
  const all = (COUNT + 1) * 2 * 2; assert.match(said, new RegExp(`^${all} of ${all} times .* 0 things wrong`, 'm')); // both builds and ten switches, at two sizes
});

await test('a file that says something else of a state than its page is not let through', async () => {
  const turned = html.replace('"verdict":"same"', '"verdict":"differs"'); assert.notEqual(turned, html);
  const { status, said } = await photograph(put('turned.html', turned), page, 'turned', '--size', 'desktop'); assert.equal(status, 1, said); assert.match(said, /the file says “differs: .*”, the page “same: .*”/);
});

// Each thing that keeps the two apart, taken out: the check has to see it, in that state.
const queue = Object.entries(GUARDS);
await Promise.all([1, 2, 3, 4].map(async () => { for (let next; (next = queue.shift());) { const [what, { out, sees }] = next;
  await test(`seen when it is taken out: ${what}`, async () => {
    const { status, said } = await photograph(put(`${what}.html`, broken(html, out)), page, `out-${what}`, '--size', 'desktop', '--only', sees.map((s) => `c.${s}`).join()); assert.equal(status, 1, said);
    for (const s of sees) assert.match(said, new RegExp(`! desktop: c\\.${s}, `), `${s} was not told: ${said}`);
  });
} }));

const browser = await chromium.launch(); const DESKTOP = { width: 1200, height: 800 }; const PHONE = { width: 390, height: 844 };
const opened = async (from, viewport, fn) => {
  const asked = []; const { url, close } = await serveOne(from, asked); const all = await openClosed(browser, url, viewport);
  await all.page.evaluate(() => { globalThis.told = []; addEventListener('message', (e) => told.push(e.data)); });
  try { await rested(all.host); await fn(all); assert.deepEqual([...all.bad], []); assert.deepEqual(asked, ['/', '/index.html'], 'the page was asked for again'); assert.deepEqual(await all.page.evaluate(() => told), [], 'the host was told something'); } finally { await all.page.context().close(); close(); }
};
const pressed = (host) => bar(host, '#which [aria-pressed=true]').innerText(); const says = (host) => bar(host, '#says').innerText(); const under = (host) => bar(host, '#name small').innerText();

for (const [size, viewport] of [['desktop', DESKTOP], ['phone', PHONE]]) await test(`${size}: the switch keeps the state and says which build is on screen`, () => opened(file, viewport, async ({ host }) => {
  assert.equal(await pressed(host), 'Today'); assert.match(await under(host), /^Differs/); // it opens on the first difference
  await pickOne(host, 'c.margins'); assert.match(await host.locator('#m').innerText(), /^margins\. The old$/); assert.match(await under(host), /^Same/);
  await turnTo(host, 'after'); await rested(host); assert.equal(await pressed(host), 'The fix'); assert.match(await host.locator('#m').innerText(), /^margins\. The new$/); assert.equal(await bar(host, '#name b').innerText(), 'The margins');
  await pickOne(host, 'c.builtins'); assert.equal(await pressed(host), 'The fix'); assert.match(await under(host), /^Still changing/); await pickOne(host, 'c.marks'); assert.match(await under(host), /^Not compared/);
  await bar(host, '#name').click(); assert.deepEqual(await bar(host, '#list .chip').allInnerTexts(), ['Differs', 'Still changing', 'Not compared']); assert.equal(await bar(host, '#list').innerText().then((t) => t.includes('Only the fix shows “the proposal”.')), true);
  assert.equal(await bar(host).evaluate((b) => { const r = b.querySelector('#which').getBoundingClientRect(); return r.right <= innerWidth && b.scrollWidth <= innerWidth; }), true, 'the bar is too wide');
}));
await test('ten switches without a pause leave the right build in the right state, and nothing of the others', () => opened(file, DESKTOP, async ({ host }) => {
  await pickOne(host, 'c.intervals', 'before'); const size = () => host.evaluate(() => [document.head.childNodes.length, document.documentElement.childNodes.length, document.body.childNodes.length].join()); const was = await size();
  for (let i = 0; i < 10; i++) await turnTo(host, i % 2 ? 'before' : 'after'); await rested(host);
  assert.equal(await pressed(host), 'Today'); assert.equal(await bar(host).getAttribute('data-states'), 'c.intervals'); assert.match(await host.locator('#m').innerText(), /The old$/); assert.equal(await host.locator('#late').innerText(), ''); assert.equal(await size(), was);
}));
await test('the server answers and fails from the bar, and a reload of the app starts it afresh in its place', () => opened(file, DESKTOP, async ({ host }) => {
  await pickOne(host, 'c.waits', 'after'); assert.match(await says(host), /Waiting for the server to load the list/);
  await bar(host, '#says button:text("Answer")').click(); await until(async () => await host.locator('#got').innerText() === 'answered'); await until(async () => !await says(host));
  await host.locator('#root #again').click(); await until(async () => /Waiting/.test(await says(host))); assert.equal(await host.locator('#got').innerText(), ''); assert.match(await host.locator('#m').innerText(), /The new$/);
  await bar(host, '#says button:text("Fail")').click(); await until(async () => await host.locator('#got').innerText() === 'refused');
}));

const glued = write(path.join(tmp, 'glued'), { plain: [''], glue: ["if (!('glue' in window)) Object.defineProperty(window, 'glue', { value: 1 });"], dead: ["throw new Error('dead on arrival');"] });
await test('what cannot be put back is said in the bar, and the check fails on it', async () => {
  const from = put('glued.html', packPage(glued).html); const { status, said } = await photograph(from, glued, 'out-glued', '--size', 'desktop', '--only', 'c.glue'); assert.equal(status, 1, said); assert.match(said, /something was left behind: glue/);
  await opened(from, DESKTOP, async ({ host }) => { assert.equal(await bar(host, '#stuck').innerText(), ''); await pickOne(host, 'c.glue', 'before'); await turnTo(host, 'after'); await rested(host); assert.match(await bar(host, '#stuck').innerText(), /left something behind that the other can find \(glue\)/); });
});
await test('a build that stops, or never says where it is, is not taken for the state that was picked', async () => {
  const { url, close } = await serveOne(put('silent.html', broken(html, [['__flow.parent.postMessage(', '(() => {})(']]))); const { page: p, host } = await openClosed(browser, url, DESKTOP);
  try { await until(async () => /has not said which state it is in/.test(await says(host)), 15000); } finally { await p.context().close(); close(); }
  const dead = await serveOne(path.join(tmp, 'glued.html')); const { page: q, host: h } = await openClosed(browser, dead.url, DESKTOP);
  try { await rested(h); await bar(h, '#name').click(); await bar(h, '[data-state="c.dead"]').click(); await until(async () => /dead on arrival/.test(await says(h))); } finally { await q.context().close(); dead.close(); }
});
await test('it opens from disk too, on the state its address names', async () => {
  const p = await browser.newPage(); await p.goto(`file://${file}#c-margins`); await rested(p.mainFrame()); assert.equal(await bar(p.mainFrame()).getAttribute('data-states'), 'c.margins'); assert.equal(await p.evaluate(() => location.hash), ''); await p.close();
});
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });

console.log(failures ? `\n${failures} one file page test(s) failed` : '\nall one file page tests passed');
process.exitCode = failures ? 1 : 0;
