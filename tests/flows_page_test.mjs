// flows_page_test.mjs — flow-diagram/scripts/flows-page.mjs: one Markdown page with
// every flow of a folder (state charts, flow maps, YAML step flows), and its --check.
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
const row = (page, text) => page.split('\n').find((l) => l.startsWith('|') && l.includes(text)) || '';

test('a state chart, a map and a YAML flow make one page, by default at .flowchad/FLOWS.md', () => {
  const dir = project(THREE);
  const r = run(dir);
  assert.equal(r.status, 0, said(r));
  const page = pageOf(dir);
  // a marker line says the command wrote it; then the title, and the folder that was read
  assert.match(page, /^<!-- [^\n]*flows-page\.mjs[^\n]* -->\n# User flows\n/);
  assert.ok(page.includes('(flows/)'), 'the page names the folder it read');
  // one index table, in file-name order
  const rows = page.split('\n').filter((l) => l.startsWith('|'));
  assert.equal(rows.length, 5, rows.join('\n'));
  assert.match(rows[0], /Flow.*Kind.*Value moment/);
  assert.ok(rows[2].includes('New user sets up their first site') && rows[3].includes('Join a room') && rows[4].includes('New user signs up with email'), rows.join('\n'));
  // one section per flow, in the same order
  const heads = page.split('\n').filter((l) => l.startsWith('## '));
  assert.deepEqual(heads, ['## New user sets up their first site', '## Join a room', '## New user signs up with email']);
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

test('a map: its value moment, its measure, its chart word for word', () => {
  const dir = project(THREE);
  run(dir);
  const page = pageOf(dir);
  assert.ok(page.includes(fenced(MAP_CHART)), page);
  const r = row(page, 'New user sets up their first site');
  assert.match(r, /flow map/);
  assert.ok(r.includes("The dashboard shows the first check of the person's own site."), r);
  assert.match(r, /3 screens, 1 decision, 1 wait/, r);
});

test('a YAML flow is listed as steps only, with the command that draws it, and gets no chart', () => {
  const dir = project(THREE);
  run(dir);
  const page = pageOf(dir);
  const r = row(page, 'New user signs up with email');
  assert.match(r, /steps only, no chart yet/, r);
  assert.ok(page.includes('/flow-diagram sign-up --save-map'), page);
  assert.ok(page.includes('`/signup`') && page.includes('P0'), page);
  // only the top-level lines are read
  assert.ok(!page.includes('/signup/nested') && !page.includes('a nested name') && !page.includes('P9'), page);
  assert.equal(page.split('```mermaid').length - 1, 2, 'two charts: the YAML flow gets none');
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
  // the flows that can be read are still there
  assert.ok(page.includes(fenced(STATE_CHART)) && page.includes(fenced(MAP_CHART)));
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
  assert.deepEqual(page.split('\n').filter((l) => l.startsWith('## ')), ['## New user sets up their first site', '## Join a room', '## New user signs up with email']);
  assert.ok(!page.includes('The steps of the first site'), page);
  assert.ok(!page.includes('/flow-diagram first-site --save-map') && !page.includes('/flow-diagram join --save-map'), 'it names a command already run');
  // notes of the same name draw nothing: the steps are still listed
  const notes = project({ 'sign-up.yml': YAML, 'sign-up.md': '# Notes on signing up\n' });
  assert.equal(run(notes).status, 0);
  assert.match(row(pageOf(notes), 'New user signs up with email'), /steps only, no chart yet/);
});

test('a page written into the flows folder is not read back as a flow', () => {
  const dir = project(THREE);
  const out = '.flowchad/flows/FLOWS.md';
  assert.equal(run(dir, '--out', out).status, 0);
  const first = fs.readFileSync(path.join(dir, out), 'utf8');
  const r = run(dir, '--out', out);
  assert.equal(r.status, 0, said(r));
  assert.equal(fs.readFileSync(path.join(dir, out), 'utf8'), first);
  assert.equal(first.split('\n').filter((l) => l.startsWith('## ')).length, 3);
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

test('a quoted value moment in a YAML flow loses its quotes', () => {
  const dir = project({ 'a.yml': `${YAML}value_moment: "The dashboard is shown"\n`, 'b.yml': `${YAML}value_moment: 'Their own data'  # later\n` });
  assert.equal(run(dir).status, 0);
  const page = pageOf(dir);
  assert.ok(page.includes('| The dashboard is shown |') && page.includes('| Their own data |'), page);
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

test('the OpenSEO example: three flows, each chart as its file has it', () => {
  const flows = path.join(ROOT, 'examples/openseo/flows');
  const out = path.join(tmp, 'openseo/FLOWS.md');
  const r = spawnSync('node', [SCRIPT, 'examples/openseo/flows', '--out', out], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, said(r));
  const page = fs.readFileSync(out, 'utf8');
  const files = fs.readdirSync(flows).filter((f) => f.endsWith('.md')).sort();
  assert.equal(page.split('\n').filter((l) => l.startsWith('## ')).length, files.length);
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(flows, f), 'utf8').matchAll(/```mermaid\n[\s\S]*?\n```/g)) assert.ok(page.includes(m[0]), `${f}: a chart is not on the page as written`);
  }
  console.log(page.split('\n').slice(0, 15).map((l) => `     > ${l}`).join('\n'));
});

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
