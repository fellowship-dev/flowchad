// coverage_test.mjs — flow-walk/scripts/coverage.mjs: which states of the flow
// files the code names, and which a walk was in.
// Node built-ins only: node tests/coverage_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills/flow-walk/scripts/coverage.mjs');
let failures = 0;
const test = (name, fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coverage-'));
  const put = (file, text) => { const f = path.join(dir, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof text === 'string' ? text : JSON.stringify(text)); };
  const run = (...args) => spawnSync('node', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
  // { state id: answer } for the whole folder
  const answers = (...args) => {
    const r = run('flows', '--source', 'src', '--json', ...args);
    assert.equal(r.status, 0, r.stderr);
    const c = JSON.parse(r.stdout);
    return { ...Object.fromEntries(c.flows.flatMap((f) => f.states.map((s) => [s.id, s.answer]))), unknown: c.unknown };
  };
  try { fn({ put, run, answers }); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
  fs.rmSync(dir, { recursive: true });
};

const fence = '```';
const flow = (rows, heading = 'States') => `# Book

${fence}mermaid
stateDiagram-v2
    state "book.times<br/>free times" as times
    state "book.saving<br/>Booking" as saving
    [*] --> times : open
    times --> saving : pick
    saving --> [*]
${fence}

## ${heading}

| ID | What the screen shows | Code today |
| --- | --- | --- |
${rows.map(([id, code]) => `| \`${id}\` | a screen | ${code} |`).join('\n')}
`;
const BUILT = flow([['book.times', '`times()`'], ['book.saving', '`save()`']]);
const step = (expected, seen = expected, status = 'pass') => ({ index: 1, status, state: { expected, seen } });

test('a state is in the code when its whole id is there in quotes', ({ put, answers }) => {
  put('flows/book.md', BUILT);
  put('src/app.js', 'show("book.times_full"); go(`book.${step}`); // book.saving\n');
  let a = answers();
  assert.equal(a['book.times'], 'not named in the code');
  assert.equal(a['book.saving'], 'not named in the code');
  put('src/deep/app.tsx', "show('book.times')"); put('src/page.html', '<main data-flow-state="book.saving">');
  a = answers();
  assert.equal(a['book.times'], 'in the code'); assert.equal(a['book.saving'], 'in the code');
});
test('prose, packages and hidden folders do not build a state', ({ put, answers }) => {
  put('flows/book.md', BUILT); put('src/app.js', '');
  for (const f of ['src/README.md', 'src/node_modules/x/a.js', 'src/.cache/a.js', 'src/dist/a.js']) put(f, '"book.times"');
  assert.equal(answers()['book.times'], 'not named in the code');
});
test('a walk counts where the step passed and the page named the state expected', ({ put, answers }) => {
  put('flows/book.md', BUILT); put('src/app.js', '"book.times" "book.saving"');
  put('walks/one/results.json', { steps: [step('book.times'), step('book.saving', 'book.times'), step('book.times', 'book.saving'), { index: 3, status: 'pass' }] });
  put('walks/two/results.json', { steps: [step('book.saving', 'book.saving', 'fail'), step('book.saving', null)] });
  const a = answers('--walk', 'walks');
  assert.equal(a['book.times'], 'walked'); assert.equal(a['book.saving'], 'not walked');
  put('walks/three/results.json', { steps: [step('book.saving')] });
  assert.equal(answers('--walk', 'walks')['book.saving'], 'walked');
  assert.equal(answers('--walk', 'walks/one/results.json')['book.saving'], 'not walked');
});
test('the states table says what is not built, and what no page can name', ({ put, answers }) => {
  put('flows/book.md', flow([['book.times', '**Not built**; today a 404'], ['book.saving', 'Lines today; the tick: **not built**'], ['book.email', 'Not on a page: the email']]));
  put('src/app.js', '');
  let a = answers();
  assert.equal(a['book.times'], 'not built'); assert.equal(a['book.saving'], 'not named in the code'); assert.equal(a['book.email'], 'not on a page');
  put('src/app.js', '"book.times"');
  a = answers();
  assert.equal(a['book.times'], 'marked not built, in the code');
});
test('only the proposal has to be built', ({ put, answers }) => {
  const before = `## Before\n\n${fence}mermaid\nstateDiagram-v2\n    state "today.form" as form\n    [*] --> form\n    form --> [*]\n${fence}\n\n## After\n`;
  put('flows/book.md', BUILT.replace('# Book\n', `# Book\n\n${before}`)); put('src/app.js', '"book.times" "book.saving"');
  assert.deepEqual(answers(), { 'book.times': 'in the code', 'book.saving': 'in the code', unknown: [] });
});
test('a state the page sets and no flow file has is reported with its place', ({ put, answers }) => {
  put('flows/book.md', BUILT);
  put('src/a.js', '\nroot.dataset.flowState = "book.gone";\nel.setAttribute("data-flow-state", \'book.moved\');\nimport "settings.json";');
  put('src/b.tsx', '<main data-flow-state={"book.lost"}><p data-flow-state="book.times">'); put('src/c.js', 's = "<p data-flow-state=\\"book.old\\">"');
  assert.deepEqual(answers().unknown.map((u) => `${u.id} ${u.at}`).sort(), ['book.gone src/a.js:2', 'book.lost src/b.tsx:1', 'book.moved src/a.js:3', 'book.old src/c.js:1']);
  put('src/b.tsx', '<main data-screen="book.lost">'); put('src/a.js', 'root.dataset.screen = "book.gone"'); put('src/c.js', '');
  assert.deepEqual(answers().unknown, []);
  assert.deepEqual(answers('--marker', 'data-screen').unknown.map((u) => u.id).sort(), ['book.gone', 'book.lost']);
});
test('every way a page can write the marker counts, and a selector does not', ({ put, answers }) => {
  put('flows/book.md', BUILT);
  put('src/a.html', '<body\ndata-flow-state=book.gone>'); put('src/b.js', 'h("main", { "data-flow-state": "book.lost" })');
  put('src/c.html', '<p data-flow-state=" book.times ">');
  put('src/d.css', '[data-flow-state="book.saving"] { color: red }\nmain[ data-flow-state=book.old ] {} a[\ndata-flow-state="book.saving"\n] {} [data-flow-state^="book.saving"] {} [data-flow-state~="book.saving"] {}'); put('src/e.js', '$(\'[data-flow-state="book.moved"]\')');
  const a = answers();
  assert.equal(a['book.times'], 'in the code'); assert.equal(a['book.saving'], 'not named in the code');
  assert.deepEqual(a.unknown.map((u) => `${u.id} ${u.at}`).sort(), ['book.gone src/a.html:2', 'book.lost src/b.js:1']);
});
test('a walk is found in a folder the code would skip', ({ put, answers }) => {
  put('flows/book.md', BUILT); put('src/app.js', '"book.times" "book.saving"'); put('walks/build/results.json', { steps: [step('book.times')] });
  assert.equal(answers('--walk', 'walks')['book.times'], 'walked');
});
test('a walk shows a state is built, whatever the code or the table say', ({ put, answers, run }) => {
  put('src/app.js', 'go(`book.${step}`); el.dataset.flowState = "book.set"'); put('w/results.json', { steps: [step('book.times'), step('book.saving'), step('book.gone'), step('book.email'), step('book.set')] });
  put('flows/book.md', flow([['book.times', '`times()`'], ['book.saving', 'Not built'], ['book.email', 'Not on a page']]));
  const a = answers('--walk', 'w');
  assert.equal(a['book.email'], 'walked');
  assert.equal(a['book.times'], 'walked'); assert.equal(a['book.saving'], 'marked not built, in the code');
  assert.deepEqual(a.unknown, [{ id: 'book.set', at: 'src/app.js:1' }, { id: 'book.gone', at: 'a walk' }]);
  assert.match(run('flows', '--source', 'src', '--walk', 'w').stdout, /^! a walk was in book\.gone, which no flow file has$/m);
});
test('a state drawn without an id is a gap, not left out', ({ put, run }) => {
  put('flows/book.md', BUILT.replace('    [*] --> times', '    state "Paying" as paying\n    [*] --> times')); put('src/app.js', '"book.times" "book.saving"');
  const r = run('flows', '--source', 'src', '--check');
  assert.equal(r.status, 1); assert.match(r.stdout, /! without an id: "Paying"/); assert.match(r.stdout, /3 states/);
});
test('the code column is the last one, however many there are', ({ put, answers }) => {
  put('flows/book.md', BUILT.replace('| Code today |', '| Who | Code today |').replace('| --- |', '| --- | --- |').replace('| `times()` |', '| Ada | Not built |').replace('| `save()` |', '| Not built yet, she says | `save()` |'));
  put('src/app.js', '"book.saving"');
  const a = answers();
  assert.equal(a['book.times'], 'not built'); assert.equal(a['book.saving'], 'in the code');
  put('flows/book.md', BUILT.replace('`times()`', 'Not built; today `a || b`').replace('| `save()` |', '|').replace('| a screen |\n', '|\n')); put('src/app.js', '"book.times" "book.saving"');
  assert.equal(answers()['book.times'], 'marked not built, in the code'); assert.equal(answers()['book.saving'], 'in the code');
  put('flows/book.md', '```mermaid\nstateDiagram-v2\n  state "book.times" as t\n  [*] --> t\n```\n\n## States\n\n| ID | Code today |\n| --- | --- |\n| `book.times` | Not built |\n'); put('src/app.js', '');
  assert.equal(answers()['book.times'], 'not built');
});
test('a bar that is code in a middle cell does not push the code column along', ({ put, answers }) => {
  put('flows/book.md', flow([['book.times', 'Not built'], ['book.saving', '`save()`']]).replace(/(\| `book\.times` \|)[^|]*\|/, '$1 today `a || b` |')); put('src/app.js', '"book.saving"');
  const a = answers();
  assert.equal(a['book.times'], 'not built'); assert.equal(a['book.saving'], 'in the code');
});
test('packages, built folders and files that are not text are not code', ({ put, answers }) => {
  put('flows/book.md', BUILT); put('src/app.js', ''); put('src/data.bin', '\0"book.times"');
  for (const d of ['vendor', 'build', 'coverage']) put(`src/${d}/a.js`, '"book.times"');
  assert.equal(answers()['book.times'], 'not named in the code');
});
test('a state only its table row has is known', ({ put, answers }) => {
  put('flows/book.md', flow([['book.times', ''], ['book.saving', ''], ['book.email', '']])); put('src/a.html', '<p data-flow-state="book.email">');
  const a = answers(); assert.deepEqual(a.unknown, []); assert.equal(a['book.email'], 'in the code');
});
test('a large file takes a moment, not minutes', ({ put, run }) => {
  put('flows/book.md', BUILT);
  const keys = Array.from({ length: 50000 }, (_, i) => `"page.key${i}": "some words to translate"`);
  put('src/lines.json', keys.join(',\n')); put('src/one-line.json', `${keys.join(',')}${'x'.repeat(3e6)}`);
  put('src/spaces.html', `<p data-flow-state=${' '.repeat(200000)}x ["${' '.repeat(200000)}`);
  const began = Date.now();
  assert.equal(run('flows', '--source', 'src').status, 0);
  assert.ok(Date.now() - began < 5000, `${Date.now() - began} ms`);
});
test('--check fails on each kind of gap, and only with --check', ({ put, run }) => {
  const check = (...args) => run('flows', '--source', 'src', '--check', ...args).status;
  put('flows/book.md', BUILT); put('src/app.js', '"book.times"');
  assert.equal(run('flows', '--source', 'src').status, 0); assert.equal(check(), 1);
  put('src/app.js', '"book.times" "book.saving"'); assert.equal(check(), 0);
  put('w/results.json', { steps: [step('book.times')] }); assert.equal(check('--walk', 'w'), 1);
  put('w/results.json', { steps: [step('book.times'), step('book.saving')] }); assert.equal(check('--walk', 'w'), 0);
  put('src/b.html', '<p data-flow-state="book.gone">'); assert.equal(check(), 1);
  put('src/b.html', ''); put('flows/book.md', flow([['book.times', 'Not built'], ['book.saving', '']])); assert.equal(check(), 1);
});
test('the report groups the states and says when the code names none', ({ put, run }) => {
  put('flows/book.md', BUILT); put('src/app.js', 'x');
  let out = run('flows', '--source', 'src').stdout;
  assert.match(out, /! not named in the code: book\.times, book\.saving/); assert.match(out, /names no state at all/);
  assert.match(out, /1 flows · 2 states · 2 not named in the code\n$/);
  put('src/app.js', '"book.times"');
  out = run('flows', '--source', 'src').stdout;
  assert.match(out, /^ {4}in the code: book\.times$/m); assert.doesNotMatch(out, /names no state at all/);
  put('src/app.js', 'x'); put('w/results.json', { steps: [step('book.times'), step('book.saving')] });
  assert.doesNotMatch(run('flows', '--source', 'src', '--walk', 'w').stdout, /names no state at all/);
});
test('--flow reports one flow, and the others still count as known', ({ put, run }) => {
  put('flows/book.md', BUILT); put('flows/pay.md', BUILT.replaceAll('book.', 'pay.')); put('src/a.html', '<p data-flow-state="pay.times">');
  const c = JSON.parse(run('flows', '--source', 'src', '--flow', 'book', '--json').stdout);
  assert.deepEqual(c.flows.map((f) => f.id), ['book']); assert.deepEqual(c.unknown, []);
});
test('input that would look like an answer is refused', ({ put, run }) => {
  put('flows/book.md', BUILT); put('src/app.js', 'x'); put('empty/README.md', 'x'); put('w/results.json', '{}'); put('bad/results.json', '{');
  const refused = (re, ...args) => { const r = run(...args); assert.equal(r.status, 2, args.join(' ')); assert.match(r.stderr, re); };
  refused(/^coverage: usage/, 'flows');
  refused(/not found: nowhere/, 'flows', '--source', 'nowhere');
  refused(/no code to read in empty/, 'flows', '--source', 'empty');
  refused(/no results\.json in src/, 'flows', '--source', 'src', '--walk', 'src');
  refused(/not a walk record/, 'flows', '--source', 'src', '--walk', 'w');
  refused(/bad\/results\.json/, 'flows', '--source', 'src', '--walk', 'bad');
  refused(/no flow is called pay/, 'flows', '--source', 'src', '--flow', 'pay');
  refused(/not a marker attribute/, 'flows', '--source', 'src', '--marker', 'state');
});

console.log(failures ? `\n${failures} coverage test(s) failed` : '\nall coverage tests passed');
process.exitCode = failures ? 1 : 0;
