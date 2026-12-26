// chart_diff_test.mjs — the colored chart diff in the pull request check's comment
// (flow-diff/scripts/chart-diff.mjs): states and transitions added, changed and removed,
// a renamed state, the shortest path to value before and after, the section the comment
// carries, and its limits. No browser:
//   node tests/chart_diff_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGEND, diagram, diffCharts, diffFlows, flowSection, readSide, sectionOf } from '../.flowchad/skills/flow-diff/scripts/chart-diff.mjs';
import { END, START, parseFlowFile, parseStateChart } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
import { summarize } from '../.flowchad/skills/flow-mock/scripts/pr-check.mjs';
import { DOOR_AFTER, DOOR_BEFORE, ROOMS_AFTER, ROOMS_BEFORE, writeSides } from './chart_diff_fixture.mjs';

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chart-diff-'));
const chartOf = (text, id) => parseFlowFile(text, id).charts[0];
const kinds = (list, key) => Object.fromEntries(list.filter((x) => x.kind !== 'same').map((x) => [key(x), x.kind]));
const moveKey = (m) => `${m.from} > ${m.to}`;

test('states and transitions are added, changed and removed by their ids', () => {
  const d = diffCharts(chartOf(DOOR_BEFORE, 'door'), chartOf(DOOR_AFTER, 'door'));
  assert.deepEqual(kinds(d.states, (s) => s.key), { 'door.checking': 'added', 'door.key': 'changed' });
  assert.equal(d.states.find((s) => s.key === 'door.key').was, 'The inn\'s address and your key');
  assert.deepEqual(kinds(d.moves, moveKey), {
    [`${START} > door.invitation`]: 'changed',
    'door.invitation > door.checking': 'added',
    'door.checking > door.key': 'added',
    'door.checking > door.invitation': 'added',
    'door.invitation > door.key': 'removed',
    'door.key > door.invitation': 'removed',
  });
  assert.equal(d.moves.find((m) => m.from === START).was, 'open the address with no key kept');
  assert.equal(d.moves.find((m) => m.from === 'door.key' && m.to === END).kind, 'same', 'an exit that stays is the same');
});

test('a new alias is no change; a new id with the same words is a rename, and its transitions go with it', () => {
  const d = diffCharts(chartOf(ROOMS_BEFORE, 'rooms'), chartOf(ROOMS_AFTER, 'rooms'));
  assert.deepEqual(kinds(d.states, (s) => s.key), { 'rooms.lobby': 'renamed' });
  assert.equal(d.states.find((s) => s.key === 'rooms.lobby').was, 'rooms.list');
  assert.deepEqual(kinds(d.moves, moveKey), {}, 'no transition is added or removed by a rename');
});

test('words two states share are no rename: removed plus added, and their transitions stay', () => {
  const flow = (lines) => chartOf(`# Load\n\n\`\`\`mermaid\nstateDiagram-v2\n${lines.map((l) => `    ${l}`).join('\n')}\n\`\`\`\n`, 'load');
  const before = flow([
    'state "load.a<br/>Loading" as a', 'state "load.b<br/>Loading" as b', 'state "load.done<br/>Done" as done',
    '[*] --> a', 'a --> b : next', 'b --> done : ready',
  ]);
  const twoGone = diffCharts(before, flow([
    'state "load.c<br/>Loading" as c', 'state "load.done<br/>Done" as done',
    '[*] --> c', 'c --> done : ready',
  ]));
  assert.deepEqual(kinds(twoGone.states, (s) => s.key), { 'load.c': 'added', 'load.a': 'removed', 'load.b': 'removed' });
  assert.equal(twoGone.moves.find((m) => m.from === 'load.a' && m.to === 'load.b').kind, 'removed', 'a removed transition is still shown');
  const twoNew = diffCharts(flow([
    'state "load.a<br/>Loading" as a', 'state "load.done<br/>Done" as done', '[*] --> a', 'a --> done : ready',
  ]), flow([
    'state "load.c<br/>Loading" as c', 'state "load.d<br/>Loading" as d', 'state "load.done<br/>Done" as done',
    '[*] --> c', 'c --> d : next', 'd --> done : ready',
  ]));
  assert.deepEqual(kinds(twoNew.states, (s) => s.key), { 'load.c': 'added', 'load.d': 'added', 'load.a': 'removed' });
  assert.ok(!twoNew.states.some((s) => s.kind === 'renamed'));
});

test('a flow with no chart on one side is all added, or all removed', () => {
  const added = diffCharts(null, chartOf(DOOR_AFTER, 'door'));
  assert.ok(added.states.every((s) => s.kind === 'added') && added.moves.every((m) => m.kind === 'added'));
  const removed = diffCharts(chartOf(DOOR_BEFORE, 'door'), null);
  assert.ok(removed.states.every((s) => s.kind === 'removed') && removed.moves.every((m) => m.kind === 'removed'));
});

const sides = writeSides(path.join(tmp, 'pony'));
const flows = diffFlows(readSide(sides.before), readSide(sides.after));

test('the shortest path to the value moment, before and after', () => {
  const door = flows.find((f) => f.id === 'door');
  assert.equal(door.before.states, 2); assert.equal(door.after.states, 3);
  assert.deepEqual(door.after.path, ['door.invitation', 'door.checking', 'door.key']);
  const rooms = flows.find((f) => f.id === 'rooms');
  assert.equal(rooms.before.states, 3); assert.equal(rooms.after.states, 3);
  const help = flows.find((f) => f.id === 'help');
  assert.equal(help.status, 'removed'); assert.equal(help.after, null); assert.equal(help.before.why, 'no value moment');
});

test('a flow that did not change is left out', () => {
  const same = writeSides(path.join(tmp, 'same'), { before: { door: DOOR_BEFORE }, after: { door: DOOR_BEFORE.replace(/as invitation/, 'as door_in').replace(/invitation -->/g, 'door_in -->').replace(/--> invitation/g, '--> door_in') } });
  assert.deepEqual(diffFlows(readSide(same.before), readSide(same.after)), []);
  assert.equal(sectionOf(same.before, same.after), '');
});

test('the diagram colors states by class, marks every change in words, and reads back', () => {
  const door = flows.find((f) => f.id === 'door');
  const src = diagram(door);
  assert.match(src, /^stateDiagram-v2\n/);
  assert.match(src, /classDef added fill:#dafbe1/); assert.match(src, /classDef changed fill:#fff8c5/);
  assert.match(src, /state "\+ door\.checking<br\/>Checking the link" as (s\d+)/);
  const checking = src.match(/"\+ door\.checking[^"]*" as (s\d+)/)[1];
  assert.match(src, new RegExp(`class [^\\n]*\\b${checking}\\b[^\\n]* added`));
  assert.match(src, /"~ door\.key<br\/>The inn's address and your key, filled from the link<br\/>was: The inn's address and your key"/);
  assert.match(src, /--> s\d+ : − Use a key instead/, 'a removed transition stays, marked');
  assert.match(src, /\[\*\] --> s\d+ : ~ open the address, no key kept \(was: open the address with no key kept\)/);
  assert.doesNotMatch(src, /classDef removed/, 'no state was removed here');
  // the diagram is a chart flowchad reads: same states, every transition of both sides
  const back = parseStateChart(src);
  assert.equal([...back.nodes.values()].filter((n) => n.shape === 'screen').length, 3);
  assert.equal(back.edges.length, door.moves.length);
  const help = diagram(flows.find((f) => f.id === 'help'));
  assert.match(help, /classDef removed [^\n]*stroke-dasharray/); assert.match(help, /"− help\.page<br\/>Help"/);
});

test('a straight quote in a label cannot end it', () => {
  const quoted = writeSides(path.join(tmp, 'quote'), { before: {}, after: { q: '# Q\n\n```mermaid\nstateDiagram-v2\n    qa : q.a Say "hi"\n    [*] --> qa\n```\n' } });
  const src = diagram(diffFlows(readSide(quoted.before), readSide(quoted.after))[0]);
  assert.match(src, /state "\+ q\.a<br\/>Say ”hi”" as s0/);
  parseStateChart(src);
});

test('the comment\'s section: legend, path lengths, diagram and list of each flow that changed', () => {
  const md = sectionOf(sides.before, sides.after);
  assert.ok(md.startsWith('#### Flows\n\n'));
  assert.ok(md.includes(LEGEND));
  assert.match(md, /\*\*Coming in on a phone\*\* \(`door`\)\n\nShortest path to the value moment \(`door\.key`\): 2 states before, 3 states after\./);
  assert.match(md, /Now: `door\.invitation` → `door\.checking` → `door\.key`/);
  assert.match(md, /- \+ `door\.checking` added/);
  assert.match(md, /- ~ `door\.key` changed: “The inn's address and your key, filled from the link”, was “The inn's address and your key”/);
  assert.match(md, /- − `door\.invitation` → `door\.key` removed \(“Use a key instead”\)/);
  assert.match(md, /- ~ `rooms\.lobby`, renamed from `rooms\.list`/);
  assert.match(md, /\*\*An old help page\*\* \(`help`\), removed\n\nNo value moment is declared/);
  assert.equal((md.match(/```mermaid\n/g) || []).length, 3);
});

test('the pull request check carries the section in its one comment, from the command line too', () => {
  const refs = { refs: [{ name: 'base', sha: '1111111', dir: '/b', built: true }, { name: 'head', sha: '2222222', dir: '/h', built: true }] };
  const { comment, status } = summarize({ name: 'pony', refs, sides: { builds: {}, states: { 'door.key': { verdict: 'same' } } }, flows: sectionOf(sides.before, sides.after) });
  assert.equal(status.state, 'success', 'a flow change never fails the check');
  assert.equal((comment.match(/<!-- flowchad-pr-check:pony -->/g) || []).length, 1);
  assert.ok(comment.indexOf('No state differs.') < comment.indexOf('#### Flows'));
  const out = path.join(tmp, 'out'); fs.writeFileSync(path.join(tmp, 'refs.json'), JSON.stringify(refs));
  const run = spawnSync(process.execPath, [path.join(root, '.flowchad/skills/flow-mock/scripts/pr-check.mjs'), 'summary', '--name', 'pony', '--refs', path.join(tmp, 'refs.json'),
    '--flows-before', sides.before, '--flows-after', sides.after, '--out', out], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const written = fs.readFileSync(path.join(out, 'comment.md'), 'utf8');
  assert.match(written, /#### Flows[\s\S]*```mermaid\nstateDiagram-v2/);
  // without flows given, or with an empty base, the comment has no section, or all is added
  assert.doesNotMatch(summarize({ name: 'pony', refs }).comment, /#### Flows/);
  assert.match(sectionOf(path.join(tmp, 'nowhere'), sides.after), /\(`door`\), a new flow/);
});

test('a chart that cannot be read is said in the section, not thrown', () => {
  const bad = writeSides(path.join(tmp, 'bad'), { before: {}, after: { x: '# X\n\n```mermaid\nstateDiagram-v2\n    state a {\n```\n' } });
  assert.match(sectionOf(bad.before, bad.after), /The flow files could not be compared: .*nested/);
});

test('a big chart leaves its diagram out, and a full section leaves flows out, saying so', () => {
  const many = (n) => `# Big\n\n\`\`\`mermaid\nstateDiagram-v2\n${Array.from({ length: n }, (_, i) => `    state "big.s${i}<br/>${'word '.repeat(30)}${i}" as s${i}`).join('\n')}\n    [*] --> s0\n${Array.from({ length: n - 1 }, (_, i) => `    s${i} --> s${i + 1} : next ${i}`).join('\n')}\n\`\`\`\n`;
  const big = writeSides(path.join(tmp, 'big'), { before: {}, after: { big: many(60) } });
  const md = sectionOf(big.before, big.after);
  assert.match(md, /The diagram is left out: 60 states are more than 40/);
  assert.doesNotMatch(md, /```mermaid/);
  assert.match(md, /- and \d+ more/, 'the list is cut too');
  const lots = writeSides(path.join(tmp, 'lots'), { before: {}, after: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${i}`, many(30).replace(/big\./g, `f${i}.`).replace('# Big', `# F${i}`)])) });
  const cut = sectionOf(lots.before, lots.after);
  assert.ok(cut.length <= 30000, `${cut.length} characters`);
  assert.match(cut, /And \d+ more flows changed, left out to keep the comment under GitHub’s limit\./);
  const small = flowSection(diffFlows(readSide(lots.before), readSide(lots.after)), { most: 3000 });
  assert.ok(small.length <= 3000); assert.match(small, /The diagram is left out to keep the comment under GitHub’s limit|And \d+ more flows/);
  // with the longest states table the check writes, the comment stays under GitHub's limit
  const states = Object.fromEntries(Array.from({ length: 55 }, (_, i) => [`cart.s${i}`, { verdict: 'differs', says: 'x '.repeat(900) }]));
  const { comment } = summarize({ name: 'pony', refs: { refs: [{ name: 'a', built: true }, { name: 'b', built: true }] }, sides: { builds: {}, states }, flows: cut });
  assert.ok(comment.length < 65536, `${comment.length} characters`);
});

test('the command prints the section, or the diff as JSON', () => {
  const script = path.join(root, '.flowchad/skills/flow-diff/scripts/chart-diff.mjs');
  const md = spawnSync(process.execPath, [script, '--before', sides.before, '--after', sides.after], { encoding: 'utf8' });
  assert.equal(md.status, 0, md.stderr); assert.match(md.stdout, /^#### Flows/);
  const json = spawnSync(process.execPath, [script, '--before', sides.before, '--after', sides.after, '--json'], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(json.stdout).map((f) => [f.id, f.status]), [['door', 'changed'], ['rooms', 'changed'], ['help', 'removed']]);
  assert.equal(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status, 2);
  const bare = spawnSync(process.execPath, [script, '--before'], { encoding: 'utf8' });
  assert.equal(bare.status, 2); assert.match(bare.stderr, /usage/);
});

test('a gallery (one ref, a push) has no flow section', () => {
  const refs = { refs: [{ name: 'main', sha: '3333333', dir: '/m', built: true }] };
  const { comment } = summarize({ name: 'pony', refs, flows: sectionOf(sides.before, sides.after) });
  assert.ok(!comment.includes('#### Flows'));
});

test('action.yml gives the summary the flow files of the first and the last ref, in compare mode only', () => {
  const action = fs.readFileSync(path.join(root, 'action.yml'), 'utf8');
  assert.match(action, /\[ "\$MODE" = compare \] && flows=\(--flows-before "\$OUT\/flows-first" --flows-after "\$OUT\/flows-last"\)/);
  assert.match(action, /- name: The flow files at the first and the last ref\n\s+if: steps\.setup\.outputs\.mode == 'compare'/);
  assert.match(action, /git show "\$sha:\$f" > "\$OUT\/flows-\$side\//);
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
