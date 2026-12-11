// compare_page_test.mjs — the page of flow-diff/scripts/compare.mjs in a real
// browser: what it says about each state, and how it is used on a phone.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/compare_page_test.mjs
//
// Needs Playwright and a Chromium build, like tests/measure_test.mjs. The
// pictures are screenshots of small pages; the result is opened from disk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { compareSides, readSide, writePage } from '../.flowchad/skills/flow-diff/scripts/compare.mjs';

const require = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'));
const { chromium } = require('playwright');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-page-'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const broken = []; page.on('pageerror', (e) => broken.push(e.message));
let failures = 0;
const test = async (name, fn) => {
  try { broken.length = 0; await fn(); assert.deepEqual(broken, []); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

const screen = async (background, height = 60) => {
  await page.setContent(`<body style="margin:0"><div style="height:${height}px;background:${background}">Come in</div></body>`);
  return page.locator('div').screenshot();
};
const white = await screen('#fff'); const soft = await screen('#f3f4f1'); const tall = await screen('#fff', 6000);
let made = 0;
function side(name, states, more = {}) {
  const folder = path.join(tmp, `side-${++made}`); fs.mkdirSync(folder);
  const listed = Object.entries(states).map(([id, { notes = {}, ...pictures }]) => {
    const shots = {};
    for (const [size, bytes] of Object.entries(pictures)) { shots[size] = `${id} #1 100%-${size}.png`; fs.writeFileSync(path.join(folder, shots[size]), bytes); }
    return { id, shots, notes };
  });
  fs.writeFileSync(path.join(folder, 'side.json'), JSON.stringify({ name, states: listed, ...more }));
  return readSide(folder);
}
async function open(sides, { names, hash = '' } = {}) {
  const out = path.join(tmp, `out-${++made}`);
  writePage(out, sides, compareSides(sides, { names }), 'Join');
  await page.goto('about:blank');
  await page.goto(`file://${out}/index.html${hash}`);
}
const sum = () => page.locator('#sum').innerText();
const tags = (id) => page.locator(`[id="${id}"] .tag`).allTextContents();
const folded = () => page.locator('details section').evaluateAll((all) => all.map((s) => s.id));
const button = (name) => page.getByRole('button', { name, exact: true });

const before = { 'f.same': { phone: white, desktop: white }, 'f.soft': { phone: white, desktop: white }, 'f.desktop': { phone: white, desktop: white } };
const main = side('main', before);
const feature = side('feature', { ...before, 'f.soft': { phone: soft, desktop: soft }, 'f.desktop': { phone: white, desktop: soft } });
const names = new Map([...Object.keys(before), 'f.nobody'].map((id) => [id, '']));

await test('changed states are open, a change at the other size too, and only the same ones are folded', async () => {
  await open([main, feature], { names });
  assert.match(await sum(), /^2 of 4 states changed, 1 has a picture missing on both sides\./);
  assert.deepEqual(await folded(), ['f.same']);
  assert.equal(await page.locator('summary').innerText(), '1 state is the same');
  assert.deepEqual(await tags('f.soft'), ['Changed, 100.0% of the picture on phone', 'Changed, 100.0% of the picture on desktop']);
  assert.deepEqual(await tags('f.desktop'), ['Same on phone', 'Changed, 100.0% of the picture on desktop']);
  assert.deepEqual(await tags('f.same'), ['Same']);
});
await test('a state of the chart that nobody photographed is in sight', async () => {
  assert.deepEqual(await tags('f.nobody'), ['No picture']);
  assert.ok(await page.locator('[id="f.nobody"]').isVisible());
});
await test('each side shows its own picture, also from a file name with # and %', async () => {
  const shown = await page.locator('[id="f.soft"] img').evaluateAll(async (all) => {
    for (const i of all) { i.loading = 'eager'; await i.decode(); }
    return all.map((i) => i.getAttribute('src'));
  });
  assert.deepEqual(shown.map((s) => s.slice(0, 8)), ['shots/1-', 'shots/2-']);
});
await test('the other size, the marks and the focus', async () => {
  await button('Desktop').focus(); await page.keyboard.press('Enter');
  assert.deepEqual(await tags('f.desktop'), ['Changed, 100.0% of the picture on desktop', 'Same on phone']);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Desktop');
  assert.equal(await page.locator('.place').count(), 0);
  await button('Mark what changed').click();
  assert.equal(await page.locator('[id="f.desktop"] .place').count(), 2);
});
await test('a link kept from a page with more sides still shows every state', async () => {
  for (const hash of ['#left=1&right=2', '#left=1', '#right=0', '#left=7&right=7', '#size=tablet']) {
    await open([main, feature], { names, hash });
    assert.equal(await page.locator('section').count(), 4, hash);
    assert.notEqual(await page.locator('#left').inputValue(), await page.locator('#right').inputValue(), hash);
  }
});
await test('a drawing is compared by eye, in the order of the flow', async () => {
  await open([main, side('The drawing', { 'f.same': { phone: white, desktop: white }, 'f.drawn': { phone: white, desktop: white } }, { kind: 'drawing' })]);
  assert.match(await sum(), /^4 states, in the order of the flow\./);
  assert.deepEqual(await tags('f.same'), ['Compare by eye']);
  assert.equal(await button('Mark what changed').count(), 0);
});
await test('picking and swapping sides changes every verdict with them', async () => {
  const shared = { 'f.kept': { phone: white }, 'f.told': { notes: { phone: 'Not reached: timed out.' } } };
  const one = side('main', { ...shared, 'f.old': { phone: white }, 'f.why': { notes: { phone: 'A browser box.' } } }, { commit: 'a1b2c3d4e5' });
  const two = side('feature', { ...shared, 'f.old': { notes: { phone: 'Dropped.' } }, 'f.why': { notes: { phone: 'A browser box.' } } });
  const drawing = side('The drawing', { 'f.drawn': { phone: white, sketch: white }, 'f.kept': { phone: soft } }, { kind: 'drawing' });
  await open([one, two, drawing]);
  const shown = () => page.locator('section:visible').evaluateAll((all) => all.map((s) => s.id));
  const said = (id) => page.locator(`[id="${id}"]`).innerText();
  assert.match(await sum(), /^1 of 5 states changed, 3 have pictures missing on both sides\./);
  assert.deepEqual(await folded(), ['f.kept']);
  assert.deepEqual(await tags('f.old'), ['Gone on the right']);
  assert.match(await said('f.old'), /main · a1b2c3d[^4][\s\S]*Dropped\./);
  // the same words on both sides are no picture of either
  assert.deepEqual(await tags('f.told'), ['No picture']); assert.match(await said('f.told'), /Not reached: timed out\./);
  await page.locator('#left').selectOption('1'); // the one on the right: they swap
  assert.deepEqual([await page.locator('#left').inputValue(), await page.locator('#right').inputValue()], ['1', '0']);
  assert.deepEqual(await tags('f.old'), ['New on the right']);
  await page.locator('#right').selectOption('2');
  assert.deepEqual(await tags('f.kept'), ['Compare by eye on phone', 'No picture on sketch']);
  assert.match(await sum(), /^5 states, in the order of the flow/);
  assert.deepEqual(await shown(), ['f.kept', 'f.told', 'f.old', 'f.why', 'f.drawn']); assert.equal(await page.locator('details').count(), 0);
  assert.deepEqual(await page.locator('[id="f.kept"] img').evaluateAll((all) => all.map((i) => i.getAttribute('src').slice(0, 8))), ['shots/2-', 'shots/3-']);
});
await test('with three builds, the fold and the gaps are those of the two on show', async () => {
  const shown = { 'f.a': { phone: white }, 'f.both': { phone: white, desktop: white }, 'f.gap': { phone: white } };
  const third = side('third', { 'f.a': { phone: soft, desktop: soft }, 'f.both': { phone: white, desktop: white }, 'f.gap': { phone: soft } });
  await open([side('main', shown), side('feature', shown), third]);
  assert.deepEqual(await folded(), ['f.both']);
  assert.match(await sum(), /^0 of 3 states changed, 2 have pictures missing on both sides\./);
  await page.locator('#right').selectOption('2');
  assert.deepEqual(await folded(), ['f.both']);
  // f.gap changed on the phone and has no desktop picture on either side
  assert.match(await sum(), /^2 of 3 states changed, 1 has a picture missing on both sides\./);
});
await test('a note that differs is on the page, and a mark lies on what changed', async () => {
  const low = await screen('linear-gradient(#fff 50%, #000 50%)');
  await open([side('main', { 'f.told': { phone: white, notes: { phone: 'Asks once.' } }, 'f.low': { phone: white } }), side('feature', { 'f.told': { phone: white, notes: { phone: 'Asks twice.' } }, 'f.low': { phone: low } })]);
  assert.deepEqual(await page.locator('[id="f.told"] .note').allTextContents(), ['Asks once.', 'Asks twice.']);
  await button('Mark what changed').click();
  const top = await page.locator('[id="f.low"] .place').first().evaluate((m) => parseFloat(m.style.top));
  assert.ok(top >= 25, `marked from ${top}%`);
});
await test('enlarging a tall picture keeps it readable, scrolls, and flips to the other side', async () => {
  await open([side('main', { 'f.long': { phone: tall } }), side('feature', { 'f.long': { phone: white } })]);
  assert.deepEqual(await tags('f.long'), ['Changed, pictures of different sizes']);
  const small = (await page.locator('[id="f.long"] .shot img').first().boundingBox()).width;
  await page.getByRole('button', { name: 'Enlarge f.long on main, phone' }).click();
  await page.waitForFunction(() => document.querySelector('dialog img').style.width);
  const large = (await page.locator('dialog img').boundingBox()).width;
  assert.ok(large > small * 1.5, `${large} beside ${small}`);
  assert.ok(await page.locator('dialog .view').evaluate((v) => v.scrollHeight > v.clientHeight && v.scrollWidth <= v.clientWidth));
  await page.locator('dialog .flip').click();
  assert.match(await page.locator('dialog p').innerText(), /^feature/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog').getAttribute('open'), null);
});
await test('no sideways scroll on a phone or a desktop', async () => {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await open([main, side('feature/a-very-long-branch-name-that-goes-on-and-on-without-a-break', before)], { names });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width));
  }
});

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`${failures} failed`); process.exit(1); }
