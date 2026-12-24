// doctor_test.mjs — flow-walk/scripts/browser.mjs and doctor.mjs with faked
// machines: paths, environment and folders are made up, nothing is launched.
// Node built-ins only: node tests/doctor_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findBrowser, findPlaywright, walkChecks, launchOptions, openChromium, startBrowser, browserForScript, playwrightCacheDir, WalkSetupError, olderThan, fixFor,
} from '../.flowchad/skills/flow-walk/scripts/browser.mjs';
import { extensionRows, readAnswers, readProvider, saveAnswer, doctor, render, AXE_FILE, EXTENSIONS } from '../.flowchad/skills/flow-walk/scripts/doctor.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPTS = path.join(ROOT, '.flowchad/skills/flow-walk/scripts');
const DOCTOR = path.join(SCRIPTS, 'doctor.mjs');
let failures = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flowchad-doctor-'));
const EMPTY = tmp();
// A machine with nothing on it: no browsers, no driver anywhere it looks.
const bare = (over = {}) => ({
  platform: 'linux', env: { PATH: '/usr/bin:/bin' }, home: EMPTY, cwd: EMPTY, execPath: '/nonexistent/bin/node',
  exists: () => false, listDir: () => [], nodeVersion: '22.3.0', ...over,
});
const only = (...paths) => (p) => paths.includes(p);
function fakeDriver(dir, name, version, body = 'module.exports = { chromium: { fake: true } };', revision = null) {
  const pkg = path.join(dir, 'node_modules', name);
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify(version ? { name, version, main: 'index.js' } : { name, main: 'index.js' }));
  fs.writeFileSync(path.join(pkg, 'index.js'), body);
  if (revision) {
    fs.writeFileSync(path.join(pkg, 'browsers.json'), JSON.stringify({ browsers: [
      { name: 'chromium', revision }, { name: 'chromium-headless-shell', revision }, { name: 'firefox', revision: '1' },
    ] }));
  }
  return dir;
}

// --- browser ---------------------------------------------------------------

test('macOS: the installed Google Chrome is found and launched by path', () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const b = findBrowser(bare({ platform: 'darwin', exists: only(chrome) }));
  assert.equal(b.source, 'system');
  assert.equal(b.name, 'Google Chrome');
  assert.deepEqual(launchOptions(b), { executablePath: chrome });
});

test('macOS: Edge in ~/Applications counts when Chrome is absent', () => {
  const edge = path.join(EMPTY, 'Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  assert.equal(findBrowser(bare({ platform: 'darwin', exists: only(edge) })).name, 'Microsoft Edge');
});

test('Linux: chromium on PATH is found; Chrome is preferred when both exist', () => {
  assert.equal(findBrowser(bare({ exists: only('/usr/bin/chromium') })).path, '/usr/bin/chromium');
  assert.equal(findBrowser(bare({ exists: only('/usr/bin/chromium', '/bin/google-chrome') })).name, 'Google Chrome');
});

test('Windows: Edge under Program Files is found', () => {
  const edge = 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe';
  const b = findBrowser(bare({ platform: 'win32', env: { PROGRAMFILES: 'C:\\Program Files' }, exists: only(edge) }));
  assert.equal(b.path, edge);
});

test('FLOWCHAD_BROWSER wins; a wrong path is reported, not silently skipped', () => {
  const mine = '/opt/brave/brave';
  const ok = findBrowser(bare({ env: { FLOWCHAD_BROWSER: mine }, exists: only(mine, '/usr/bin/chromium') }));
  assert.equal(ok.source, 'env');
  assert.equal(ok.path, mine);
  const c = walkChecks(bare({ env: { FLOWCHAD_BROWSER: '/nope' }, exists: only('/usr/bin/chromium') })).find((x) => x.item === 'browser');
  assert.equal(c.ok, false);
  assert.match(c.detail, /\/nope, which does not exist/);
});

test("a browser Playwright downloaded is used only when it is the driver's own build", () => {
  const cache = path.join(EMPTY, '.cache/ms-playwright');
  const listDir = (d) => (d === cache ? ['chromium_headless_shell-1179', 'ffmpeg-1011'] : []);
  const b = findBrowser(bare({ listDir, revisions: { 'chromium-headless-shell': '1179' } }));
  assert.equal(b.source, 'playwright');
  assert.ok(!b.broken);
  assert.deepEqual(launchOptions(b), {});
  const stale = findBrowser(bare({ listDir, revisions: { chromium: '1200', 'chromium-headless-shell': '1200' } }));
  assert.match(stale.broken, /driver expects chromium-1200 or chromium_headless_shell-1200/);
  assert.match(findBrowser(bare({ listDir })).broken, /no driver says which build/);
  // Through walkChecks: the driver's browsers.json decides.
  const match = fakeDriver(tmp(), 'playwright-core', '1.52.0', undefined, '1179');
  assert.equal(walkChecks(bare({ env: { PLAYWRIGHT_DIR: match }, listDir })).find((x) => x.item === 'browser').ok, true);
  const other = fakeDriver(tmp(), 'playwright-core', '1.52.0', undefined, '1200');
  const c = walkChecks(bare({ env: { PLAYWRIGHT_DIR: other }, listDir })).find((x) => x.item === 'browser');
  assert.equal(c.ok, false);
  assert.match(c.fix, /FLOWCHAD_BROWSER/);
  assert.equal(playwrightCacheDir(bare({ platform: 'darwin' })), path.join(EMPTY, 'Library/Caches/ms-playwright'));
  assert.equal(playwrightCacheDir(bare({ env: { PLAYWRIGHT_BROWSERS_PATH: '/srv/pw' } })), '/srv/pw');
});

test('PLAYWRIGHT_BROWSERS_PATH=0: the browser kept inside playwright-core is found, wherever the driver has its core', () => {
  const alone = tmp(); fakeDriver(alone, 'playwright-core', '1.52.0', undefined, '1200'); // npm i playwright-core
  const nested = tmp(); fakeDriver(nested, 'playwright', '1.52.0'); fakeDriver(path.join(nested, 'node_modules', 'playwright'), 'playwright-core', '1.52.0', undefined, '1200'); // npm i -g playwright
  const store = tmp(); fakeDriver(store, 'playwright', '1.52.0'); fakeDriver(store, 'playwright-core', '1.52.0', undefined, '1200'); // pnpm: beside it, and only playwright in the app
  const linked = tmp(); fs.mkdirSync(path.join(linked, 'node_modules')); fs.symlinkSync(path.join(store, 'node_modules', 'playwright'), path.join(linked, 'node_modules', 'playwright'), 'junction');
  for (const [dir, core] of [[alone, path.join(alone, 'node_modules')], [nested, path.join(nested, 'node_modules', 'playwright', 'node_modules')], [linked, path.join(store, 'node_modules')]]) {
    const kept = path.join(fs.realpathSync(path.join(core, 'playwright-core')), '.local-browsers');
    const c = walkChecks(bare({ env: { PLAYWRIGHT_BROWSERS_PATH: '0', PLAYWRIGHT_DIR: dir }, listDir: (d) => (fs.existsSync(path.dirname(d)) && fs.realpathSync(path.dirname(d)) === path.dirname(kept) && path.basename(d) === '.local-browsers' ? ['chromium-1200'] : []) })).find((x) => x.item === 'browser');
    assert.equal(c.ok, true, `${dir}: ${c.detail}`); assert.equal(c.found.source, 'playwright');
  }
});

test("the agent's browser over CDP is the last resort, attached rather than launched", () => {
  const b = findBrowser(bare({ env: { FLOWCHAD_CDP_URL: 'http://127.0.0.1:9222' } }));
  assert.equal(b.source, 'agent');
  assert.deepEqual(launchOptions(b), {});
  assert.equal(findBrowser(bare({ env: { FLOWCHAD_CDP_URL: 'http://x', PATH: '/usr/bin' }, exists: only('/usr/bin/chromium') })).source, 'system');
});

test('no browser: the fix is one line for this platform, never a download by flowchad', () => {
  for (const [platform, want] of [['darwin', 'brew install --cask google-chrome'], ['linux', 'apt-get install -y chromium'], ['win32', 'winget install Google.Chrome']]) {
    const c = walkChecks(bare({ platform })).find((x) => x.item === 'browser');
    assert.equal(c.ok, false);
    assert.ok(c.fix.includes(want), c.fix);
    assert.ok(c.fix.includes('FLOWCHAD_BROWSER'));
    assert.ok(!c.fix.includes('\n'));
  }
});

// --- driver and node ---------------------------------------------------------

test('Playwright: found in PLAYWRIGHT_DIR, then in ~/.flowchad/playwright', () => {
  const dir = fakeDriver(tmp(), 'playwright-core', '1.50.0');
  const pw = findPlaywright(bare({ env: { PLAYWRIGHT_DIR: dir } }));
  assert.equal(pw.name, 'playwright-core');
  assert.equal(pw.version, '1.50.0');
  const home = tmp();
  fakeDriver(path.join(home, '.flowchad/playwright'), 'playwright', '1.55.1');
  const viaHome = findPlaywright(bare({ home }));
  assert.equal(viaHome.name, 'playwright');
  assert.equal(viaHome.dir, path.join(home, '.flowchad/playwright'));
});

test('Playwright: missing gives the private-folder install line; too old says so', () => {
  const c = walkChecks(bare()).find((x) => x.item === 'playwright');
  assert.equal(c.ok, false);
  assert.equal(c.fix, 'npm install --prefix ~/.flowchad/playwright playwright-core@1');
  const old = fakeDriver(tmp(), 'playwright-core', '1.40.0');
  const o = walkChecks(bare({ env: { PLAYWRIGHT_DIR: old } })).find((x) => x.item === 'playwright');
  assert.equal(o.ok, false);
  assert.match(o.detail, /older than 1\.48\.0/);
  const unread = fakeDriver(tmp(), 'playwright-core', null);
  const u = walkChecks(bare({ env: { PLAYWRIGHT_DIR: unread } })).find((x) => x.item === 'playwright');
  assert.equal(u.ok, false);
  assert.match(u.detail, /no readable version/);
  assert.ok(olderThan('1.9.0', '1.48.0') && !olderThan('1.48.0', '1.48.0') && !olderThan('2.0.0', '1.48.0'));
});

test('Node older than 18 is missing with its fix', () => {
  const n = walkChecks(bare({ nodeVersion: '16.20.0' })).find((x) => x.item === 'node');
  assert.equal(n.ok, false);
  assert.match(n.fix, /Node 18 or later/);
});

test('openChromium: throws the fixes, not a stack, when anything is missing; loads the driver when not', () => {
  assert.throws(() => openChromium(bare()), (e) => e instanceof WalkSetupError && e.fixes.map((f) => f.item).join() === 'browser,playwright');
  const dir = fakeDriver(tmp(), 'playwright-core', '1.52.0');
  const got = openChromium(bare({ env: { PLAYWRIGHT_DIR: dir, PATH: '/usr/bin' }, exists: only('/usr/bin/google-chrome') }));
  assert.deepEqual(got.chromium, { fake: true });
  assert.deepEqual(got.launchOptions, { executablePath: '/usr/bin/google-chrome' });
  assert.equal(got.cdpUrl, null);
});

test("startBrowser: launches the found browser, attaches only to the agent's or the brief's", async () => {
  const body = `module.exports = { chromium: {
    launch: async (o) => ({ how: 'launch', o }),
    connectOverCDP: async (url) => ({ how: 'cdp', url }) } };`;
  const dir = fakeDriver(tmp(), 'playwright-core', '1.52.0', body);
  const sys = await startBrowser(bare({ env: { PLAYWRIGHT_DIR: dir, PATH: '/usr/bin' }, exists: only('/usr/bin/chromium') }));
  assert.deepEqual(sys, { browser: { how: 'launch', o: { headless: true, executablePath: '/usr/bin/chromium' } }, attachedOverCDP: false });
  const agent = await startBrowser(bare({ env: { PLAYWRIGHT_DIR: dir, FLOWCHAD_CDP_URL: 'http://127.0.0.1:9222' } }));
  assert.deepEqual(agent, { browser: { how: 'cdp', url: 'http://127.0.0.1:9222' }, attachedOverCDP: true });
  const asked = await startBrowser({ ...bare({ env: { PLAYWRIGHT_DIR: dir, PATH: '/usr/bin' }, exists: only('/usr/bin/chromium') }), attachTo: 'http://h:1' });
  assert.equal(asked.attachedOverCDP, true);
  await assert.rejects(startBrowser(bare({ env: { FLOWCHAD_CDP_URL: 'http://x' } })), WalkSetupError);
});

// --- every other script gets its browser there ----------------------------------

test("browserForScript: launches with frames in one process, and never attaches to the agent's browser", async () => {
  const dir = fakeDriver(tmp(), 'playwright-core', '1.52.0', 'module.exports = { chromium: { launch: async (o) => o, connectOverCDP: async () => "attached" } };');
  const got = await browserForScript({ ...bare({ env: { PLAYWRIGHT_DIR: dir, PATH: '/usr/bin' }, exists: only('/usr/bin/chromium') }), args: ['--x'] });
  assert.deepEqual(got, { headless: true, args: ['--disable-site-isolation-trials', '--x'], executablePath: '/usr/bin/chromium' });
  const own = fakeDriver(tmp(), 'playwright-core', '1.52.0', 'module.exports = { chromium: { launch: async (o) => o } };', '1179');
  const both = bare({ env: { PLAYWRIGHT_DIR: own, PATH: '/usr/bin' }, exists: only('/usr/bin/chromium'), listDir: () => ['chromium_headless_shell-1179'] });
  assert.equal((await browserForScript(both)).executablePath, undefined, "the driver's own build goes first");
  assert.equal((await startBrowser(both)).browser.executablePath, '/usr/bin/chromium', 'a walk still takes the installed one');
  const { exit } = process; process.exit = (code) => { throw new Error(`exit ${code}`); };
  try { await assert.rejects(browserForScript(bare({ env: { PLAYWRIGHT_DIR: dir, FLOWCHAD_CDP_URL: 'http://x' } })), /^Error: exit 2$/); } finally { process.exit = exit; }
});

const SKILLS = path.join(ROOT, '.flowchad/skills');

test('no shipped script but browser.mjs loads Playwright or starts a browser', () => {
  const own = fs.readdirSync(SKILLS, { recursive: true }).map(String).filter((f) => f.endsWith('.mjs') && path.basename(f) !== 'browser.mjs')
    .filter((f) => /\.launch\w*\(|\.connect(OverCDP)?\(|['"]playwright(-core)?['"]\)/.test(fs.readFileSync(path.join(SKILLS, f), 'utf8').replace(/^\s*\/\/.*$/gm, '')));
  assert.deepEqual(own, []);
});

test('without a browser the mockup and atlas scripts print the fix lines, no stack, and exit 2', () => {
  const dir = tmp(); const file = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return path.join(dir, name); };
  const example = (name) => path.join(ROOT, 'examples/openseo', name);
  const page = file('index.html', 'const DATA = {"groups":[{"states":[{"id":"f.one"}]}]};\n'); file('app.html', '');
  const screens = file('screens.json', '{ "screens": {} }'); const out = path.join(dir, 'out');
  const flows = ['--plan', example('plan.mjs'), '--flows', example('flows'), '--out', out];
  const scripts = {
    'flow-mock/scripts/explore.mjs': ['--page', dir, ...flows],
    'flow-mock/scripts/photograph.mjs': ['--page', dir, '--out', out],
    'flow-mock/scripts/photograph-sides.mjs': ['--page', dir, '--out', out],
    'flow-mock/scripts/photograph-one-file.mjs': ['--file', page, '--page', dir, '--out', out],
    'flow-mock/scripts/sides.mjs': ['--before', dir, '--after', dir, '--report', example('found.json'), ...flows],
    'flow-atlas/scripts/check-atlas.mjs': ['--file', page],
    'flow-atlas/scripts/photograph-mockups.mjs': ['--build', `today=${dir}`, '--screens', screens, '--out', out],
  };
  const env = { ...process.env, PLAYWRIGHT_DIR: fakeDriver(tmp(), 'playwright-core', '1.40.0'), FLOWCHAD_BROWSER: path.join(dir, 'no-such-browser') };
  for (const [script, args] of Object.entries(scripts)) {
    const run = spawnSync(process.execPath, [path.join(SKILLS, script), ...args], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(run.status, 2, `${script}: ${run.stdout}${run.stderr}`);
    for (const item of ['browser', 'playwright-old']) assert.ok(run.stderr.includes(fixFor(item)), `${script}: ${run.stderr}`);
    assert.doesNotMatch(run.stdout + run.stderr, /\n\s+at /, script);
  }
});

// --- extensions and config -----------------------------------------------------

function repo() {
  const r = tmp();
  fs.writeFileSync(path.join(r, 'package.json'), JSON.stringify({ dependencies: { 'posthog-js': '^1', react: '^19' }, devDependencies: { '@storybook/react': '^9' } }));
  fs.mkdirSync(path.join(r, '.storybook'));
  fs.mkdirSync(path.join(r, '.impeccable'));
  fs.mkdirSync(path.join(r, 'apps/web'), { recursive: true });
  fs.writeFileSync(path.join(r, 'apps/web/package.json'), JSON.stringify({ devDependencies: { '@argos-ci/playwright': '^5' } }));
  fs.mkdirSync(path.join(r, '.flowchad'));
  fs.writeFileSync(path.join(r, '.flowchad/config.yml'), 'name: demo\n# extensions:\n#   argos: no\nurl: http://localhost:3000\n');
  return r;
}

test('extensions: signals in the repo decide what is in use, offered or quiet', () => {
  const rows = Object.fromEntries(extensionRows(repo()).map((e) => [e.name, e]));
  assert.equal(rows.storybook.status, 'in-use');
  assert.equal(rows.argos.status, 'in-use'); // found in a workspace package
  assert.equal(rows.posthog.status, 'offer'); // SDK present, no MCP server yet
  assert.match(rows.posthog.signal, /package\.json names posthog-js/);
  assert.equal(rows.impeccable.status, 'offer');
  assert.equal(rows.mixpanel.status, 'quiet');
  assert.equal(rows.openwiki.status, 'quiet');
  assert.equal(rows['axe-core'].status, fs.existsSync(AXE_FILE) ? 'built-in' : 'quiet');
  assert.equal(EXTENSIONS.find((e) => e.name === 'impeccable').fix, 'npx skills add pbakaus/impeccable');
  assert.ok(AXE_FILE.endsWith(path.join('flow-walk', 'vendor', 'axe-core', 'axe.min.js')));
});

test('extensions: a saved answer stops the offer; an MCP server makes analytics in use', () => {
  const r = repo();
  fs.writeFileSync(path.join(r, '.mcp.json'), '{ "mcpServers": { "posthog": { "command": "x" } } }');
  const rows = Object.fromEntries(extensionRows(r, { impeccable: 'no' }).map((e) => [e.name, e]));
  assert.equal(rows.posthog.status, 'in-use');
  assert.equal(rows.impeccable.status, 'declined');
  assert.equal(Object.fromEntries(extensionRows(r, { openwiki: 'yes' }).map((e) => [e.name, e.status])).openwiki, 'wanted');
});

test('config: the answer is saved once under extensions:, commented examples ignored', () => {
  const start = 'name: demo\n# extensions:\n#   argos: no\nurl: http://localhost:3000\n';
  assert.deepEqual(readAnswers(start), {});
  const one = saveAnswer(start, 'posthog', 'no');
  assert.deepEqual(readAnswers(one), { posthog: 'no' });
  assert.ok(one.startsWith(start.trimEnd()));
  const two = saveAnswer(saveAnswer(one, 'storybook', 'yes'), 'posthog', 'yes');
  // yes to an analytics provider lives in analytics.provider only, and answers both providers
  assert.deepEqual(readAnswers(two), { posthog: 'yes', mixpanel: 'no', storybook: 'yes' });
  assert.equal(readProvider(two), 'posthog');
  assert.doesNotMatch(two, /^\s+posthog:/m, 'the earlier no is not left under extensions:');
  assert.equal(two.match(/^extensions:/gm).length, 1);
  const later = saveAnswer(`${two}timing:\n  slow: 3\n`, 'argos', 'no');
  assert.deepEqual(readAnswers(later), { posthog: 'yes', mixpanel: 'no', storybook: 'yes', argos: 'no' });
  assert.match(later, /timing:\n {2}slow: 3/);
  const switched = saveAnswer(later, 'mixpanel', 'yes');
  assert.equal(readProvider(switched), 'mixpanel');
  assert.equal(switched.match(/^analytics:/gm).length, 1);
  assert.equal(readAnswers(switched).posthog, 'no');
  const set = 'analytics:\n  provider: posthog\n  mcp: true\n';
  assert.deepEqual(readAnswers(set), { posthog: 'yes', mixpanel: 'no' }, 'a provider already set is already answered');
  assert.equal(readAnswers('analytics:\n  provider: none\n').posthog, 'no');
  assert.equal(readProvider(saveAnswer(switched, 'mixpanel', 'no')), 'none', 'no to the provider in use clears it');
  assert.throws(() => saveAnswer(start, 'jest', 'yes'), /unknown extension/);
  assert.throws(() => saveAnswer(start, 'argos', 'maybe'), /yes or no/);
});

test('doctor: report lists every check with a fix line for what is missing', () => {
  const r = repo();
  const res = doctor({ repo: r, machine: bare() });
  assert.equal(res.ok, false);
  const text = render(res);
  assert.match(text, /missing {2}browser/);
  assert.match(text, /fix: npm install --prefix ~\/\.flowchad\/playwright playwright-core@1/);
  assert.match(text, /offer {4}posthog/);
  assert.match(text, /Nothing was installed/);
  const walk = render(doctor({ repo: r, walkOnly: true, machine: bare() }), { walkOnly: true });
  assert.doesNotMatch(walk, /extensions/i);
});

test('CLI: --walk exits 1 with fix lines and no stack; --save writes the config', () => {
  const r = repo();
  const old = fakeDriver(tmp(), 'playwright-core', '1.40.0');
  const env = { ...process.env, PLAYWRIGHT_DIR: old, FLOWCHAD_BROWSER: path.join(r, 'no-such-browser') };
  const run = spawnSync(process.execPath, [DOCTOR, '--walk', '--repo', r], { env, encoding: 'utf8' });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /fix: .*FLOWCHAD_BROWSER/);
  assert.match(run.stdout, /older than 1\.48\.0/);
  assert.doesNotMatch(run.stdout + run.stderr, /\n\s+at /);
  const saved = spawnSync(process.execPath, [DOCTOR, '--save', 'posthog=no', '--repo', r], { encoding: 'utf8' });
  assert.equal(saved.status, 0, saved.stderr);
  assert.deepEqual(readAnswers(fs.readFileSync(path.join(r, '.flowchad/config.yml'), 'utf8')), { posthog: 'no' });
  const bad = spawnSync(process.execPath, [DOCTOR, '--save', 'posthog=maybe', '--repo', r], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});

test('doctor and browser never download, install or spawn anything', () => {
  for (const f of ['doctor.mjs', 'browser.mjs']) {
    const src = fs.readFileSync(path.join(SCRIPTS, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    for (const banned of ['child_process', 'node:http', 'node:https', 'fetch(', 'execSync', 'spawn(']) {
      assert.ok(!src.includes(banned), `${f} uses ${banned}`);
    }
  }
});

for (const [name, fn] of tests) {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').join('\n     ')}`); }
}
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall doctor tests passed');
