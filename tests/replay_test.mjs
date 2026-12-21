// replay_test.mjs — tests/replay/score.mjs counts wrong calls and false blockers right,
// and fails when an output is missing, stray, or the published score is out of date.
// Node built-ins only: node tests/replay_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge, loadCases, score } from './replay/score.mjs';
import { blocker } from './replay/run_scan.mjs';

const SCORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'replay/score.mjs');
let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

const c = (id, expected, seen = false) => ({ id, skill: 'flow-scan', seen, input: {}, expected, why: 'x' });
const CASES = [
  c('a', { verdict: 'finding' }), c('b', { verdict: 'finding', rule: 4 }), c('h', { verdict: 'finding', rule: 4 }), c('i', { verdict: 'finding', rule: 4 }), c('c', { verdict: 'none' }),
  c('d', { verdict: 'none' }), c('e', { verdict: 'none' }, true), c('f', { verdict: 'finding' }, true),
];
const OUT = {
  a: { verdict: 'finding', rules: [1] }, // right
  b: { verdict: 'finding', rules: [1], blocker: false }, // wrong rule
  h: { verdict: 'finding', rules: [4] }, // right
  i: { verdict: 'finding', rules: [1, 4], blocker: false }, // the rule, and another beside it
  c: { verdict: 'none' }, // right
  d: { verdict: 'finding', rules: [8], blocker: true }, // false blocker
  e: { verdict: 'finding', blocker: null }, // wrong, no rank recorded
  f: { verdict: 'none' }, // missed
};

const cli = (cases, outputs, published) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-test-'));
  fs.mkdirSync(path.join(dir, 'cases'));
  fs.writeFileSync(path.join(dir, 'cases/set.json'), JSON.stringify({ cases }));
  fs.writeFileSync(path.join(dir, 'out.json'), JSON.stringify({ outputs }));
  const args = [SCORE, '--cases', path.join(dir, 'cases'), '--outputs', path.join(dir, 'out.json')];
  if (published !== undefined) { fs.writeFileSync(path.join(dir, 'pub.md'), published); args.push('--published', path.join(dir, 'pub.md')); }
  const r = spawnSync('node', args, { encoding: 'utf8' }); fs.rmSync(dir, { recursive: true }); return r;
};

test('each kind of wrong call is caught, and right calls are not', () => {
  assert.deepEqual(CASES.map((x) => judge(x, OUT[x.id])?.wrong ?? null), [null, 'rule 1 where only rule 4 was expected', null, 'rule 1, 4 where only rule 4 was expected', null, 'a finding where there is none', 'a finding where there is none', 'missed']);
});

test('the summary counts wrong calls, false blockers and both per 20, for all and for blind cases', () => {
  const { lines } = score(CASES, OUT);
  assert.deepEqual(lines, [
    'All 8 cases: 5 wrong calls and 1 false blockers, 12.5 and 2.5 per 20 cases; 1 of the wrong calls have no recorded rank.',
    'Blind 6 cases: 3 wrong calls and 1 false blockers, 10.0 and 3.3 per 20 cases.',
  ]);
});

test('a published score that matches passes; one out of date fails with the line to write', () => {
  const { lines } = score(CASES, OUT);
  assert.equal(cli(CASES, OUT, `# Score\n\n${lines.join('\n\n')}\n`).status, 0);
  const r = cli(CASES, OUT, '# Score\n\nAll 8 cases: 0 wrong calls.\n');
  assert.equal(r.status, 1); assert.match(r.stdout, /does not publish this score/); assert.ok(r.stdout.includes(lines[0]));
});

test('a case without an output, an output without a case, and a broken run are bad input', () => {
  const { f, ...short } = OUT;
  assert.equal(cli(CASES, short).status, 2);
  assert.equal(cli(CASES, { ...OUT, g: { verdict: 'none' } }).status, 2);
  assert.equal(cli(CASES, { ...OUT, a: { error: 'scan exited 3' } }).status, 2);
  assert.equal(cli([...CASES, c('a', { verdict: 'none' })], OUT).status, 2); // an id twice
  assert.equal(cli([c('z', { verdict: 'maybe' })], { z: { verdict: 'none' } }).status, 2);
});

test('the replay set loads, and every case without live input has a recorded output', () => {
  const cases = loadCases();
  const recorded = JSON.parse(fs.readFileSync(path.resolve(path.dirname(SCORE), 'recorded.json'), 'utf8')).outputs;
  assert.deepEqual(cases.filter((x) => !x.input.files && !recorded[x.id]).map((x) => x.id), []);
  assert.deepEqual(cases.filter((x) => x.input.files && recorded[x.id]).map((x) => x.id), []);
  assert.ok(cases.length >= 20);
});

test('a blocker is the top harm or an action that cannot be taken back', () => {
  assert.equal(blocker({ harm: 5 }), true); assert.equal(blocker({ harm: 3, final: true }), true); assert.equal(blocker({ harm: 4 }), false);
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
