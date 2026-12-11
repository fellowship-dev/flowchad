// flowfile_test.mjs — flow-walk/scripts/flowfile.mjs: state charts, their
// tables and decisions, and a chart through the gate.
// Node built-ins only: node tests/flowfile_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseStateChart, parseMap, MapError, START, END } from '../.flowchad/skills/flow-walk/scripts/flowmap.mjs';
import { parseFlowFile, scoreFlows, gateResults } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
import { evaluate, loadRules } from '../.flowchad/skills/flow-gate/scripts/gate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, '.flowchad/skills/flow-walk/scripts/flowfile.mjs');
const rules = loadRules([path.join(ROOT, '.flowchad/skills/flow-walk/rules')]);
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

const BOOKING = `# Book a first appointment

- **Value moment:** The confirmed time, on screen (\`book.confirmed\`; today
  \`today.confirmed\`).

<table>
<tr><th>Before: today</th><th>After: proposed</th></tr>
<tr><td>

\`\`\`mermaid
stateDiagram-v2
    state "today.account<br/>make an account first" as account
    state "today.form<br/>six fields" as form
    state "today.confirmed" as ok
    state "today.lost<br/>the form, emptied" as lost

    [*] --> account
    account --> form : signed up
    form --> ok : Book
    form --> lost : time taken
\`\`\`

</td><td>

\`\`\`mermaid
stateDiagram-v2
    state "book.times<br/>free times" as times
    state "book.details<br/>name and email" as details
    state "book.saving<br/>Booking…" as saving
    state "book.confirmed<br/>your time" as ok
    state "book.taken<br/>someone was faster" as taken

    [*] --> times : open the link
    times --> details : pick a time
    details --> times : Back
    details --> saving : Book
    saving --> ok : saved
    saving --> taken : time taken
    taken --> times : Other times
    times --> [*] : Sign in, account.sign_in

    classDef todo stroke-dasharray:5 4
    class times,taken todo
\`\`\`

</td></tr>
</table>

## States after

| ID | What the screen shows | Code today |
| --- | --- | --- |
| \`book.times\` | Free times, this week first | **Not built** |
| \`book.details\` | Two fields | \`form.ts\` |
| \`book.saving\` | The button, busy | \`form.ts\` |
| \`book.confirmed\` | The time and the place | \`done.ts\` |
| \`book.taken\` | "That time just went." Other times | **Not built** |

## Transitions after

| From | To | Caused by |
| --- | --- | --- |
| (start) | \`book.times\` | you: open the link |
| \`book.times\` | \`book.details\` / \`account.sign_in\` | you: pick a time / Sign in |
| \`book.details\` | \`book.times\` / \`book.saving\` | you: Back / Book |
| \`book.saving\` | \`book.confirmed\` | server: saved |
| \`book.saving\` | \`book.taken\` | server: 409 |
| \`book.taken\` | \`book.times\` | you: Other times |

## Decisions

**D-1. Account before or after booking.**

- A. After, offered on the confirmation.
- B. Before (today).

Recommend **A**. Basis: our own walk.

**D-2. How long a time is held.**

- A. Not at all.
- B. Five minutes.

Recommend **A**. Basis: a guess, tested in the first week.

Decided: A, the owner, 2026-12-01.
`;
const ACCOUNT = `# Sign in

\`\`\`mermaid
stateDiagram-v2
    state "account.sign_in" as s
    [*] --> s
    s --> [*]
\`\`\`
`;
const score = (...texts) => scoreFlows(texts.map((t, i) => parseFlowFile(t, `f${i}`)));
const has = (flow, text) => flow.problems.some((p) => p.text.includes(text));

test('state chart: ids, words, start and end, labels', () => {
  const { nodes, edges } = parseStateChart('stateDiagram-v2\n state "a.b (now)<br/>two<br/>lines" as x\n state c <<choice>>\n note right of x\n  --> not read\n end note\n [*] --> x : open\n x --> c\n c --> [*] : no: never');
  assert.equal(nodes.get('x').sid, 'a.b'); assert.equal(nodes.get('x').text, '(now) two lines');
  assert.equal(nodes.get('c').shape, 'decision');
  assert.deepEqual(edges, [[START, 'x', 'open'], ['x', 'c', ''], ['c', END, 'no: never']]);
});

test('parseMap reads a state chart too', () => {
  assert.equal(parseMap('stateDiagram-v2\n [*] --> a\n a --> b:::value').nodes.get('b').value, true);
});

test('nested and parallel states, and lines it cannot read, are errors', () => {
  for (const bad of ['state a {\n b --> c\n }', 'a --> b\n --\n c --> d', 'a ==> b']) {
    assert.throws(() => parseStateChart(`stateDiagram-v2\n ${bad}`), MapError);
  }
});

test('before and after, value ids, tables and decisions', () => {
  const f = parseFlowFile(BOOKING, 'book');
  assert.deepEqual(f.charts.map((c) => c.role), ['before', 'after']);
  assert.deepEqual(f.value_ids, ['book.confirmed', 'today.confirmed']);
  assert.equal(f.charts[0].states, null); assert.equal(f.charts[1].states.length, 5);
  assert.deepEqual(f.decisions.map((d) => [d.id, d.recommended, d.decided]), [['D-1', 'A', null], ['D-2', 'A', 'A, the owner, 2026-12-01.']]);
});

test('measures: waits from causes, Back is not a loop, unknown is not zero', () => {
  const [f] = score(BOOKING, ACCOUNT);
  const [before, after] = f.charts;
  assert.deepEqual(after.path, ['book.times', 'book.details', 'book.saving', 'book.confirmed']);
  assert.deepEqual(after.measures, { states_to_value: 4, screens_to_value: 3, decisions_to_value: null, waits: 1, dead_ends: 0, loops: 0, unreachable: 0 });
  assert.equal(before.measures.states_to_value, 3);
  assert.equal(before.measures.waits, null); assert.equal(before.measures.loops, null);
  assert.deepEqual(before.dead_ends, ['today.lost']);
  assert.deepEqual(f.problems, []);
});

test('a way back the person did not ask for is a loop', () => {
  const [f] = score(BOOKING.replace('saving --> taken : time taken', 'saving --> details : time taken')
    .replace('| `book.saving` | `book.taken` | server: 409 |', '| `book.saving` | `book.details` | server: 409 |'), ACCOUNT);
  assert.equal(f.charts[1].measures.loops, 1);
});

test('chart and tables disagree, both ways', () => {
  const [f] = score(BOOKING.replace('    details --> times : Back\n', '')
    .replace('| `book.taken` | "That', '| `book.gone` | "That')
    .replace('| `book.taken` | `book.times` | you: Other times |\n', ''), ACCOUNT);
  assert.ok(has(f, 'book.details → book.times is in the transitions table but not drawn'));
  assert.ok(has(f, 'book.taken is drawn but not in the states table'));
  assert.ok(has(f, 'book.gone is in the states table but not drawn'));
  assert.ok(has(f, 'book.taken → book.times is drawn but not in the transitions table'));
  assert.equal(f.problems.length, 4);
});

test('an exit to a state no file has', () => {
  const [f] = score(BOOKING);
  assert.ok(has(f, 'book.times leaves for account.sign_in, which no flow file has'));
});

test('rows in words are not compared', () => {
  const [f] = score(BOOKING.replace('| `book.taken` | `book.times` | you: Other times |', '| `book.taken` | back | you: Other times |')
    .replace('| (start) | `book.times` |', '| any | `book.confirmed` |'), ACCOUNT);
  assert.deepEqual(f.problems, []);
});

test('a state with two rows, a decision with two homes, one with no basis', () => {
  const other = ACCOUNT + '\n## States\n\n| ID | Shows |\n| --- | --- |\n| `book.times` | x |\n| `account.sign_in` | x |\n\n## Decisions\n\n**D-1. Again.**\n\n- A. Yes.\n- B. No.\n\nRecommend **A**.\n';
  const [, g] = score(BOOKING, other);
  assert.ok(has(g, 'book.times has a row in f0 and in f1')); assert.ok(has(g, 'D-1 is in f0 and in f1')); assert.ok(has(g, 'D-1 lacks a basis'));
});

test('two charts nobody can tell apart are an error', () => {
  assert.throws(() => parseFlowFile(ACCOUNT + ACCOUNT, 'x'), MapError);
});

test('a file with no state chart is not a flow', () => assert.equal(parseFlowFile('# Read me\n', 'README'), null));

test('through the gate: the proposal passes once its blocker is judged, today fails', () => {
  const [f] = score(BOOKING, ACCOUNT);
  const judged = (c) => ({ ...gateResults(f, c), rule_results: [{ id: 'DEC-02', result: 'pass' }] });
  assert.equal(evaluate(gateResults(f, f.charts[1]), rules).status, 'INCOMPLETE');
  const g = evaluate(judged(f.charts[1]), rules);
  assert.equal(g.status, 'PASS', g.reasons.join('; '));
  assert.deepEqual(evaluate(judged(f.charts[0]), rules).failed_blockers.map((b) => b.id), ['ERR-01']);
});

test('--value counts but does not declare: the gate still fails PATH-01', () => {
  const [f] = scoreFlows([parseFlowFile(ACCOUNT, 'a')], { value: ['account.sign_in'] });
  assert.equal(f.charts[0].measures.states_to_value, 1);
  assert.ok(evaluate(gateResults(f, f.charts[0]), rules).failed_blockers.some((b) => b.id === 'PATH-01'));
});

test('cli: a folder, results per chart, --check and bad input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowfile-'));
  const flows = path.join(dir, 'flows'); fs.mkdirSync(flows);
  fs.writeFileSync(path.join(flows, 'README.md'), '# Flows\n');
  fs.writeFileSync(path.join(flows, 'book.md'), BOOKING);
  fs.writeFileSync(path.join(flows, 'account.md'), ACCOUNT);
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { encoding: 'utf8' });
  const p = run(flows, '--out', path.join(dir, 'out'), '--check');
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.match(p.stdout, /4 states to value, 1 of them waits/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['account.now.results.json', 'book.after.results.json', 'book.before.results.json']);
  assert.equal(JSON.parse(run(flows, '--json').stdout).length, 2);
  assert.equal(run(path.join(flows, 'book.md'), '--check').status, 1); // the exit to account.sign_in
  assert.equal(run(path.join(flows, 'README.md')).status, 2);
  assert.equal(run(path.join(dir, 'nope')).status, 2);
  assert.equal(run(flows, '--value', 'nonsense').status, 2);
});

console.log(failures ? `\n${failures} flowfile test(s) failed` : '\nall flowfile tests passed');
process.exitCode = failures ? 1 : 0;
