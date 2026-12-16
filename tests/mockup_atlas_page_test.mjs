// mockup_atlas_page_test.mjs — the screens of an atlas taken from builds in a browser, and
// the page read as a person would at 375 and 1440 pixels: it fits, every link lands, every
// picture shows, and a card gives its one-line answer. Needs Playwright:
//   PLAYWRIGHT_DIR=<dir with playwright> node tests/mockup_atlas_page_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WIDTHS, checkAtlas } from '../.flowchad/skills/flow-atlas/scripts/check-atlas.mjs';
import { writeBuild, writeFixture } from './mockup_atlas_fixture.mjs';

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
let failures = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mockup-atlas-page-'));
const script = (name) => fileURLToPath(new URL(`../.flowchad/skills/flow-atlas/scripts/${name}`, import.meta.url));
const node = (name, args) => spawnSync(process.execPath, [script(name), ...args], { encoding: 'utf8', env: process.env });

const at = writeFixture(path.join(tmp, 'atlas'));
const builds = { today: writeBuild(path.join(tmp, 'today'), { colour: '#555555' }), proposed: writeBuild(path.join(tmp, 'proposed')), option: writeBuild(path.join(tmp, 'option'), { colour: '#5b4b8a' }), wrong: writeBuild(path.join(tmp, 'wrong'), { wrong: true }) };
const screens = (done) => { const file = path.join(tmp, `screens-${done}.json`); fs.writeFileSync(file, JSON.stringify({ screens: {
  'demo.start': { today: { scenario: 'any', steps: [], nearest: true }, proposed: { scenario: 'any', steps: [] }, option: { scenario: 'any', steps: [] } },
  'demo.done': { [done]: { scenario: 'any', steps: [{ do: 'click', control: 'button:Go' }] } },
} })); return file; };
const shotDir = path.join(tmp, 'shots');

await test('each screen is taken in each build at both phones, and checked where the build can tell its state', () => {
  const run = node('photograph-mockups.mjs', ['--build', `today=${builds.today}`, '--build', `proposed=${builds.proposed}`, '--build', `option=${builds.option}`, '--screens', screens('proposed'), '--out', shotDir]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const { shots, missed, builds: ids } = JSON.parse(fs.readFileSync(path.join(shotDir, 'shots.json'), 'utf8'));
  assert.deepEqual(missed, []); assert.deepEqual(Object.keys(ids).sort(), ['option', 'proposed', 'today']);
  assert.deepEqual(Object.keys(shots).sort(), ['option demo.start', 'proposed demo.done', 'proposed demo.start', 'today demo.start']);
  assert.equal(shots['today demo.start'].nearest, true); assert.equal(shots['proposed demo.done'].checked, true);
  for (const s of Object.values(shots)) for (const size of ['390x844', '360x640']) assert.deepEqual([...fs.readFileSync(path.join(shotDir, s[size])).subarray(0, 2)], [0xff, 0xd8], 'a JPEG');
});
await test('a build that lands elsewhere is not pictured as that state, and the command fails', () => {
  const out = path.join(tmp, 'wrong-shots');
  const run = node('photograph-mockups.mjs', ['--build', `wrong=${builds.wrong}`, '--screens', screens('wrong'), '--out', out]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const { missed } = JSON.parse(fs.readFileSync(path.join(out, 'shots.json'), 'utf8'));
  assert.deepEqual(missed.map((m) => [m.state, m.size, m.why]), [['demo.done', '390x844', 'landed in no known state'], ['demo.done', '360x640', 'landed in no known state']]);
});

const file = path.join(tmp, 'atlas.html');
await test('the atlas is one file from those pictures', () => {
  const run = node('mockup-atlas.mjs', ['--flows', at.flows, '--plan', at.plan, '--shots', shotDir, '--out', file]);
  assert.equal(run.status, 0, run.stderr); assert.match(run.stdout, /2 of 2 states/);
});

const browser = await chromium.launch();
await test('the check of a page finds what is wrong with one', async () => {
  const broken = path.join(tmp, 'broken.html');
  fs.writeFileSync(broken, '<!doctype html><meta name="viewport" content="width=device-width"><div style="width:2000px">wide</div><a href="#nowhere">x</a><img alt="lost" src="missing.png"><img alt="far" src="https://example.com/x.png">');
  const { wrong } = await checkAtlas(browser, broken, WIDTHS[0]);
  for (const words of [/pixels wider than the window/, /#nowhere goes nowhere/, /picture of lost does not show/, /asked for https:\/\/example\.com\/x\.png/]) assert.ok(wrong.some((w) => words.test(w)), `${words} in ${wrong.join('; ')}`);
});
for (const viewport of WIDTHS) {
  await test(`${viewport.width}: it fits, asks for nothing, every picture shows and every link lands`, async () => {
    const { wrong, links } = await checkAtlas(browser, file, viewport);
    assert.deepEqual(wrong, []); assert.equal(links, 5, 'the flow, its two screens, the decisions and what is not here');
  });
  const context = await browser.newContext({ viewport }); await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage(); await page.goto(pathToFileURL(file).href);
  assert.equal(await page.locator('img[data-shot]').count(), 5);
  await test(`${viewport.width}: the smaller phone shows the other pictures`, async () => {
    const src = () => page.locator('img[data-shot="proposed demo.done"]').getAttribute('src');
    const big = await src(); await page.getByRole('button', { name: '360 × 640' }).click(); assert.notEqual(await src(), big);
    assert.equal(await page.getByRole('button', { name: '360 × 640' }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: '390 × 844' }).click(); assert.equal(await src(), big);
  });
  await test(`${viewport.width}: a card answers in one line to copy`, async () => {
    const card = page.locator('#card-dm-1'); const copy = card.locator('.answer .copy');
    assert.equal(await card.locator('output').textContent(), 'Choose an option'); assert.ok(await copy.isDisabled());
    await card.getByRole('button', { name: 'Choose B' }).click();
    assert.equal(await card.locator('output').textContent(), 'DM-1: B'); assert.equal(await page.locator('#allAnswers').textContent(), 'DM-1: B');
    await copy.click(); await card.locator('.copied').waitFor();
    assert.match(await card.locator('.copied').textContent(), /DM-1: B/);
    if (viewport.width === 1440) assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'DM-1: B');
  });
  await context.close();
}
await browser.close();

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log('all passed');
