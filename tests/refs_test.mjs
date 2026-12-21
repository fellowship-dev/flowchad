// refs_test.mjs — every side of a comparison a git ref: refs.mjs builds each one from a
// worktree of its own and leaves the checkout as it was; the atlas takes any number of
// them with a picker; adopt.mjs starts an app's own mockup from an example. No browser:
//   node tests/refs_test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RefError, buildRefs, parseRef, parseRefs } from '../.flowchad/skills/flow-mock/scripts/refs.mjs';
import { adopt, atlasPlan, repoint, workflow } from '../.flowchad/skills/flow-mock/scripts/adopt.mjs';
import { wanted } from '../.flowchad/skills/flow-atlas/scripts/photograph-mockups.mjs';
import { atlasData, renderAtlas } from '../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs';
import { readFlowFiles } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
import { FLOWS, shotsFor } from './mockup_atlas_fixture.mjs';

let failures = 0; let pending = Promise.resolve();
const test = (name, fn) => { const run = async () => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } }; pending = pending.then(run); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'refs-'));
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' }).trim();

// An app with two commits on two branches, and a mockup build that writes what the ref holds.
const app = path.join(tmp, 'app'); fs.mkdirSync(app);
git(app, 'init', '-q', '-b', 'main'); fs.writeFileSync(path.join(app, 'words.txt'), 'today\n'); git(app, 'add', '.'); git(app, 'commit', '-q', '-m', 'today');
const mainSha = git(app, 'rev-parse', 'HEAD');
git(app, 'checkout', '-q', '-b', 'feature/phone'); fs.writeFileSync(path.join(app, 'words.txt'), 'proposed\n'); git(app, 'commit', '-q', '-am', 'proposed');
const featureSha = git(app, 'rev-parse', 'HEAD'); git(app, 'checkout', '-q', 'main');
fs.writeFileSync(path.join(app, 'words.txt'), 'not committed\n');
const build = path.join(tmp, 'build.mjs');
fs.writeFileSync(build, `import fs from 'node:fs'; import path from 'node:path';
const at = (n) => process.argv[process.argv.indexOf('--' + n) + 1];
const words = fs.readFileSync(path.join(at('app'), 'words.txt'), 'utf8').trim();
if (words === 'broken') { console.error('the build broke'); process.exit(1); }
fs.mkdirSync(at('out'), { recursive: true }); fs.writeFileSync(path.join(at('out'), 'app.html'), words);\n`);

test('a ref is a branch, tag or commit, named for a folder; nothing that git would read as an option', () => {
  assert.deepEqual(parseRef('main'), { name: 'main', ref: 'main' });
  assert.deepEqual(parseRef('nob/phone-version'), { name: 'nob-phone-version', ref: 'nob/phone-version' });
  assert.deepEqual(parseRef('head=0123abc'), { name: 'head', ref: '0123abc' });
  for (const bad of ['-x', '--upload-pack=x', 'a..b', 'a b', '', 'x.lock', '$(x)']) assert.throws(() => parseRef(bad), RefError, bad);
  assert.throws(() => parseRef('a/b=main'), /not a name for a build/);
  assert.throws(() => parseRefs(['a/b', 'a-b']), /two refs are named a-b/);
  assert.throws(() => parseRefs([]), /at least one/);
});

const out = path.join(tmp, 'built');
test('each ref is built from its own worktree, in order, and the checkout is left as it was', () => {
  const made = buildRefs({ app, build, out, refs: parseRefs(['main', 'feature/phone', `tip=${featureSha.slice(0, 10)}`]) });
  assert.deepEqual(made.map((r) => [r.name, r.sha, r.built]), [['main', mainSha, true], ['feature-phone', featureSha, true], ['tip', featureSha, true]]);
  assert.equal(fs.readFileSync(path.join(out, 'main/app.html'), 'utf8'), 'today', 'the commit, not the uncommitted file');
  assert.equal(fs.readFileSync(path.join(out, 'feature-phone/app.html'), 'utf8'), 'proposed');
  assert.equal(fs.readFileSync(path.join(app, 'words.txt'), 'utf8'), 'not committed\n'); assert.equal(git(app, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(git(app, 'worktree', 'list').split('\n').length, 1, 'no worktree is left');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'refs.json'), 'utf8')).refs.map((r) => r.name), ['main', 'feature-phone', 'tip']);
});
test('a ref that is nowhere, or whose build fails, is said with why and the rest are built', () => {
  git(app, 'checkout', '-q', '-b', 'broken'); fs.writeFileSync(path.join(app, 'words.txt'), 'broken\n'); git(app, 'commit', '-q', '-am', 'broken'); git(app, 'checkout', '-q', 'main');
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-mock/scripts/refs.mjs', import.meta.url)), '--app', app, '--build', build, '--out', path.join(tmp, 'some'), '--ref', 'main', '--ref', 'broken', '--ref', 'gone'], { encoding: 'utf8' });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const refs = JSON.parse(fs.readFileSync(path.join(tmp, 'some/refs.json'), 'utf8')).refs;
  assert.deepEqual(refs.map((r) => r.built), [true, false, false]);
  assert.match(refs[1].why, /the build broke/); assert.match(refs[2].why, /gone is not in/);
  const bad = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-mock/scripts/refs.mjs', import.meta.url)), '--app', app, '--build', build, '--out', path.join(tmp, 'x'), '--ref', '--upload-pack=x'], { encoding: 'utf8' });
  assert.equal(bad.status, 2); assert.match(bad.stderr, /is not a (ref this takes|name for a build)/);
});

test('screens.json: "*" is the way in every build the state does not name, and may find it absent', () => {
  const screens = { screens: { 'a.b': { '*': { scenario: 's', steps: [] }, main: { scenario: 'm', steps: [], nearest: true } } } };
  assert.deepEqual(wanted(screens, { main: 1, head: 1 }), [{ state: 'a.b', build: 'main', scenario: 'm', steps: [], nearest: true }, { state: 'a.b', build: 'head', scenario: 's', steps: [], nearest: false, any: true }]);
});

const REFS = [{ name: 'main', ref: 'main', sha: mainSha, built: true }, { name: 'develop', ref: 'develop', sha: featureSha, built: true }, { name: 'head', ref: featureSha, sha: featureSha, built: true }, { name: 'old', ref: 'v1', sha: null, built: false, why: 'v1 is not in app' }];
const refShots = () => { const s = shotsFor([['main', 'demo.start'], ['develop', 'demo.start'], ['develop', 'demo.done'], ['head', 'demo.start'], ['head', 'demo.done']]); s.builds = { main: 'a', develop: 'b', head: 'c' }; s.refs = REFS; s.absent = [{ build: 'main', state: 'demo.done', why: 'landed in no known state' }]; return s; };
const flows = () => { const dir = fs.mkdtempSync(path.join(tmp, 'f')); fs.writeFileSync(path.join(dir, 'demo.md'), FLOWS['demo.md']); return readFlowFiles([dir]); };
const refPlan = { title: 'Refs', cards: { 'DM-1': { A: { build: 'head', state: 'demo.start' }, B: { build: 'main', state: 'demo.start' } } } };
const fake = (key) => ({ '390x844': `data:image/jpeg;base64,${Buffer.from(key).toString('base64')}`, '360x640': `data:image/jpeg;base64,${Buffer.from(key).toString('base64')}` });

test('pictures of refs: every ref a build, labelled by its ref and commit, held to the last, with a picker', () => {
  const d = atlasData({ flows: flows(), plan: refPlan, shots: refShots() });
  assert.deepEqual(d.builds.map((b) => [b.name, b.kind, b.label, b.sha]), [['main', 'ref', 'main', mainSha.slice(0, 7)], ['develop', 'ref', 'develop', featureSha.slice(0, 7)], ['head', 'ref', 'head', featureSha.slice(0, 7)]]);
  assert.equal(d.proposed, 'head'); assert.equal(d.complete, true); assert.match(d.count, /^2 of 2 states of the flow files have a screen of head/);
  assert.deepEqual(d.pick, { left: 'main', right: 'head', builds: d.builds.map((b) => ({ name: b.name, label: b.label, sha: b.sha })) });
  assert.deepEqual(d.groups[0].states[1].frames.map((f) => [f.build, !!f.shot, f.absent]), [['main', false, true], ['develop', true, false], ['head', true, false]]);
  assert.ok(d.gaps.includes('v1: not built: v1 is not in app'));
  const html = renderAtlas(d, fake);
  assert.match(html, /<select data-side="left"><option value="main" selected>main \(/); assert.match(html, /<select data-side="right">.*<option value="head" selected>head \(/);
  assert.match(html, /data-build="main"><figcaption><b>main<\/b>/); assert.match(html, /Not in main\./);
  assert.equal((html.match(/data-answer="DM-1: [AB]"/g) || []).length, 2, 'the cards are as they were');
});
test('a plan of today and a proposal has no picker; with more than two to show it has one', () => {
  const PLAN2 = { title: 'x', builds: { today: { kind: 'today', label: 'Today' }, proposed: { kind: 'proposed', label: 'P' } } };
  const two = atlasData({ flows: flows().map((f) => ({ ...f, decisions: [] })), plan: PLAN2, shots: { ...shotsFor([['today', 'demo.start'], ['proposed', 'demo.start'], ['proposed', 'demo.done']]), builds: { today: 'a', proposed: 'b' } } });
  assert.equal(two.pick, null); assert.doesNotMatch(renderAtlas(two, fake), /<select data-side/);
  const s = refShots(); const withToday = atlasData({ flows: flows(), plan: { ...refPlan, builds: { today: { kind: 'today', label: 'Today' } } }, shots: { ...s, shots: { ...s.shots, ...shotsFor([['today', 'demo.start']]).shots } } });
  assert.equal(withToday.pick.left, 'today'); assert.equal(withToday.pick.builds.length, 4);
});
test('one ref is its gallery: every state of that build, labelled by its ref and commit, and no picker', () => {
  const one = { ...shotsFor([['main', 'demo.start'], ['main', 'demo.done']]), builds: { main: 'a' }, refs: [{ name: 'main', ref: 'main', sha: mainSha, built: true }] };
  const d = atlasData({ flows: flows(), plan: { title: 'Gallery' }, shots: one });
  assert.equal(d.proposed, 'main'); assert.equal(d.complete, true); assert.equal(d.pick, null);
  assert.deepEqual(d.groups[0].states.map((s) => s.frames.map((f) => [f.build, !!f.shot])), [[['main', true]], [['main', true]]]);
  const html = renderAtlas(d, fake);
  assert.doesNotMatch(html, /<select data-side/); assert.match(html, new RegExp(`<b>main</b> <code>${mainSha.slice(0, 7)}</code>`));
});

test('adopt: the example copied in, its imports of flowchad pointed at the pinned copy, nothing of the app overwritten', () => {
  assert.equal(repoint("import { x } from '../../.flowchad/skills/flow-mock/runtime/mock.js';"), "import { x } from '../flowchad/.flowchad/skills/flow-mock/runtime/mock.js';");
  assert.equal(repoint("read('../../LICENSE')", 1), "read('../../flowchad/LICENSE')");
  assert.throws(() => workflow('main'), /not a whole commit id/);
  const target = path.join(tmp, 'adopting'); fs.mkdirSync(path.join(target, '.flowchad/mock'), { recursive: true }); git(target, 'init', '-q');
  fs.writeFileSync(path.join(target, '.flowchad/mock/server.js'), 'mine\n'); fs.writeFileSync(path.join(target, '.gitignore'), 'node_modules/');
  const from = fileURLToPath(new URL('../examples/ready-set-mail', import.meta.url)); let said = '';
  const { wrote, kept } = adopt({ from, app: target, sha: mainSha.padEnd(40, '0').slice(0, 40), log: (t) => { said += t; } });
  assert.deepEqual(kept, ['.flowchad/mock/server.js']); assert.equal(fs.readFileSync(path.join(target, '.flowchad/mock/server.js'), 'utf8'), 'mine\n');
  for (const f of ['.flowchad/mock/build.mjs', '.flowchad/mock/flows/delete-account.md', '.flowchad/mock/atlas/plan.mjs', '.flowchad/mock/atlas/screens.json', '.github/workflows/flowchad.yml', '.gitignore']) assert.ok(wrote.includes(f), f);
  assert.ok(!wrote.some((f) => f.endsWith('.patch') || f.endsWith('proposal.mjs')), 'the example\'s proposal is its own, not the app\'s');
  assert.equal(fs.readFileSync(path.join(target, '.flowchad/mock/atlas/plan.mjs'), 'utf8'), atlasPlan());
  const flow = fs.readFileSync(path.join(target, '.github/workflows/flowchad.yml'), 'utf8');
  assert.doesNotMatch(flow, /default: main/, 'a manual run names its refs');
  assert.match(flow, /\n {2}push:\n {4}branches: \[main\]/, 'every push to main publishes its gallery');
  assert.doesNotMatch(flow.slice(flow.indexOf('  push:'), flow.indexOf('  pull_request:')), /paths:/, 'no paths on push: the gallery is of the latest commit of main');
  const mock = fs.readFileSync(path.join(target, '.flowchad/mock/mock.js'), 'utf8');
  assert.match(mock, /from '\.\.\/flowchad\/\.flowchad\/skills\/flow-mock\/runtime\/mock\.js'/); assert.doesNotMatch(mock, /\.\.\/\.\.\/\.flowchad/);
  assert.match(fs.readFileSync(path.join(target, '.github/workflows/flowchad.yml'), 'utf8'), new RegExp(`FLOWCHAD: ${mainSha.slice(0, 7)}`));
  assert.equal(fs.readFileSync(path.join(target, '.gitignore'), 'utf8'), 'node_modules/\n.flowchad/flowchad/\n');
  assert.match(said, /ADAPT|adapt/); assert.match(said, /compare-refs\.sh --app \. --mock \.flowchad\/mock --out out main HEAD/);
});

test('of refs, an open decision the plan maps no screens for waits as a card of words, with no screens yet', () => {
  const d = atlasData({ flows: flows(), plan: { title: 'Refs' }, shots: refShots() });
  assert.deepEqual(d.cards, []); assert.deepEqual(d.waiting.map((c) => c.id), ['DM-1']); assert.ok(d.waiting[0].title);
  const html = renderAtlas(d, fake);
  assert.match(html, /data-waiting="DM-1"[\s\S]*?No screens yet/); assert.doesNotMatch(html, /data-card=/); assert.match(html, /1 decision waiting/);
  assert.throws(() => atlasData({ flows: flows(), plan: { title: 'Refs', cards: { 'DM-1': { A: { build: 'head', state: 'demo.start' } } } }, shots: refShots() }), /DM-1 B has no screen/, 'a mapped card is held to its screens');
});

test('the plan adopt writes takes pictures of refs as they come, held to the last ref', async () => {
  const file = path.join(tmp, 'adopted-plan.mjs'); fs.writeFileSync(file, atlasPlan());
  const plan = await import(pathToFileURL(file).href);
  const d = atlasData({ flows: flows().map((f) => ({ ...f, decisions: [] })), plan, shots: refShots() });
  assert.equal(d.proposed, 'head'); assert.equal(d.complete, true); assert.deepEqual(d.gaps, ['v1: not built: v1 is not in app']);
});
await pending;

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log('all passed');
