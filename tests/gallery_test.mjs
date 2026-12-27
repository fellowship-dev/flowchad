// gallery_test.mjs — a page built on runtime/mock.js is a Playwright gallery: nothing shows
// until window.mount({ story, props }), which resolves at the state, refuses what it cannot
// do, and is what mountStory (scripts/gallery.mjs) and Playwright's own `mount` fixture use.
// A build from before that contract is not comparable, in sides.mjs and in the atlas, never a fault.
//
//   PLAYWRIGHT_DIR=<folder with playwright and @playwright/test> node tests/gallery_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NO_MOUNT, UNMOUNTABLE, mountStory, unmountable } from '../.flowchad/skills/flow-mock/scripts/gallery.mjs';
import { notComparable } from '../.flowchad/skills/flow-mock/scripts/sides.mjs';
import { runtime } from './runtime_text.mjs';

const PW = process.env.PLAYWRIGHT_DIR || process.cwd();
const { chromium } = createRequire(path.join(PW, 'noop.js'))('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-'));
let failures = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

// A list that loads or fails. `empty` is a second story, `broken` one whose app throws.
fs.writeFileSync(path.join(tmp, 'app.html'), `<!doctype html><meta charset="utf-8"><body><h1>App</h1><script>${runtime}
let items = []; let broken = false;
const mock = installMock({ reads: { load: () => items }, writes: {}, data: () => null, onPage: () => true,
  scenarios: { usual() { items = ['An item']; }, empty() { items = []; }, broken() { broken = true; } },
  regions: { f: { 'f.loading': (see) => see.sees('#root', 'Wait'), 'f.shown': (see) => see.sees('li'), 'f.none': (see) => see.sees('#root', 'Nothing'), 'f.failed': (see) => see.sees('#root', 'Broken') } } });
let root;
mock.gallery({
  render() {
    if (broken) throw new Error('the app would not start');
    root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));
    root.innerHTML = '<p>Wait</p>';
    mock.call('load').then((list) => { root.innerHTML = list.length ? '<ul>' + list.map((x) => '<li>' + x + '</li>').join('') + '</ul>' : '<p>Nothing</p>'; }, () => { root.innerHTML = '<p>Broken</p>'; });
  },
  unmount() { root.remove(); },
});
</script></body>`);
const answer = { do: 'answer', call: 'load' };
const found = { paths: { 'f.loading': { scenario: 'usual', steps: [] }, 'f.shown': { scenario: 'usual', steps: [answer] }, 'f.none': { scenario: 'empty', steps: [answer] }, 'f.failed': { scenario: 'usual', steps: [{ do: 'fail', call: 'load' }] } } };
fs.writeFileSync(path.join(tmp, 'found.json'), JSON.stringify(found));
const url = pathToFileURL(path.join(tmp, 'app.html')).href;
// A build of an older flowchad: it shows its first story by itself, and has no window.mount.
const old = path.join(tmp, 'old'); fs.mkdirSync(old);
fs.writeFileSync(path.join(old, 'app.html'), '<!doctype html><body><div id="root"><ul><li>An item</li></ul></div><script>globalThis.flowMock = { ready: true };</script></body>');
const now = path.join(tmp, 'now'); fs.mkdirSync(now); fs.copyFileSync(path.join(tmp, 'app.html'), path.join(now, 'app.html'));
// A head of this flowchad whose entry throws before it calls mock.gallery: it must fail, not pass as old.
const bad = path.join(tmp, 'bad'); fs.mkdirSync(bad);
fs.writeFileSync(path.join(bad, 'app.html'), fs.readFileSync(path.join(tmp, 'app.html'), 'utf8').replace('let root;\nmock.gallery({', "throw new Error('the entry would not load');\nlet root;\nmock.gallery({"));
const HINT = 'A mockup written before `mock.gallery` has to move its opening code into `mock.gallery({ render })`: see flow-mock/references/setup.md, "Upgrading an older mockup".';
// An old-style mockup written before mock.gallery: it runs its opening code at load (before any scenario fills store), ends with mock.start(), and never calls mock.gallery.
const legacy = path.join(tmp, 'legacy'); fs.mkdirSync(legacy);
fs.writeFileSync(path.join(legacy, 'app.html'), `<!doctype html><meta charset="utf-8"><body><script>${runtime}
let store = {};
const mock = installMock({ reads: {}, writes: {}, data: () => null, onPage: () => true, scenarios: { usual() { store = { lines: { a: 1 } }; } }, regions: {} });
Object.entries(store.lines);
mock.start();
</script></body>`);
const refsOf = (file, base, head) => fs.writeFileSync(file, JSON.stringify({ refs: [{ name: 'base', ref: 'main', sha: 'a', built: true, dir: path.basename(base) }, { name: 'head', ref: 'pr', sha: 'b', built: true, dir: path.basename(head) }] }));

const browser = await chromium.launch();
const fresh = async () => (await browser.newContext()).newPage();
const lit = (page) => page.evaluate(async () => { await globalThis.flowMock.settled(); return Object.values(globalThis.flowMock.states()).flat().join(' '); });
try {
  await test('nothing shows before mount', async () => {
    const page = await fresh(); await page.goto(url);
    assert.equal(await page.locator('#root').count(), 0); assert.equal(await page.evaluate(() => typeof window.mount), 'function');
  });
  for (const [state, { scenario, steps }] of Object.entries(found.paths)) await test(`mountStory opens ${state}`, async () => {
    const page = await fresh(); assert.equal(await mountStory(page, url, { story: scenario, props: { steps, still: true } }), ''); assert.equal(await lit(page), state);
  });
  await test('sent nowhere, the server answers by itself', async () => {
    const page = await fresh(); assert.equal(await mountStory(page, url, { story: 'usual' }), '');
    await page.waitForSelector('li'); assert.equal(await lit(page), 'f.shown');
  });
  await test('an unknown story, an app that throws and a step that cannot be done are refused', async () => {
    assert.match(await mountStory(await fresh(), url, { story: 'nope' }), /Unknown story: nope\. The stories are the scenarios: usual, empty, broken/);
    assert.match(await mountStory(await fresh(), url, { story: 'broken' }), /the app would not start/);
    const page = await fresh(); assert.match(await mountStory(page, url, { story: 'usual', props: { steps: [answer, answer] } }), /did not get where it was sent/);
    assert.ok(await page.evaluate(() => globalThis.flowMock.ready && globalThis.flowMock.trouble), 'the trouble is kept for the checker to read');
  });
  await test('one story a visit, and unmount takes it down', async () => {
    const page = await fresh(); await mountStory(page, url, { story: 'usual', props: { steps: [answer], still: true } });
    await assert.rejects(page.evaluate(() => window.mount({ story: 'empty' })), /one story a visit/);
    await page.evaluate(() => window.unmount()); assert.equal(await page.locator('#root').count(), 0);
  });
  await test('a host page sends the story in the frame\'s name', async () => {
    fs.writeFileSync(path.join(tmp, 'host.html'), `<!doctype html><iframe sandbox="allow-scripts" name='${JSON.stringify({ story: 'empty', props: { steps: [answer] } })}' src="app.html"></iframe>`);
    const page = await fresh(); await page.goto(pathToFileURL(path.join(tmp, 'host.html')).href);
    const frame = await (await page.waitForSelector('iframe')).contentFrame(); await frame.waitForFunction(() => globalThis.flowMock?.ready);
    assert.equal(await lit(frame), 'f.none');
  });
  await test('a base from before the mount contract is not comparable, with the reason', async () => {
    assert.equal(await unmountable(await fresh(), url), '');
    assert.equal(await unmountable(await fresh(), pathToFileURL(path.join(old, 'app.html')).href), UNMOUNTABLE);
    assert.equal(await mountStory(await fresh(), pathToFileURL(path.join(old, 'app.html')).href, { story: 'usual' }), NO_MOUNT);
    assert.deepEqual(await notComparable(browser, { before: old, after: now }), { side: 'before', why: `Today’s page: ${UNMOUNTABLE}` });
    assert.equal(await notComparable(browser, { before: now, after: now }), null);
  });
  await test('a proposal whose entry throws does not mount: a fault, said as it is', async () => {
    assert.match(await unmountable(await fresh(), pathToFileURL(path.join(bad, 'app.html')).href, { proposal: true }), /^it threw while it loaded \(.*the entry would not load\)/);
    for (const before of [now, old]) {
      const got = await notComparable(browser, { before, after: bad });
      assert.equal(got.side, 'after'); assert.match(got.why, /^the proposal does not mount: it threw while it loaded \(.*the entry would not load\)/);
    }
    assert.deepEqual(await notComparable(browser, { before: now, after: old }), { side: 'after', why: `the proposal does not mount: it has no window.mount: its app never called mock.gallery. ${HINT}` });
  });
  await test('an old-style mockup that runs at load and never calls mock.gallery points to mock.gallery({ render }) and setup.md', async () => {
    const got = await notComparable(browser, { before: now, after: legacy });
    assert.deepEqual(got, { side: 'after', why: `the proposal does not mount: it threw while it loaded (Cannot convert undefined or null to object), so it has no window.mount. ${HINT}` });
  });
  await test('mock.start() throws the gallery upgrade hint', async () => {
    const page = await fresh(); await page.goto(url);
    await assert.rejects(page.evaluate(() => globalThis.flowMock.start()), (e) => e.message.includes(HINT));
  });
} finally { await browser.close(); }

await test('setup.md has the section the hint points to, with a way that works in any build', () => {
  const setup = fs.readFileSync(path.join(here, '../.flowchad/skills/flow-mock/references/setup.md'), 'utf8');
  const section = setup.split(/^#{1,6} +/m).find((s) => s.startsWith('Upgrading an older mockup\n'));
  assert.ok(section, 'no such section');
  assert.match(section, /mock\.gallery\(\{\s*render\b/);
  assert.doesNotMatch(section, /require\(/); // Vite 7 leaves it in the page as it is, and it throws there
});

await test('the atlas takes no screen of such a build, misses none, and says why', () => {
  const screens = path.join(tmp, 'screens.json'); const shots = path.join(tmp, 'shots');
  fs.writeFileSync(screens, JSON.stringify({ screens: { 'f.shown': { '*': { scenario: 'usual', steps: [answer] } } } }));
  const refs = path.join(tmp, 'refs-old.json'); refsOf(refs, old, now);
  const r = spawnSync(process.execPath, [path.join(here, '../.flowchad/skills/flow-atlas/scripts/photograph-mockups.mjs'), '--refs', refs, '--screens', screens, '--out', shots], { encoding: 'utf8', env: { ...process.env, PLAYWRIGHT_DIR: PW } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const got = JSON.parse(fs.readFileSync(path.join(shots, 'shots.json'), 'utf8'));
  assert.deepEqual(got.apart, [{ build: 'base', why: UNMOUNTABLE }]); assert.deepEqual(got.missed, []);
  assert.deepEqual(Object.keys(got.shots), ['head f.shown']); assert.match(r.stdout, /1 not comparable/);
});

await test('a head that does not mount misses every screen, with the true reason, and fails', () => {
  const screens = path.join(tmp, 'screens.json'); const shots = path.join(tmp, 'shots-bad'); const refs = path.join(tmp, 'refs-bad.json'); refsOf(refs, now, bad);
  const r = spawnSync(process.execPath, [path.join(here, '../.flowchad/skills/flow-atlas/scripts/photograph-mockups.mjs'), '--refs', refs, '--screens', screens, '--out', shots], { encoding: 'utf8', env: { ...process.env, PLAYWRIGHT_DIR: PW } });
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  const got = JSON.parse(fs.readFileSync(path.join(shots, 'shots.json'), 'utf8'));
  assert.deepEqual(got.apart, []); assert.deepEqual(Object.keys(got.shots), ['base f.shown']);
  assert.ok(got.missed.length > 0 && got.missed.every((m) => m.build === 'head' && /^the proposal does not mount: it threw while it loaded/.test(m.why)), JSON.stringify(got.missed));
  assert.doesNotMatch(r.stdout, /not comparable|built before/);
});


await test('Playwright\'s own mount fixture opens every state', () => {
  const r = spawnSync(path.join(PW, 'node_modules/.bin/playwright'), ['test', '-c', path.join(here, 'gallery.config.mjs')], { encoding: 'utf8', env: { ...process.env, PLAYWRIGHT_DIR: PW, GALLERY: tmp, FOUND: path.join(tmp, 'found.json') } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /6 passed/);
});

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
