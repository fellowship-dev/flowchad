// mockup_atlas_test.mjs — the atlas of mockups and its decision cards, without a browser:
// what the page holds, what it refuses, and that it asks for nothing. Node built-ins only:
//   node tests/mockup_atlas_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFlowFiles } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
import { AtlasError, atlasData, renderAtlas } from '../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs';
import { ShotError, wanted } from '../.flowchad/skills/flow-atlas/scripts/photograph-mockups.mjs';
import { FLOWS, PLAN, shotsFor, writeFixture } from './mockup_atlas_fixture.mjs';

let failures = 0; const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mockup-atlas-'));
const flowsAt = (text = FLOWS) => { const dir = fs.mkdtempSync(path.join(tmp, 'f')); for (const [name, body] of Object.entries(text)) fs.writeFileSync(path.join(dir, name), body); return readFlowFiles([dir]); };
const ALL = shotsFor([['today', 'demo.start', true], ['proposed', 'demo.start'], ['proposed', 'demo.done'], ['option', 'demo.start']]);
const data = (over = {}) => atlasData({ flows: flowsAt(over.flows), plan: { ...PLAN, ...over.plan }, shots: over.shots || ALL });
const fake = (key) => ({ '390x844': `data:image/jpeg;base64,${Buffer.from(`${key} big`).toString('base64')}`, '360x640': `data:image/jpeg;base64,${Buffer.from(`${key} small`).toString('base64')}` });

test('a flow file becomes a section: its screens in order, today and the proposal apart, arrows to anchors', () => {
  const d = data(); const [g] = d.groups;
  assert.equal(g.name, 'Doing the demo'); assert.deepEqual(g.states.map((s) => s.id), ['demo.start', 'demo.done']);
  assert.deepEqual(g.states[0].frames.map((f) => [f.kind, f.shot, f.nearest]), [['today', 'today demo.start', true], ['proposed', 'proposed demo.start', false]]);
  assert.deepEqual(g.states[1].frames.map((f) => f.shot), [null, 'proposed demo.done']);
  assert.deepEqual(g.states[0].next.map((a) => [a.label, a.to]), [['Go', 'demo.done']]);
  assert.deepEqual(g.states[1].next.map((a) => [a.ends, a.to]), [[true, null]]);
  assert.match(d.count, /^2 of 2 states/);
});
test('an open decision is a card: each option a screen, the recommendation and its basis, the words of the file', () => {
  const [c] = data().cards;
  assert.equal(c.id, 'DM-1'); assert.equal(c.title, 'Where the button goes'); assert.equal(c.recommended, 'A');
  assert.match(c.context, /^The button can sit/); assert.match(c.because, /^Our own walk/);
  assert.deepEqual(c.options.map((o) => [o.key, o.shot, o.recommended]), [['A', 'proposed demo.start', true], ['B', 'option demo.start', false]]);
});
test('a card is refused without a screen for each option, with one option or five, or for no open decision', () => {
  assert.throws(() => data({ plan: { cards: {} } }), (e) => e instanceof AtlasError && /DM-1 is open and has no screens/.test(e.message));
  assert.throws(() => data({ plan: { cards: { 'DM-1': { A: { build: 'proposed', state: 'demo.start' } } } } }), /DM-1 B has no screen/);
  assert.throws(() => data({ plan: { cards: { 'DM-1': { A: { build: 'proposed', state: 'demo.start' }, B: { build: 'option', state: 'demo.done' } } } } }), /no screen of demo.done was taken in option/);
  assert.throws(() => data({ plan: { cards: { ...PLAN.cards, 'DM-9': {} } } }), /DM-9, which is no open decision/);
  const one = FLOWS['demo.md'].replace('- B. At the foot of the screen.\n', '');
  assert.throws(() => data({ flows: { 'demo.md': one } }), /DM-1 has 1 options: a card shows two to four/);
  const five = FLOWS['demo.md'].replace('- B. At the foot of the screen.\n', '- B. b\n- C. c\n- D. d\n- E. e\n');
  assert.throws(() => data({ flows: { 'demo.md': five } }), /5 options/);
  const closed = FLOWS['demo.md'].replace('Recommend **A**', 'Decided: A, the owner.\n\nRecommend **A**');
  assert.throws(() => data({ flows: { 'demo.md': closed } }), /DM-1, which is no open decision/);
  assert.equal(data({ flows: { 'demo.md': closed }, plan: { cards: {} } }).cards.length, 0);
});
test('the builds of the plan: one proposal, known kinds, labels, and pictures only of builds it names', () => {
  assert.throws(() => data({ plan: { builds: { today: PLAN.builds.today } } }), /one of kind "proposed"/);
  assert.throws(() => data({ plan: { builds: { ...PLAN.builds, x: { kind: 'later', label: 'x' } } } }), /kind is one of/);
  assert.throws(() => data({ plan: { builds: { ...PLAN.builds, x: { kind: 'option' } } } }), /build x needs a label/);
  assert.throws(() => data({ shots: { ...ALL, builds: { ...ALL.builds, other: 'abc' } } }), /build other, which the plan does not name/);
  assert.throws(() => data({ plan: { catchup: ['x'.repeat(221)] } }), /five lines at most/);
});
test('what was not taken is listed at the end, with why', () => {
  const some = shotsFor([['proposed', 'demo.start'], ['option', 'demo.start']]); some.missed = [{ build: 'proposed', state: 'demo.done', size: '360x640', why: 'landed in demo.start' }];
  const d = data({ shots: some });
  assert.deepEqual(d.gaps.slice(0, 2), ['demo.done: no screen of the proposal.', 'demo.done in proposed at 360x640: landed in demo.start']);
  assert.ok(d.gaps.includes('Recording a voice note: no microphone in the build.')); assert.match(d.count, /^1 of 2/); assert.equal(d.complete, false);
  const missedToday = shotsFor([['proposed', 'demo.start'], ['proposed', 'demo.done'], ['option', 'demo.start']]); missedToday.missed = [{ build: 'today', state: 'demo.start', size: '390x844', why: 'a step went wrong' }];
  const html = renderAtlas(data({ shots: missedToday }), fake);
  const start = html.match(/id="s-demo-start"[\s\S]*?<\/article>/)[0]; const done = html.match(/id="s-demo-done"[\s\S]*?<\/article>/)[0];
  assert.match(start, /Not taken: see <a href="#gaps">/); assert.doesNotMatch(start, /Not on today’s page/, 'a screen that was asked for and missed is not one that today lacks');
  assert.match(done, /Not on today’s page/, 'today was never asked for this one');
  const unchecked = shotsFor([['proposed', 'demo.start'], ['proposed', 'demo.done'], ['option', 'demo.start']]); unchecked.shots['proposed demo.done'].checked = false;
  assert.equal((renderAtlas(data({ shots: unchecked }), fake).match(/Proposed, not checked/g) || []).length, 1);
});
test('a build from before the mount contract is not comparable: said in each frame and at the end, the proposal still complete', () => {
  const base = shotsFor([['proposed', 'demo.start'], ['proposed', 'demo.done'], ['option', 'demo.start']]); base.apart = [{ build: 'today', why: 'it was built before flowchad’s mount contract' }];
  const d = data({ shots: base }); assert.equal(d.complete, true);
  assert.ok(d.gaps.includes('As it is: not comparable: it was built before flowchad’s mount contract'));
  const html = renderAtlas(d, fake);
  for (const id of ['start', 'done']) assert.match(html.match(new RegExp(`id="s-demo-${id}"[\\s\\S]*?</article>`))[0], /data-build="today"><figcaption>[^]*?Not comparable: see <a href="#gaps">/);
});
test('the page: one file, every anchor it links to is on it, proposed screens labelled, each picture once', () => {
  const d = data(); const html = renderAtlas(d, fake);
  assert.doesNotMatch(html.replace(/<script>[\s\S]*?<\/script>/g, ''), /\ssrc=|<link|<iframe|@import|url\(/);
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const links = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
  assert.ok(links.length > 6); for (const l of links) assert.ok(ids.has(l), `#${l} goes nowhere`);
  for (const id of ['f-demo', 's-demo-start', 's-demo-done', 'card-dm-1', 'decisions', 'gaps']) assert.ok(ids.has(id), id);
  assert.equal((html.match(/<span class="tag proposed">Proposed<\/span>/g) || []).length, 3, 'the header and the two proposed frames');
  assert.match(html, /Today, nearest screen/); assert.match(html, /Not on today’s page/);
  assert.match(html, /data-answer="DM-1: A"/); assert.match(html, /data-answer="DM-1: B"/);
  const shots = JSON.parse(html.match(/const SHOTS = (.*);\n/)[1]); assert.deepEqual(Object.keys(shots).sort(), ['option demo.start', 'proposed demo.done', 'proposed demo.start', 'today demo.start']);
  assert.match(html, /<li>Where we are: a demo\.<\/li>/);
});
test('words from the files cannot break out of the page', () => {
  const bad = FLOWS['demo.md'].replace('Doing the demo', 'Doing <script>x</script> the demo').replace('The button can sit', 'The </script> button can sit');
  const html = renderAtlas(data({ flows: { 'demo.md': bad } }), fake);
  assert.equal((html.match(/<script>/g) || []).length, 1); assert.match(html, /Doing &lt;script&gt;x&lt;\/script&gt; the demo/);
});
test('screens.json: a state id, a scenario and steps; builds that were not given are skipped', () => {
  assert.deepEqual(wanted({ screens: { 'a.b': { x: { scenario: 's', steps: [], nearest: true }, y: { scenario: 't', steps: [] } } } }, { x: '/x' }), [{ state: 'a.b', build: 'x', scenario: 's', steps: [], nearest: true }]);
  assert.throws(() => wanted({ screens: { 'A b': { x: { scenario: 's', steps: [] } } } }, { x: 1 }), (e) => e instanceof ShotError && /not a state id/.test(e.message));
  assert.throws(() => wanted({ screens: { 'a.b': { x: { steps: [] } } } }, { x: 1 }), /needs a scenario and steps/);
  assert.throws(() => wanted({}, {}), /needs "screens"/);
});
test('the command writes the file from a folder of pictures, and says what is not there', () => {
  const at = writeFixture(path.join(tmp, 'cli'));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs', import.meta.url)), '--flows', at.flows, '--plan', at.plan, '--shots', at.shots, '--out', path.join(tmp, 'cli', 'atlas.html')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); assert.match(run.stdout, /1 flows, 1 decisions/);
  const html = fs.readFileSync(path.join(tmp, 'cli', 'atlas.html'), 'utf8'); assert.match(html, /data:image\/jpeg;base64,/);
  const file = path.join(at.shots, 'shots.json'); const shots = JSON.parse(fs.readFileSync(file, 'utf8')); delete shots.shots['proposed demo.done']; fs.writeFileSync(file, JSON.stringify(shots));
  const short = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs', import.meta.url)), '--flows', at.flows, '--plan', at.plan, '--shots', at.shots, '--out', path.join(tmp, 'cli', 'short.html')], { encoding: 'utf8' });
  assert.equal(short.status, 1, 'a state without its screen fails'); assert.match(short.stdout, /demo\.done: no screen of the proposal/);
  const bad = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs', import.meta.url)), '--flows', at.flows], { encoding: 'utf8' });
  assert.equal(bad.status, 2); assert.match(bad.stderr, /usage/);
  const bare = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs', import.meta.url)), '--flows'], { encoding: 'utf8' });
  assert.equal(bare.status, 2); assert.match(bare.stderr, /usage/);
});

test('a gallery of builds still refuses an open decision without screens: exit 2, as before', () => {
  const at = writeFixture(path.join(tmp, 'nocards'));
  fs.writeFileSync(at.plan, fs.readFileSync(at.plan, 'utf8').replace(/^export const cards = .*$/m, 'export const cards = {};'));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../.flowchad/skills/flow-atlas/scripts/mockup-atlas.mjs', import.meta.url)), '--flows', at.flows, '--plan', at.plan, '--shots', at.shots, '--out', path.join(tmp, 'nocards', 'atlas.html')], { encoding: 'utf8' });
  assert.equal(run.status, 2, run.stdout + run.stderr); assert.match(run.stderr, /DM-1 is open and has no screens/);
});

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log('all passed');
