// state_test.mjs — flow-walk/scripts/state.mjs in a real browser.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/state_test.mjs
//
// Needs Playwright and a Chromium build, like tests/measure_test.mjs. Pages
// are set with page.setContent; the one that reloads comes from a local server.
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { landIn, stillIn, shotName } from '../.flowchad/skills/flow-walk/scripts/state.mjs';

const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'));
const { chromium } = require('playwright');

const browser = await chromium.launch();
const page = await browser.newPage();
let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};
const html = (state, body = '') => `<!doctype html><html data-flow-state="${state}"><body>${body}</body></html>`;
const set = (state) => page.evaluate((s) => { document.documentElement.dataset.flowState = s; }, state);
const quick = { timeout: 300 };

await test('the page is in the state', async () => {
  await page.setContent(html('book.times'));
  assert.deepEqual(await landIn(page, 'book.times', quick), { expected: 'book.times', seen: 'book.times' });
});
await test('it waits for a state that comes later', async () => {
  await page.setContent(html('book.saving', '<script>setTimeout(() => { document.documentElement.dataset.flowState = "book.confirmed"; }, 400)</script>'));
  assert.equal((await landIn(page, 'book.confirmed', { timeout: 5000 })).seen, 'book.confirmed');
});
await test('another state is named, and one whose name only starts the same is another', async () => {
  await page.setContent(html('book.times_full'));
  assert.deepEqual(await landIn(page, 'book.times', quick), { expected: 'book.times', seen: 'book.times_full' });
});
await test('a page with no marker, or an empty one, names no state', async () => {
  await page.setContent('<p>Free times</p>');
  assert.equal((await landIn(page, 'book.times', quick)).seen, null);
  await page.setContent(html(''));
  assert.equal((await landIn(page, 'book.times', quick)).seen, null);
});
await test('two different states on one page are never the one expected', async () => {
  await page.setContent(html('book.times', '<div data-flow-state="book.details"></div>'));
  assert.equal((await landIn(page, 'book.times', quick)).seen, 'book.times, book.details');
});
await test('a page that moved on while it was photographed is not in the state', async () => {
  await page.setContent(html('book.saving'));
  const state = await landIn(page, 'book.saving', quick);
  assert.equal((await stillIn(page, state)).seen, 'book.saving');
  await set('book.confirmed');
  assert.deepEqual(await stillIn(page, state), { expected: 'book.saving', seen: 'book.confirmed' });
});
await test('a step that landed elsewhere stays so when the page arrives late', async () => {
  await page.setContent(html('book.saving'));
  const state = await landIn(page, 'book.times', quick);
  await set('book.times');
  assert.equal((await stillIn(page, state)).seen, 'book.saving');
});
await test('an element that is not shown names no state', async () => {
  await page.setContent('<p>List</p><dialog data-flow-state="book.times">Times</dialog>');
  assert.equal((await landIn(page, 'book.times', quick)).seen, null);
  await page.evaluate(() => document.querySelector('dialog').showModal());
  assert.equal((await landIn(page, 'book.times', quick)).seen, 'book.times');
  await page.setContent('<section data-flow-state="book.times">T</section><section hidden data-flow-state="book.saving">S</section><p style="visibility:hidden" data-flow-state="book.details">D</p>');
  assert.equal((await landIn(page, 'book.times', quick)).seen, 'book.times');
});
await test('a wrapper with no box of its own is shown when its parent is', async () => {
  const wrapped = (attr) => `<div ${attr}><div style="display:contents" data-flow-state="book.times">T</div></div>`;
  await page.setContent(wrapped(''));
  assert.equal((await landIn(page, 'book.times', quick)).seen, 'book.times');
  await page.setContent(wrapped('hidden'));
  assert.equal((await landIn(page, 'book.times', quick)).seen, null);
});
await test('a faded section names nothing, and one that fades in is waited for', async () => {
  await page.setContent('<section data-flow-state="book.times">T</section><section style="opacity:0" data-flow-state="book.saving">S</section>');
  assert.equal((await landIn(page, 'book.times', quick)).seen, 'book.times');
  await page.evaluate(() => { document.querySelectorAll('section')[0].remove(); setTimeout(() => { document.querySelector('section').style.opacity = 1; }, 300); });
  assert.equal((await landIn(page, 'book.saving', { timeout: 5000 })).seen, 'book.saving');
});
await test('the same state named twice, or with spaces around it, is one state', async () => {
  await page.setContent(html(' book.times ', '<main data-flow-state="book.times">T</main>'));
  assert.equal((await landIn(page, 'book.times', quick)).seen, 'book.times');
});
await test('a marker gone for a moment is waited for after the pictures', async () => {
  await page.setContent(html('book.times'));
  const state = await landIn(page, 'book.times', quick);
  await page.evaluate(() => { const d = document.documentElement.dataset; delete d.flowState; setTimeout(() => { d.flowState = 'book.times'; }, 300); });
  assert.equal((await stillIn(page, state)).seen, 'book.times');
  await page.setContent('<p>T</p>');
  assert.equal((await stillIn(page, state, quick)).seen, null);
});
await test('it waits for the state before to leave', async () => {
  await page.setContent('<p data-flow-state="book.saving">S</p><p data-flow-state="book.times">T</p><script>setTimeout(() => document.querySelector("p").remove(), 400)</script>');
  assert.equal((await landIn(page, 'book.times', { timeout: 5000 })).seen, 'book.times');
});
await test('a page that navigates while it is read is read again', async () => {
  // breaks the first `breaks` reads the way a navigation does, then names the state
  const leaving = (breaks, names) => ({ isClosed: () => false, locator: () => ({ evaluateAll: async () => { if (breaks-- > 0) throw new Error('Execution context was destroyed'); return names; } }) });
  const there = { expected: 'book.times', seen: 'book.times' };
  assert.deepEqual(await landIn(leaving(3, ['book.times']), 'book.times', { timeout: 2000 }), there);
  assert.deepEqual(await stillIn(leaving(3, ['book.saving']), there, { timeout: 2000 }), { expected: 'book.times', seen: 'book.saving' });
});
await test('a page that reloads itself a few times is waited for', async () => {
  let asked = 0;
  const server = http.createServer((q, s) => {
    s.setHeader('content-type', 'text/html');
    s.end(++asked > 8 ? html('book.times') : html('book.saving', '<script>setTimeout(() => location.reload(), 15)</script>'));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const page = await browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'commit' }).catch(() => {});
    assert.equal((await landIn(page, 'book.times')).seen, 'book.times');
  } finally { await page.close(); server.close(); server.closeAllConnections(); }
});
await test('a read that only ever breaks says why, and a closed page says so at once', async () => {
  const broken = (closed) => ({ isClosed: () => closed, locator: () => ({ evaluateAll: async () => { throw new Error('no answer'); } }) });
  await assert.rejects(landIn(broken(false), 'book.times', quick), /no answer/);
  const start = Date.now();
  await assert.rejects(landIn(broken(true), 'book.times', { timeout: 5000 }), /no answer/);
  assert.ok(Date.now() - start < 1000);
});
await test('a page that never answers does not hold the walk', async () => {
  const silent = { isClosed: () => false, locator: () => ({ evaluateAll: () => new Promise(() => {}) }) };
  const start = Date.now();
  await assert.rejects(landIn(silent, 'book.times', quick), /did not answer in 300 ms/);
  assert.ok(Date.now() - start < 2000);
});
await test('a page that answered and then fell silent keeps its last answer', async () => {
  let reads = 0;
  const falls = { isClosed: () => false, locator: () => ({ evaluateAll: () => (reads++ ? new Promise(() => {}) : Promise.resolve(['book.saving'])) }) };
  assert.equal((await landIn(falls, 'book.times', quick)).seen, 'book.saving');
});
await test('the marker can have another name', async () => {
  await page.setContent('<html data-flow-state="book.saving"><body><main data-screen="book.times"></main></body></html>');
  const marker = 'data-screen';
  const state = await landIn(page, 'book.times', { ...quick, marker });
  assert.equal(state.seen, 'book.times');
  assert.equal((await stillIn(page, state, { marker })).seen, 'book.times');
});
await test('an id or a marker that cannot be one is refused', async () => {
  await assert.rejects(landIn(page, 'times', quick), /not a state id: "times"/);
  await assert.rejects(landIn(page, 'book.times', { ...quick, marker: 'x"]' }), /not a marker attribute/);
  await assert.rejects(stillIn(page, { expected: 'book.times', seen: 'book.times' }, { marker: 'x"]' }), /not a marker attribute/);
  assert.throws(() => shotName('../times', { width: 375 }), /not a state id/);
});
await test('a picture is named by state, width, theme and visit', async () => {
  assert.equal(shotName('book.times', { width: 375 }), 'book.times-375-light.png');
  assert.equal(shotName('book.times', { width: 1440, theme: 'dark', visit: 2 }), 'book.times-visit2-1440-dark.png');
});

await browser.close();
console.log(failures ? `\n${failures} state test(s) failed` : '\nall state tests passed');
process.exitCode = failures ? 1 : 0;
