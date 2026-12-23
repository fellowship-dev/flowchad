// flows_page_test.mjs — flow-diagram/scripts/flows-page.mjs: one Markdown page with
// the flows of a folder that have a chart (state charts, flow maps), the YAML step
// lists in one short list at the end, the value moment made to stand out, and its --check.
// Node built-ins only: node tests/flows_page_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, '.flowchad/skills/flow-diagram/scripts/flows-page.mjs');
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').join('\n     ')}`); }
};

const STATE_CHART = `stateDiagram-v2
    state "join.form<br/>Name and code" as form
    state "join.inside<br/>In the room" as inside
    [*] --> form
    form --> inside : Join
    inside --> [*] : leave`;
const STATE = `# Join a room

- **Value moment:** The person is in the room (\`join.inside\`).

\`\`\`mermaid
${STATE_CHART}
\`\`\`
`;
const MAP_CHART = `flowchart TD
  entry([Pricing page]) --> signup[Sign-up: email only]
  signup --> mail((Wait: confirmation email))
  mail --> site[Which site?]
  site --> connect{Connect or paste?}
  connect -->|connect| dash[Dashboard with first check]:::value
  connect -- paste --> paste[/Paste one value/]
  paste --> dash`;
const MAP = `# New user sets up their first site

- **Value moment:** The dashboard shows the first check of the person's own site.

\`\`\`mermaid
${MAP_CHART}
\`\`\`
`;
const YAML = `# Auto-generated
name: New user signs up with email
url: /signup
priority: P0
steps:
  - action: navigate
    url: /signup/nested
    name: a nested name
    priority: P9
`;
const TWO = `# Book a time

- **Value moment:** The time is booked (\`book.confirmed\`).

## Before

\`\`\`mermaid
stateDiagram-v2
    state "book.account<br/>Make an account" as account
    state "book.confirmed<br/>Booked" as confirmed
    [*] --> account
    account --> confirmed : Book
\`\`\`

## After

\`\`\`mermaid
stateDiagram-v2
    state "book.confirmed<br/>Booked" as confirmed
    [*] --> confirmed
\`\`\`
`;
// flowfile.mjs does not read nested states, and says so.
const BROKEN = `# A flow nobody can read

\`\`\`mermaid
stateDiagram-v2
    state outer {
        [*] --> inner
    }
\`\`\`
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flows-page-'));
let n = 0;
// A project with .flowchad/flows holding these files; the command runs from its root.
const project = (files) => {
  const dir = path.join(tmp, String(n++));
  fs.mkdirSync(path.join(dir, '.flowchad/flows'), { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, '.flowchad/flows', name), text);
  return dir;
};
const run = (cwd, ...args) => spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' });
const pageOf = (dir) => fs.readFileSync(path.join(dir, '.flowchad/FLOWS.md'), 'utf8');
const said = (r) => `exit ${r.status}\n${r.stdout}${r.stderr}`;
const THREE = { 'join.md': STATE, 'first-site.map.md': MAP, 'sign-up.yml': YAML };
const fenced = (chart) => `\`\`\`mermaid\n${chart}\n\`\`\``;
// The one line the page adds to a flowchart that marks its value moment and gives the class no look.
const VALUE_DEF = 'classDef value stroke:#2da44e,stroke-width:4px';
const STYLED_MAP = `${MAP_CHART}\n  ${VALUE_DEF}`;
const GREEN = 'the step with the thick green border is the value moment';
const STEPS_HEAD = '## Step lists with no chart';
const DRAW = '/flow-diagram <id> --save-map';
const times = (page, text) => page.split(text).length - 1;
const heads = (page) => page.split('\n').filter((l) => l.startsWith('## '));
const rows = (page) => page.split('\n').filter((l) => l.startsWith('|'));
// what comes after the heading of the step lists
const stepLists = (page) => page.split(`${STEPS_HEAD}\n`)[1] || '';
const row = (page, text) => page.split('\n').find((l) => l.startsWith('|') && l.includes(text)) || '';

test('a state chart, a map and a YAML flow make one page, by default at .flowchad/FLOWS.md: the charts in the index, the step list at the end', () => {
  const dir = project(THREE);
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  assert.match(r.stdout, /FLOWS\.md · 2 flows, 1 step list with no chart\n$/, said(r));
  const page = pageOf(dir);
  // a marker line says the command wrote it; then the title, and the folder that was read
  assert.match(page, /^<!-- [^\n]*flows-page\.mjs[^\n]* -->\n# User flows\n/);
  assert.ok(page.includes('(flows/)'), 'the page names the folder it read');
  // one index table, in file-name order, of the flows that have a chart
  const table = rows(page);
  assert.equal(table.length, 4, table.join('\n'));
  assert.match(table[0], /Flow.*Kind.*Value moment/);
  assert.ok(table[2].includes('New user sets up their first site') && table[3].includes('Join a room'), table.join('\n'));
  assert.ok(!table.join('\n').includes('New user signs up with email') && !table.join('\n').includes('sign-up'), table.join('\n'));
  // one section per chart, in the same order, then the step lists, once, after every chart
  assert.deepEqual(heads(page), ['## New user sets up their first site', '## Join a room', STEPS_HEAD]);
  assert.ok(page.lastIndexOf('```') < page.indexOf(STEPS_HEAD), 'a chart comes after the step lists');
  console.log(page.split('\n').map((l) => `     > ${l}`).join('\n'));
});

test('a state chart: its value moment, its measure, its chart word for word', () => {
  const dir = project(THREE);
  run(dir);
  const page = pageOf(dir);
  assert.ok(page.includes(fenced(STATE_CHART)), page);
  assert.ok(page.includes('The person is in the room (`join.inside`).'));
  const r = row(page, 'Join a room');
  assert.match(r, /state chart/);
  assert.match(r, /2 states/, r);
});

test('a map: its value moment, its measure, its chart word for word with the one line that makes the value moment stand out', () => {
  const dir = project(THREE);
  run(dir);
  const page = pageOf(dir);
  assert.ok(page.includes(fenced(STYLED_MAP)), page);
  assert.equal(times(page, 'classDef'), 1, page);
  const r = row(page, 'New user sets up their first site');
  assert.match(r, /flow map/);
  assert.ok(r.includes("The dashboard shows the first check of the person's own site."), r);
  assert.match(r, /3 screens, 1 decision, 1 wait \|$/, r);
  // the page says how the value moment is marked, once, between the index and the first flow
  assert.equal(times(page, GREEN), 1, page);
  assert.ok(page.indexOf(GREEN) > page.indexOf(r) && page.indexOf(GREEN) < page.indexOf('## '), page);
  // the flow file is as it was
  assert.equal(fs.readFileSync(path.join(dir, '.flowchad/flows/first-site.map.md'), 'utf8'), MAP);
});

test('the value line is added once per chart that needs it: not when the chart styles the class itself, has no value node, or is a state chart', () => {
  const own = MAP.replace(MAP_CHART, `${MAP_CHART}\n  classDef value fill:#fff`);
  const shared = MAP.replace(MAP_CHART, `${MAP_CHART}\n  classDef wait,value stroke-width:2px`);
  const byClass = MAP.replace(':::value', '').replace(MAP_CHART.replace(':::value', ''), `${MAP_CHART.replace(':::value', '')}\n  class dash value`);
  const none = MAP.replace(':::value', '');
  const state = STATE.replace('inside --> [*] : leave', 'inside --> [*] : leave\n    class inside value');
  for (const [name, text, adds] of [['own', own, 0], ['shared', shared, 0], ['by class', byClass, 1], ['none', none, 0], ['state', state, 0]]) {
    const dir = project({ 'a.map.md': text });
    if (name === 'state') { fs.rmSync(path.join(dir, '.flowchad/flows/a.map.md')); fs.writeFileSync(path.join(dir, '.flowchad/flows/a.md'), text); }
    const r = run(dir);
    assert.equal(r.status, 0, `${name}: ${said(r)}`);
    const page = pageOf(dir);
    assert.equal(times(page, VALUE_DEF), adds, `${name}\n${page}`);
    assert.equal(times(page, GREEN), adds, `${name}\n${page}`);
    // but for that line, the chart is the file's
    const chart = text.match(/```mermaid\n([\s\S]*?)\n```/)[1];
    assert.ok(page.includes(fenced(adds ? `${chart}\n  ${VALUE_DEF}` : chart)), `${name}\n${page}`);
  }
  // two maps that need it: one line in each chart, and the page says how it is marked once
  const two = project({ 'a.map.md': MAP, 'b.map.md': MAP });
  run(two);
  assert.equal(times(pageOf(two), VALUE_DEF), 2);
  assert.equal(times(pageOf(two), GREEN), 1);
});

test('a map with more than one node marked value says so in its index row and on its own line', () => {
  const many = MAP.replace('paste[/Paste one value/]', 'paste[/Paste one value/]:::value');
  const dir = project({ 'first-site.map.md': many, 'join.md': STATE });
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  const page = pageOf(dir);
  const told = '2 steps marked as the value moment; measured to the nearest, “Dashboard with first check”';
  assert.ok(row(page, 'New user sets up their first site').includes(told), page);
  assert.equal(times(page, told), 2, page);
  assert.ok(page.split('\n').some((l) => l.startsWith('Flow map · ') && l.includes(told)), page);
  // one value node: not a word of it
  const one = project(THREE);
  run(one);
  assert.ok(!pageOf(one).includes('marked as the value moment'));
});

test('YAML flows are one list at the end: a name linked to its file, the command once, no row, no section, no chart', () => {
  const dir = project({ ...THREE, 'health.yml': 'steps:\n  - action: navigate\n', 'odd.yaml': 'name: A [new] thing\n' });
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  assert.match(r.stdout, /2 flows, 3 step lists with no chart\n$/, said(r));
  const page = pageOf(dir);
  assert.equal(rows(page).length, 4, 'a step list has a row in the index');
  assert.deepEqual(heads(page), ['## New user sets up their first site', '## Join a room', STEPS_HEAD]);
  // the bullets, in file-name order, are the end of the page; a file with no name goes by its id
  const list = stepLists(page).split('\n').filter((l) => l.startsWith('- '));
  assert.deepEqual(list, ['- [`health`](flows/health.yml)', '- [A \\[new\\] thing](flows/odd.yaml) (`odd`)', '- [New user signs up with email](flows/sign-up.yml) (`sign-up`)']);
  assert.ok(page.endsWith(`${list[2]}\n`), page);
  for (const name of ['New user signs up with email', 'health.yml', 'odd.yaml']) assert.equal(times(page, name), 1, `${name}\n${page}`);
  // how to draw one is said once, with the word that some of these can stay as they are
  assert.equal(times(page, DRAW), 1, page);
  assert.equal(times(page, '--save-map'), 1, page);
  assert.match(stepLists(page), /can stay as it is/);
  // the top of the page says where they are
  assert.ok(page.split(STEPS_HEAD)[0].includes('(#step-lists-with-no-chart)') && page.includes('<a id="step-lists-with-no-chart"></a>'), page);
  // only the top-level name is read, and nothing else of the file is on the page
  assert.ok(!page.includes('/signup') && !page.includes('a nested name') && !page.includes('P0') && !page.includes('P9') && !page.includes('steps only'), page);
  assert.equal(times(page, '```mermaid'), 2, 'two charts: a YAML flow gets none');
});

test('a folder of charts only has no list of step lists, and a folder of step lists only has no index', () => {
  const charts = project({ 'join.md': STATE, 'first-site.map.md': MAP });
  assert.match(run(charts).stdout, /· 2 flows\n$/);
  assert.ok(!pageOf(charts).includes('Step lists') && !pageOf(charts).includes('step-lists') && !pageOf(charts).includes('--save-map'), pageOf(charts));
  const lists = project({ 'sign-up.yml': YAML });
  const r = run(lists);
  assert.equal(r.status, 0, said(r));
  assert.match(r.stdout, /· 0 flows, 1 step list with no chart\n$/);
  assert.equal(rows(pageOf(lists)).length, 0, pageOf(lists));
  assert.deepEqual(heads(pageOf(lists)), [STEPS_HEAD]);
  assert.equal(run(lists, '--check').status, 0);
});

test('a file with a chart before and a chart after shows both', () => {
  const dir = project({ 'book.md': TWO });
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  const page = pageOf(dir);
  assert.equal(page.split('```mermaid').length - 1, 2);
  assert.ok(page.indexOf('### Before') > 0 && page.indexOf('### Before') < page.indexOf('### After'), page);
  assert.match(row(page, 'Book a time'), /1 state\b/, 'the index gives the measure of the chart to build');
});

test('notes without a chart are left out', () => {
  const dir = project({ ...THREE, 'README.md': '# Notes\n\nNothing drawn here.\n' });
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  assert.ok(!pageOf(dir).includes('Notes'));
});

test('two runs on the same flows write the same bytes, with no date on the page', () => {
  const dir = project(THREE);
  run(dir);
  const first = pageOf(dir);
  fs.rmSync(path.join(dir, '.flowchad/FLOWS.md'));
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  assert.equal(pageOf(dir), first);
  assert.doesNotMatch(first, /\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/);
  // the same flows in another place: the same page
  const other = project(THREE);
  run(other);
  assert.equal(pageOf(other), first);
  // the step lists and the added line are on that page
  assert.ok(first.includes(STEPS_HEAD) && first.includes(VALUE_DEF));
});

test('a folder and --out: the page goes where it is told and links back to the flow files', () => {
  const dir = project({});
  const flows = path.join(dir, 'design/flows');
  fs.mkdirSync(flows, { recursive: true });
  fs.writeFileSync(path.join(flows, 'join.md'), STATE);
  const r = run(dir, 'design/flows', '--out', 'docs/all/FLOWS.md');
  assert.equal(r.status, 0, said(r));
  assert.ok(!fs.existsSync(path.join(dir, '.flowchad/FLOWS.md')));
  const page = fs.readFileSync(path.join(dir, 'docs/all/FLOWS.md'), 'utf8');
  assert.ok(page.includes('(../../design/flows/join.md)'), page);
});

test('--check passes on a fresh page and writes nothing', () => {
  const dir = project(THREE);
  run(dir);
  const file = path.join(dir, '.flowchad/FLOWS.md');
  const before = fs.statSync(file).mtimeMs;
  const r = run(dir, '--check');
  assert.equal(r.status, 0, said(r));
  assert.match(r.stdout, /up to date · 2 flows, 1 step list with no chart\n$/, said(r));
  assert.equal(fs.statSync(file).mtimeMs, before);
});

test('--check fails after a flow file changes, says the page is out of date, and leaves it alone', () => {
  const dir = project(THREE);
  run(dir);
  const page = pageOf(dir);
  fs.writeFileSync(path.join(dir, '.flowchad/flows/join.md'), STATE.replace('form --> inside : Join', 'form --> inside : Come in'));
  const r = run(dir, '--check');
  assert.equal(r.status, 1, said(r));
  const lines = (r.stdout + r.stderr).trim().split('\n');
  assert.equal(lines.length, 1, said(r));
  assert.match(lines[0], /FLOWS\.md.*out of date/);
  assert.equal(pageOf(dir), page);
  // so is a change to a step list's name, and a new step list
  for (const [name, text] of [['sign-up.yml', YAML.replace('signs up with email', 'signs up')], ['later.yml', YAML]]) {
    const lists = project(THREE);
    run(lists);
    fs.writeFileSync(path.join(lists, '.flowchad/flows', name), text);
    assert.equal(run(lists, '--check').status, 1, name);
  }
  // a new flow file is a change too
  const more = project(THREE);
  run(more);
  fs.writeFileSync(path.join(more, '.flowchad/flows/book.md'), TWO);
  assert.equal(run(more, '--check').status, 1);
  // writing it again makes the check pass
  assert.equal(run(more).status, 0);
  assert.equal(run(more, '--check').status, 0);
});

test('--check fails when the page is missing, says so, and does not write it', () => {
  const dir = project(THREE);
  const r = run(dir, '--check');
  assert.equal(r.status, 1, said(r));
  const lines = (r.stdout + r.stderr).trim().split('\n');
  assert.equal(lines.length, 1, said(r));
  assert.match(lines[0], /FLOWS\.md.*missing/);
  assert.ok(!fs.existsSync(path.join(dir, '.flowchad/FLOWS.md')));
});

test('a flow that cannot be read is on the page with the parser\'s message, and the command fails', () => {
  const dir = project({ ...THREE, 'broken.md': BROKEN });
  const r = run(dir);
  assert.equal(r.status, 1, said(r));
  assert.match(r.stderr, /broken\.md/);
  const page = pageOf(dir);
  assert.match(row(page, 'broken.md'), /could not be read/);
  assert.ok(page.includes('nested and parallel states are not read'), page);
  // it is in the index and has its section before the step lists, not among them
  assert.ok(page.indexOf('## broken.md') > 0 && page.indexOf('## broken.md') < page.indexOf(STEPS_HEAD), page);
  assert.ok(!stepLists(page).includes('broken'), page);
  // the flows that can be read are still there
  assert.ok(page.includes(fenced(STATE_CHART)) && page.includes(fenced(STYLED_MAP)));
  // and the check keeps failing while it is broken, though the page is fresh
  assert.equal(run(dir, '--check').status, 1);
});

test('bad input exits 2: no such folder, a folder with no flows, an unknown option', () => {
  const none = fs.mkdtempSync(path.join(tmp, 'none-'));
  for (const [dir, args, says] of [
    [none, [], /not found/],
    [project({}), [], /no flow/],
    [project(THREE), ['--chekc'], /unknown option/],
    [project(THREE), ['--out'], /needs a value/],
  ]) {
    const r = run(dir, ...args);
    assert.equal(r.status, 2, said(r));
    assert.match(r.stderr, says);
    assert.ok(!fs.existsSync(path.join(dir, '.flowchad/FLOWS.md')));
  }
});

test('a YAML flow whose map or state chart is drawn is one flow, not two', () => {
  const dir = project({ ...THREE, 'first-site.yml': YAML.replace('New user signs up with email', 'The steps of the first site'), 'join.yaml': YAML });
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  const page = pageOf(dir);
  assert.deepEqual(heads(page), ['## New user sets up their first site', '## Join a room', STEPS_HEAD]);
  assert.ok(!page.includes('The steps of the first site'), page);
  assert.deepEqual(stepLists(page).split('\n').filter((l) => l.startsWith('- ')), ['- [New user signs up with email](flows/sign-up.yml) (`sign-up`)'], 'a flow whose chart is drawn is listed as a step list');
  // notes of the same name draw nothing: the steps are still listed
  const notes = project({ 'sign-up.yml': YAML, 'sign-up.md': '# Notes on signing up\n' });
  assert.equal(run(notes).status, 0);
  assert.ok(stepLists(pageOf(notes)).includes('- [New user signs up with email](flows/sign-up.yml)'), pageOf(notes));
});

test('a chart file that cannot be read does not hide the step list of the same name', () => {
  const dir = project({ 'sign-up.md': BROKEN, 'sign-up.yml': YAML, 'gone.yml': YAML });
  fs.rmSync(path.join(dir, '.flowchad/flows/gone.yml'));
  fs.symlinkSync(path.join(dir, 'nowhere.yml'), path.join(dir, '.flowchad/flows/gone.yml'));
  const r = run(dir);
  assert.equal(r.status, 1, said(r));
  const page = pageOf(dir);
  assert.match(row(page, 'sign-up.md'), /could not be read/);
  assert.ok(stepLists(page).includes('- [New user signs up with email](flows/sign-up.yml) (`sign-up`)'), page);
  // a step list that cannot be read is at the top with the reason, not in the list at the end
  assert.match(row(page, 'gone.yml'), /could not be read/);
  assert.ok(!stepLists(page).includes('gone'), page);
});

test('a page written into the flows folder is not read back as a flow', () => {
  const dir = project(THREE);
  const out = '.flowchad/flows/FLOWS.md';
  assert.equal(run(dir, '--out', out).status, 0);
  const first = fs.readFileSync(path.join(dir, out), 'utf8');
  const r = run(dir, '--out', out);
  assert.equal(r.status, 0, said(r));
  assert.equal(fs.readFileSync(path.join(dir, out), 'utf8'), first);
  assert.deepEqual(heads(first), ['## New user sets up their first site', '## Join a room', STEPS_HEAD]);
  assert.equal(run(dir, '--out', out, '--check').status, 0);
});

test('flow files with Windows line endings give the same page', () => {
  const dir = project(THREE);
  run(dir);
  const crlf = project(Object.fromEntries(Object.entries(THREE).map(([f, t]) => [f, t.replace(/\n/g, '\r\n')])));
  const r = run(crlf);
  assert.equal(r.status, 0, said(r));
  assert.ok(!pageOf(crlf).includes('\r'), 'a carriage return is on the page');
  assert.equal(pageOf(crlf), pageOf(dir));
});

test('a file the system cannot open is named by its place in the flows folder, not by a full path', () => {
  const dir = project(THREE);
  fs.symlinkSync(path.join(dir, 'nowhere.md'), path.join(dir, '.flowchad/flows/gone.md'));
  for (const folder of ['.flowchad/flows', path.join(dir, '.flowchad/flows')]) {
    const r = run(dir, folder);
    assert.equal(r.status, 1, said(r));
    const page = pageOf(dir);
    assert.match(row(page, 'gone.md'), /could not be read/);
    assert.match(page, /ENOENT[^\n]*'gone\.md'/);
    assert.ok(!page.includes(tmp) && !page.includes(fs.realpathSync(tmp)) && !page.includes(".flowchad/flows/gone.md'"), page);
  }
});

test('a quoted name in a YAML flow loses its quotes and keeps a # inside them; a comment after the value is dropped', () => {
  const named = (name) => YAML.replace('name: New user signs up with email', `name: ${name}`);
  const dir = project({ 'a.yml': named('"Fixes issue #12"'), 'b.yml': named("'Their own data'  # later"), 'c.yml': named('Checks the cart # nightly'), 'd.yml': named('"Tab #2 opens" # see the note') });
  assert.equal(run(dir).status, 0);
  assert.deepEqual(stepLists(pageOf(dir)).split('\n').filter((l) => l.startsWith('- ')), [
    '- [Fixes issue #12](flows/a.yml) (`a`)', '- [Their own data](flows/b.yml) (`b`)', '- [Checks the cart](flows/c.yml) (`c`)', '- [Tab #2 opens](flows/d.yml) (`d`)']);
});

test('a page this command did not write is not overwritten, unless --force', () => {
  const dir = project(THREE);
  const file = path.join(dir, '.flowchad/FLOWS.md');
  const mine = '# Our flows, written by hand\n';
  fs.writeFileSync(file, mine);
  const r = run(dir);
  assert.equal(r.status, 2, said(r));
  assert.equal((r.stdout + r.stderr).trim().split('\n').length, 1, said(r));
  assert.match(r.stderr, /FLOWS\.md.*--force/);
  assert.equal(fs.readFileSync(file, 'utf8'), mine);
  const forced = run(dir, '--force');
  assert.equal(forced.status, 0, said(forced));
  assert.match(pageOf(dir), /\n# User flows\n/);
  // its own page it writes again without being asked
  assert.equal(run(dir).status, 0);
});

test('an empty file at --out was not written by this command either: it is kept, unless --force', () => {
  const dir = project(THREE);
  const file = path.join(dir, '.flowchad/FLOWS.md');
  fs.writeFileSync(file, '');
  const r = run(dir);
  assert.equal(r.status, 2, said(r));
  assert.match(r.stderr, /FLOWS\.md.*--force/);
  assert.equal(fs.readFileSync(file, 'utf8'), '');
  assert.equal(run(dir, '--check').status, 1, 'an empty page is out of date');
  assert.equal(fs.readFileSync(file, 'utf8'), '');
  assert.equal(run(dir, '--force').status, 0);
  assert.match(pageOf(dir), /\n# User flows\n/);
});

test('the OpenSEO example: three flows, each chart as its file has it', () => {
  const flows = path.join(ROOT, 'examples/openseo/flows');
  const out = path.join(tmp, 'openseo/FLOWS.md');
  const r = spawnSync('node', [SCRIPT, 'examples/openseo/flows', '--out', out], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, said(r));
  const page = fs.readFileSync(out, 'utf8');
  const files = fs.readdirSync(flows).filter((f) => f.endsWith('.md')).sort();
  assert.equal(heads(page).length, files.length);
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(flows, f), 'utf8').matchAll(/```mermaid\n[\s\S]*?\n```/g)) assert.ok(page.includes(m[0]), `${f}: a chart is not on the page as written`);
  }
  console.log(page.split('\n').slice(0, 15).map((l) => `     > ${l}`).join('\n'));
});

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
