// sides_test.mjs — what flow-mock says of two builds of one page, and the page it
// writes for them, without a browser. Node built-ins only: node tests/sides_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unlike, verdictOf } from '../.flowchad/skills/flow-mock/scripts/sides.mjs';
import { buildId } from '../.flowchad/skills/flow-mock/scripts/page.mjs';

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const look = (more = {}) => ({ reached: true, why: null, screen: 'A', texts: ['A'], controls: ['button:Go'], presses: { Cancel: 'f.closed', Go: 'f.saving' }, ...more });

test('two looks that agree in everything are the same, and any one thing is a difference', () => {
  assert.deepEqual(unlike(look(), look(), 0), []);
  assert.deepEqual(unlike(look(), look({ texts: ['A', 'Try again'] }), 0.1), ['only the proposal shows “Try again”']);
  assert.deepEqual(unlike(look({ texts: ['A', 'Old'] }), look(), 0.1), ['only today’s page shows “Old”']);
  assert.match(unlike(look(), look({ controls: [] }), 0)[0], /not the same things to press/);
  assert.match(unlike(look(), look({ screen: 'B' }), 0)[0], /another order or role/);
  assert.match(unlike(look(), look(), 0.0001)[0], /drawn differently: under 0\.1%/);
  assert.match(unlike(look(), look(), null)[0], /picture of another size/);
});
const pressed = (before, after) => ({ before: look({ presses: before }), after: look({ presses: after }), share: 0 });
const WORKS = { Cancel: 'f.closed', Go: 'f.saving' };
test('a press that is lost on one side only is a difference, though the two look the same', () => {
  const both = pressed({ Cancel: 'lost', Go: 'lost' }, WORKS);
  assert.deepEqual(verdictOf({ phone: both, desktop: both }), { verdict: 'differs', says: 'Press “Cancel” and “Go”: today the first press is lost, in the proposal it works. The two look the same until then.' });
  assert.match(verdictOf({ phone: pressed(WORKS, { ...WORKS, Go: 'lost' }) }).says, /^Press “Go”: today it works, in the proposal it is lost\./);
  assert.equal(verdictOf({ phone: pressed({ Go: 'lost' }, { Go: 'lost' }) }).verdict, 'same');
  // a press that arrives and does nothing is no repair
  assert.match(verdictOf({ phone: pressed({ Go: 'lost' }, { Go: 'nothing' }) }).says, /is lost, in the proposal it does nothing/);
  assert.match(verdictOf({ phone: pressed(WORKS, { ...WORKS, Go: 'f.shown' }) }).says, /Press “Go”: in the proposal it leads somewhere else/);
});
test('what only a mouse or only a finger loses is said of that one', () => {
  const finger = pressed({ ...WORKS, Go: 'lost' }, WORKS); const mouse = pressed({ Cancel: 'lost', Go: 'lost' }, WORKS); const fine = pressed(WORKS, WORKS);
  assert.equal(verdictOf({ phone: finger, desktop: mouse }).says, 'Press “Go”: today the first press is lost, in the proposal it works. With a mouse, the same goes for “Cancel”, but not with a finger. The two look the same until then.');
  assert.match(verdictOf({ phone: fine, desktop: finger }).says, /^With a mouse, press “Go”: today the first press is lost, in the proposal it works\. Not so with a finger\./);
  assert.match(verdictOf({ phone: finger, desktop: fine }).says, /^With a finger, press “Go”.*Not so with a mouse\./);
});
test('a difference at one size is a difference, and says where', () => {
  const same = { before: look(), after: look(), share: 0 };
  assert.match(verdictOf({ phone: same, desktop: { ...same, share: 0.25 } }).says, /drawn differently: 25\.0% of the picture \(on a desktop only\)\./);
  assert.deepEqual(verdictOf({ phone: same, desktop: same }), { verdict: 'same', says: 'Nothing differs here.' });
});
test('a state that one side cannot reach is never the same', () => {
  const lost = { reached: false, why: 'it is in f.shown' };
  for (const [before, after, who] of [[look(), lost, /^The proposal could not be/], [lost, look(), /^Today’s page could not be/], [lost, lost, /^Neither page could be/]]) {
    const v = verdictOf({ phone: { before: look(), after: look(), share: 0 }, desktop: { before, after, share: null } });
    assert.equal(v.verdict, 'unknown'); assert.match(v.says, who); assert.match(v.says, /it is in f\.shown/);
  }
});

const here = path.dirname(fileURLToPath(import.meta.url)); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sides-'));
const put = (f, text) => { const to = path.join(tmp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); return to; };
const run = (...args) => spawnSync(process.execPath, [path.join(here, '../.flowchad/skills/flow-mock/scripts/page.mjs'), ...args], { cwd: tmp, encoding: 'utf8' });
for (const s of ['b', 'a']) { put(`${s}/app.html`, s); put(`${s}/NOTICES.txt`, 'N'); }
put('flows/f.md', '# F\n\n```mermaid\nstateDiagram-v2\n    state "f.one<br/>One" as one\n    state "f.two<br/>Two" as two\n    [*] --> one\n    one --> two : Go\n```\n');
put('plan.mjs', 'export const title = "T"; export const intro = ""; export const left = ""; export const source = "S"; export const search = "What it is"; export const calls = {};');
put('report.json', JSON.stringify({ paths: { 'f.one': { scenario: 'x', steps: [] } }, findings: [] }));
const sides = (states) => put('sides.json', JSON.stringify({ builds: { before: buildId(path.join(tmp, 'b')), after: buildId(path.join(tmp, 'a')) }, states }));
const ALL = ['--flows', 'flows', '--plan', 'plan.mjs', '--report', 'report.json']; const TWO = ['--before', 'b', '--after', 'a', '--sides', 'sides.json', '--out', 'out', ...ALL];

test('the page of two builds holds both, the list and what was found', () => {
  sides({ 'f.one': { verdict: 'same', says: 'x' }, 'f.two': { verdict: 'unknown', says: 'y' } });
  const r = run(...TWO); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /0 of 2 states differ, 1 could not be reached on both sides/);
  assert.equal(fs.readFileSync(path.join(tmp, 'out/before/app.html'), 'utf8'), 'b'); assert.equal(fs.readFileSync(path.join(tmp, 'out/after/app.html'), 'utf8'), 'a');
  const html = fs.readFileSync(path.join(tmp, 'out/index.html'), 'utf8'); assert.match(html, /"id":"f\.two"[^}]*"verdict":"unknown"/); assert.doesNotMatch(html, /https?:\/\//);
});
test('what was found of other builds, or not of every state, is refused', () => {
  sides({ 'f.one': { verdict: 'same', says: 'x' } }); assert.match(run(...TWO).stderr, /nothing was found of f\.two/);
  sides({ 'f.one': { verdict: 'same', says: 'x' }, 'f.two': { verdict: 'same', says: 'x' } }); put('a/app.html', 'changed'); const r = run(...TWO); assert.equal(r.status, 2); assert.match(r.stderr, /made from another build/);
});
test('the page of one build is written as before', () => {
  const r = run('--page', 'b', ...ALL); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /2 states, 1 to go to/); assert.match(fs.readFileSync(path.join(tmp, 'b/index.html'), 'utf8'), /id="flaw"/);
  assert.equal(run('--page', 'b', '--before', 'b', ...ALL).status, 2);
});

console.log(failures ? `\n${failures} sides test(s) failed` : '\nall sides tests passed');
process.exitCode = failures ? 1 : 0;
