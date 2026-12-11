// flowfile_test.mjs — flow-walk/scripts/flowfile.mjs: state charts, their
// tables and decisions, and a chart through the gate.
// Node built-ins only: node tests/flowfile_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseMap, MapError } from '../.flowchad/skills/flow-walk/scripts/flowmap.mjs';
import { parseStateChart, parseFlowFile, scoreFlows, gateResults, START, END } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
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

test('classes, inline and alone, mark the value and leave the words alone', () => {
  const { nodes } = parseStateChart('stateDiagram-v2\n state "a.b<br/>hi" as x\n x:::value\n [*] --> x\n x --> y:::value');
  assert.equal(nodes.get('x').value, true); assert.equal(nodes.get('y').value, true);
  assert.equal(nodes.get('x').sid, 'a.b');
});

test('flowmap sends a state chart here', () => {
  assert.throws(() => parseMap('stateDiagram-v2\n [*] --> a'), /flowfile\.mjs/);
});

test('nested and parallel states, and lines it cannot read, are errors', () => {
  for (const bad of ['state a {\n b --> c\n }', 'a --> b\n --\n c --> d', 'a ==> b', 'state f <<fork>>']) {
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

// A small flow: edges, then table rows "from|to|cause".
const tiny = (chart, rows, { value = 'x.end', head = 'Transitions' } = {}) => `# T\n\n- **Value moment:** Done (\`${value}\`).\n\n\`\`\`mermaid\nstateDiagram-v2\n${
  [...new Set(chart.match(/\b[a-z]\b/g))].filter((s) => s !== 'c').map((s) => `state "x.${s === 'z' ? 'end' : s}" as ${s}`).join('\n')}\n${chart}\n\`\`\`\n${
  rows ? `\n## ${head}\n\n| From | To | Caused by |\n| --- | --- | --- |\n${rows.map((r) => `| ${r.replace(/\|/g, ' | ')} |`).join('\n')}\n` : ''}`;
const texts = (f) => f.problems.map((p) => p.text);

test('a choice is looked through and is not a state', () => {
  const [f] = score(tiny('state c <<choice>>\n[*] --> a\na --> c\nc --> b : no\nc --> z : yes\nb --> a', ['`x.a`|`x.b` / `x.end`|you: no / yes', '`x.b`|`x.a`|you: back']));
  assert.deepEqual(texts(f), []); assert.equal(f.charts[0].measures.states_to_value, 2);
});

test('a way back through a choice is a loop only when the person did not ask', () => {
  const loops = (who) => score(tiny('state c <<choice>>\n[*] --> a\na --> b\nb --> c\nc --> a : again\nc --> z : done', ['`x.a`|`x.b`|you: go', `\`x.b\`|\`x.a\` / \`x.end\`|${who}: again / done`]))[0].charts[0].measures.loops;
  assert.equal(loops('you'), 0); assert.equal(loops('server'), 1);
});

test('a way back that the person and the server both take is a loop, counted once', () => {
  const loops = (chart, rows) => score(tiny(`[*] --> a\na --> b : pay\n${chart}`, ['`x.a`|`x.b`|you: pay', ...rows]))[0].charts[0].measures.loops;
  const both = ['`x.b`|`x.a`|you: Cancel', '`x.b`|`x.a` / `x.end`|server: refused / paid'];
  assert.equal(loops('b --> a : Cancel\nb --> a : refused\nb --> z', both), 1);
  assert.equal(loops('state c <<choice>>\nb --> a : Cancel\nb --> c\nc --> a : refused\nc --> z : paid', both), 1);
});

test('a way back whose cause no row gives makes the loops unknown', () => {
  const loops = (row) => score(tiny('[*] --> a\na --> b\nb --> a : Back\nb --> z', ['`x.a`|`x.b`|you: go', row, '`x.b`|`x.end`|you: go']))[0].charts[0].measures.loops;
  assert.equal(loops('`x.b`|back|you: Back'), null); assert.equal(loops('`x.b`|`x.a`|you: Back'), 0);
});

test('a choice is no step on the path, no way on by itself, and not named', () => {
  const one = (chart) => score(tiny(`state c <<choice>>\n${chart}`))[0].charts[0];
  const short = one('[*] --> a\na --> b\na --> c\nb --> z\nc --> z : yes\nc --> a : no');
  assert.deepEqual(short.path, ['x.a', 'x.end']); assert.equal(short.measures.states_to_value, 2);
  assert.deepEqual(one('[*] --> c\nc --> a\nc --> b\na --> z\nb --> z').path, ['x.a', 'x.end']);
  assert.deepEqual(one('[*] --> a\na --> z\na --> b\nb --> c\nc --> b : again').dead_ends, ['x.b']);
});

test('a row from a state no file has is reported once', () => {
  const [f] = score(tiny('[*] --> a\na --> z', ['`x.a`|`x.end`|you: go', '`x.typo`|`x.a`|you: go']));
  assert.deepEqual(texts(f), ['x.typo leads to x.a, and no flow file has x.typo']);
});

test('a state may be called by a Mermaid word', () => {
  const { edges } = parseStateChart('stateDiagram-v2\n hide empty description\n direction LR\n [*] --> hide\n hide --> scale : go\n scale: x.big');
  assert.deepEqual(edges, [[START, 'hide', ''], ['hide', 'scale', 'go']]);
});

test('two drawings of one state, and a row between states of other files', () => {
  const [f] = score(tiny('state "x.a" as d\n[*] --> a\na --> d\nd --> z', ['`x.a`|`x.a` / `x.end`|you: p / q', '`account.sign_in`|`account.home`|you: go']), ACCOUNT + '\n## States\n\n| ID | Shows |\n| --- | --- |\n| `account.home` | x |\n| `account.sign_in` | x |\n');
  assert.ok(has(f, 'x.a is two states in the chart'));
  assert.ok(has(f, 'account.sign_in → account.home is in the transitions table, and neither end is drawn'));
});

test('entries after a choice with many ways on need no row either', () => {
  const [f] = score(tiny('state c <<choice>>\na --> c\nb --> c\nd --> c\nc --> z\nc --> e\nc --> g\ne --> z\ng --> z\n[*] --> a\n[*] --> b\n[*] --> d',
    [...['a', 'b', 'd'].map((s) => `\`x.${s}\`|\`x.end\` / \`x.e\` / \`x.g\`|you: p / q / r`), '`x.e`|`x.end`|you: go', '`x.g`|`x.end`|you: go']));
  assert.deepEqual(texts(f), []);
});

test('a state that stays has a row before and a row after, but not two in one table', () => {
  const chart = '```mermaid\nstateDiagram-v2\n state "x.a" as a\n [*] --> a\n a --> [*]\n```\n';
  const table = (rows) => `\n| ID | Shows |\n| --- | --- |\n${'| `x.a` | x |\n'.repeat(rows)}`;
  const file = (rows) => `# T\n\n## Before\n\n${chart}\n## After\n\n${chart}\n## States before\n${table(1)}\n## States after\n${table(rows)}`;
  assert.deepEqual(texts(score(file(1))[0]), []);
  assert.deepEqual(texts(score(file(2))[0]), ['x.a has a row in f0 and in f0']);
});

test('an exit label is words unless it ends in a state id', () => {
  const [f, , g] = score(tiny('[*] --> a\na --> z\na --> [*] : after 1.5 s, opens index.html\na --> [*] : after 1.5 s, account.sign_in'), ACCOUNT, tiny('[*] --> a\na --> z\na --> [*] : Leave, gone.away'));
  assert.deepEqual(texts(f), []);
  assert.deepEqual(texts(g), ['x.a leaves for gone.away, which no flow file has']);
});

test('a state that only comes back to itself is a dead end, and not a loop', () => {
  const [f] = score(tiny('[*] --> a\na --> b\nb --> b : reload\na --> a : again\na --> z', ['`x.a`|`x.a` / `x.b` / `x.end`|server: again / refused / good', '`x.b`|`x.b`|server: reload']));
  assert.deepEqual(f.charts[0].dead_ends, ['x.b']); assert.equal(f.charts[0].measures.loops, 0);
});

test('of several value states, the nearest counts', () => {
  const [f] = score(tiny('[*] --> a\na --> b\nb --> d\na --> z').replace('(`x.end`)', '(`x.d`, `x.end`)'));
  assert.deepEqual(f.charts[0].path, ['x.a', 'x.end']);
});

test('waits: paired causes, a person in any part, words in a cell, no cause', () => {
  const waits = (row, more = '') => score(tiny(`[*] --> a\na --> z${more}`, [row]))[0];
  assert.equal(waits('`x.a`|`x.end`|server: ok').charts[0].measures.waits, 1);
  assert.equal(waits('`x.a`|`x.end`|server: ok; you: press Go').charts[0].measures.waits, 0);
  assert.equal(waits('`x.a`|`x.end` / `x.b`|server: ok / you: skip', '\na --> b\nb --> z').charts[0].measures.waits, 0);
  assert.equal(waits('`x.a`|`x.end` / back|server: ok').charts[0].measures.waits, 0);
  const none = waits('`x.a`|`x.end`|([other.md](other.md))');
  assert.equal(none.charts[0].measures.waits, 0);
  assert.deepEqual(texts(none), ['x.a → x.end does not say who causes it']);
});

test('entries: the first may go without a row, unless starts have rows', () => {
  const chart = '[*] --> a\n[*] --> b\na --> z\nb --> z';
  const rows = ['`x.a`|`x.end`|you: go', '`x.b`|`x.end`|you: go'];
  assert.deepEqual(texts(score(tiny(chart, rows))[0]), []);
  assert.deepEqual(texts(score(tiny(chart, [...rows, '`account.sign_in`|`x.b`|you: come']), ACCOUNT)[0]), []);
  assert.deepEqual(texts(score(tiny(chart, [...rows, '`account.sign_in`|`x.a`|you: come']), ACCOUNT)[0]), ['[start] → x.b is drawn but not in the transitions table']);
  assert.deepEqual(texts(score(tiny(chart, [...rows, 'start|`x.b`|you: come']))[0]), ['[start] → x.a is drawn but not in the transitions table']);
});

test('the end marker is not an unreachable state', () => {
  const [f] = score(tiny('[*] --> a\na --> z\nb --> [*]'));
  assert.deepEqual(f.charts[0].unreachable, ['x.b']); assert.equal(f.charts[0].measures.unreachable, 1);
});

test('a lone chart owns its tables whatever they are called', () => {
  const [f] = score(tiny('[*] --> a\na --> z\na --> b\nb --> z', ['`x.a`|`x.end`|you: go'], { head: 'Transitions after' }));
  assert.deepEqual(texts(f), ['x.a → x.b is drawn but not in the transitions table', 'x.b → x.end is drawn but not in the transitions table']);
});

test('ids: a state without one, a row to nowhere, a value moment nobody has', () => {
  const [f] = score(tiny('[*] --> a\na --> z\na --> plain', ['`x.a`|`x.end` / `gone.away`|you: go / leave'], { value: 'x.nope' }));
  assert.deepEqual(texts(f), ['the value moment names x.nope, which no flow file has', '"plain" has no <flow>.<state> id', 'x.a goes to gone.away, which no flow file has']);
});

test('decisions: what is missing, and an empty Decided leaves one open', () => {
  const [f] = score(ACCOUNT + '\n## Decisions\n\n**D-1. One.**\n\n- A. Yes.\n\nDecided:\n\nNot yet.\n');
  assert.equal(f.decisions[0].decided, null);
  assert.deepEqual(texts(f), ['D-1 lacks two options, a recommendation, a basis']);
});

test('Windows line ends, escaped pipes, and roles from headings', () => {
  assert.deepEqual(score(BOOKING.replace('you: open the link |', 'you: a \\| b |').replace(/\n/g, '\r\n'), ACCOUNT)[0].problems, []);
  const c = '```mermaid\nstateDiagram-v2\n [*] --> a\n```\n';
  assert.deepEqual(parseFlowFile(`# T\n\n## Before\n\n${c}\n## After\n\n${c}`, 't').charts.map((x) => x.role), ['before', 'after']);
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
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['account-now', 'book-after', 'book-before']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'out', 'book-after', 'results.json'), 'utf8')).flow, 'book');
  assert.equal(JSON.parse(run(flows, '--json').stdout).length, 2);
  assert.equal(run(flows, '--flow', 'book', '--check').status, 0);
  assert.equal(JSON.parse(run(flows, '--json', '--flow', 'book').stdout).length, 1);
  assert.equal(run(flows, '--flow', 'nope').status, 2);
  assert.equal(run(path.join(flows, 'book.md'), '--check').status, 1); // the exit to account.sign_in
  assert.equal(run(path.join(flows, 'README.md')).status, 2);
  assert.equal(run(path.join(dir, 'nope')).status, 2);
  assert.equal(run(flows, '--value', 'nonsense').status, 2);
});

console.log(failures ? `\n${failures} flowfile test(s) failed` : '\nall flowfile tests passed');
process.exitCode = failures ? 1 : 0;
