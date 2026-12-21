// usage_test.mjs — flow-usage: both providers' exports give the same funnel,
// the worst state, the undeclared moves, walks left out, and no personal data
// in the snapshot. Synthetic exports in tests/usage/. Node built-ins only:
// node tests/usage_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseFlowFile, scoreFlows, proposal } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
import { WALK_MARK, markUserAgent } from '../.flowchad/skills/flow-walk/scripts/browser.mjs';
import { readExport, firstElement, isWalk, ExportError } from '../.flowchad/skills/flow-usage/scripts/providers.mjs';
import { usage, pagePattern, assertNoPersonalData, UsageError } from '../.flowchad/skills/flow-usage/scripts/usage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'tests/usage');
const SCRIPT = path.join(ROOT, '.flowchad/skills/flow-usage/scripts/usage.mjs');
const FLOWFILE = path.join(ROOT, '.flowchad/skills/flow-walk/scripts/flowfile.mjs');
const DOCTOR = path.join(ROOT, '.flowchad/skills/flow-walk/scripts/doctor.mjs');
const EXPORTS = { posthog: 'posthog-query.json', mixpanel: 'mixpanel-export.ndjson' };
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

const flowText = fs.readFileSync(path.join(DIR, 'join-room.md'), 'utf8');
const flow = parseFlowFile(flowText, 'join-room');
const chart = proposal(flow.charts);
const read = (provider) => readExport(provider, fs.readFileSync(path.join(DIR, EXPORTS[provider]), 'utf8'));
const run = (provider) => usage(flow, chart, read(provider), { provider });
const edge = (s, from, to) => s.edges.find((e) => e.from === from && e.to === to);
// people with emails and raw ids in the exports; none may reach a snapshot
const PERSONAL = ['ana.perez@example.com', 'bruno.diaz@example.com', 'anon-7f3a9c01', 'walker-0000001', '203.0.113.7'];

for (const provider of Object.keys(EXPORTS)) {
  test(`${provider}: conversion on each declared edge`, () => {
    const s = run(provider);
    assert.equal(s.people, 15);
    assert.deepEqual([edge(s, '[start]', 'join.invite').people, edge(s, '[start]', 'join.invite').rate], [15, 1]);
    assert.deepEqual([edge(s, 'join.invite', 'join.name').people, edge(s, 'join.invite', 'join.name').rate], [10, 0.667]);
    assert.deepEqual([edge(s, 'join.name', 'join.room').people, edge(s, 'join.name', 'join.room').rate], [6, 0.6]);
    assert.deepEqual([edge(s, 'join.invite', 'join.full').people, edge(s, 'join.invite', 'join.full').rate], [1, 0.067]);
    assert.equal(edge(s, 'join.room', '[end]').people, 8);
    assert.equal(edge(s, 'join.full', '[end]').people, 1);
    assert.deepEqual(s.states.map((x) => [x.id, x.reached]), [['join.invite', 15], ['join.name', 10], ['join.room', 8], ['join.full', 1]]);
    assert.deepEqual(s.value, { states: ['join.room'], people: 8, rate: 0.533 });
  });

  test(`${provider}: the worst state is where most people stop before an end`, () => {
    const s = run(provider);
    assert.deepEqual(s.worst, { id: 'join.name', stopped: 4, rate: 0.4 });
    assert.equal(s.states.find((x) => x.id === 'join.invite').stopped, 2);
    assert.equal(s.states.find((x) => x.id === 'join.room').stopped, 0, 'an end is not a stop');
  });

  test(`${provider}: moves people made that the chart does not declare`, () => {
    assert.deepEqual(run(provider).undeclared, [{ from: 'join.invite', to: 'join.room', people: 2, rate: 0.133 }]);
  });

  test(`${provider}: a Flowchad walk is left out, and a rage click counts against its state`, () => {
    const s = run(provider);
    assert.equal(s.walks_left_out, 1);
    assert.deepEqual(s.states.find((x) => x.id === 'join.name').frustration, { rage: 1, dead: 0, error: 0 });
    assert.deepEqual(s.unmatched, []);
  });
}

test('both providers give the same snapshot', () => {
  const strip = ({ provider, events_read, ...rest }) => rest;
  assert.deepEqual(strip(run('posthog')), strip(run('mixpanel')));
});

test('the command writes JSON and Markdown with counts and no personal data', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-usage-'));
  for (const provider of Object.keys(EXPORTS)) {
    const out = path.join(tmp, provider);
    const r = spawnSync(process.execPath, [SCRIPT, 'join-room', '--flows', DIR, '--export', path.join(DIR, EXPORTS[provider]),
      '--provider', provider, '--out', out, '--config', path.join(tmp, 'none.yml')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const files = fs.readdirSync(out).sort();
    assert.equal(files.length, 2);
    assert.match(files[0], /^\d{4}-\d{2}-\d{2}-join-room\.json$/);
    const text = files.map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
    for (const leak of PERSONAL) assert.ok(!text.includes(leak), `${leak} is in the ${provider} snapshot`);
    assert.ok(!text.includes('/i/abc'), 'a visited path is in the snapshot');
    assert.match(text, /invite --> name : Join · 67% \(10\)/);
    assert.match(text, /class name worst/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, files[0]), 'utf8')).people, 15);
  }
});

test('the guard refuses a snapshot with a person id, an email or an address', () => {
  const events = read('posthog');
  assert.throws(() => assertNoPersonalData('{"who":"anon-7f3a9c05"}', events), UsageError);
  assert.throws(() => assertNoPersonalData('reach someone@example.org', events), /email/);
  assert.throws(() => assertNoPersonalData('from 10.1.2.3', events), /IP/);
  assert.doesNotThrow(() => assertNoPersonalData(JSON.stringify(run('posthog')), events));
});

test('the command exits 2 without a provider, or on an unreadable export', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-usage-'));
  const base = [SCRIPT, 'join-room', '--flows', DIR, '--out', tmp, '--config', path.join(tmp, 'none.yml')];
  assert.equal(spawnSync(process.execPath, [...base, '--export', path.join(DIR, EXPORTS.posthog)], { encoding: 'utf8' }).status, 2);
  const bad = path.join(tmp, 'bad.ndjson'); fs.writeFileSync(bad, '{"event":\n');
  assert.equal(spawnSync(process.execPath, [...base, '--export', bad, '--provider', 'mixpanel'], { encoding: 'utf8' }).status, 2);
  assert.throws(() => readExport('amplitude', '[]'), ExportError);
});

test('a provider is read from analytics.provider in the config', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-usage-'));
  const cfg = path.join(tmp, 'config.yml');
  fs.writeFileSync(cfg, `flow_files: ${DIR}\nanalytics:\n  provider: mixpanel\n`);
  const r = spawnSync(process.execPath, [SCRIPT, 'join-room', '--export', path.join(DIR, EXPORTS.mixpanel), '--config', cfg, '--out', tmp, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).provider, 'mixpanel');
});

test('a leak in the snapshot makes the command exit 2 and write nothing', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-usage-'));
  const flows = path.join(tmp, 'flows'); fs.mkdirSync(flows);
  fs.writeFileSync(path.join(flows, 'join-room.md'), flowText.replace('Pick a name', 'Pick a name, or write to help@example.org'));
  const out = path.join(tmp, 'out');
  const r = spawnSync(process.execPath, [SCRIPT, 'join-room', '--flows', flows, '--export', path.join(DIR, EXPORTS.posthog),
    '--provider', 'posthog', '--out', out, '--config', path.join(tmp, 'none.yml')], { encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /refused to write: an email/);
  assert.ok(!fs.existsSync(out) || fs.readdirSync(out).length === 0, 'a snapshot was written');
});

test('doctor --save posthog=yes is the provider flow-usage reads', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-usage-'));
  const cfg = path.join(tmp, '.flowchad', 'config.yml');
  fs.mkdirSync(path.dirname(cfg));
  fs.writeFileSync(cfg, `name: demo\nflow_files: ${DIR}\n`);
  const saved = spawnSync(process.execPath, [DOCTOR, '--repo', tmp, '--save', 'posthog=yes'], { encoding: 'utf8' });
  assert.equal(saved.status, 0, saved.stderr);
  const r = spawnSync(process.execPath, [SCRIPT, 'join-room', '--export', path.join(DIR, EXPORTS.posthog), '--config', cfg,
    '--out', path.join(tmp, 'out'), '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).provider, 'posthog');
  assert.equal(JSON.parse(r.stdout).people, 15);
});

test('walks carry the mark in their user agent, once', () => {
  const ua = 'Mozilla/5.0 Chrome/131.0';
  assert.equal(markUserAgent(ua), `${ua} ${WALK_MARK}`);
  assert.equal(markUserAgent(markUserAgent(ua)), `${ua} ${WALK_MARK}`);
  assert.equal(isWalk({ $raw_user_agent: markUserAgent(ua) }), true);
  assert.equal(isWalk({ flowchad_walk: true }), true);
  assert.equal(isWalk({ $raw_user_agent: ua }), false);
});

test('page patterns and the clicked element', () => {
  assert.ok(pagePattern('/i/*').test('/i/abc'));
  assert.ok(pagePattern('/i/*').test('/i/abc/'));
  assert.ok(!pagePattern('/i/*').test('/i/abc/full'));
  assert.ok(pagePattern('/docs/**').test('/docs/a/b'));
  assert.ok(!pagePattern('/a.b').test('/aXb'));
  assert.deepEqual(firstElement('button.x:attr_id="go"nth-child="1"text="Say \\"hi\\"";div:nth-child="2"'),
    { attr_id: 'go', 'nth-child': '1', text: 'Say "hi"' });
  // a Tailwind class holds a colon; the attributes start at the colon before key=
  assert.deepEqual(firstElement('button.md:px-4.hover:bg-blue-600:attr_id="join-button"text="Join";div'),
    { attr_id: 'join-button', text: 'Join' });
  assert.deepEqual(firstElement('button.md:px-4;div:attr_id="outer"'), {}, 'attributes of the parent are not the button\'s');
});

test('flowfile --check reads a Matches table, and a flow without one', () => {
  assert.deepEqual(flow.matches, [
    { id: 'join.invite', kind: 'page', value: '/i/*' },
    { id: 'join.name', kind: 'click', value: 'Join' },
    { id: 'join.full', kind: 'page', value: '/i/*/full' },
  ]);
  const ok = spawnSync(process.execPath, [FLOWFILE, path.join(DIR, 'join-room.md'), '--check'], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const without = flowText.replace(/## Matches[\s\S]*$/, '');
  assert.deepEqual(scoreFlows([parseFlowFile(without, 'join-room')])[0].problems, []);
});

test('flowfile --check fails on a match it cannot read, to a missing state, or twice', () => {
  const problems = (rows) => scoreFlows([parseFlowFile(flowText.replace(/(## Matches[\s\S]*?\| --- \| --- \|\n)/, `$1${rows}\n`), 'join-room')])[0]
    .problems.filter((p) => p.kind === 'match').map((p) => p.text);
  assert.match(problems('| `join.room` | hover `x` |').join(), /cannot read the match row/);
  assert.match(problems('| `join.lobby` | page `/l` |').join(), /join\.lobby, which no flow file has/);
  assert.match(problems('| `join.invite` | page `/x` |').join(), /join\.invite has two matches/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-usage-'));
  const file = path.join(tmp, 'join-room.md');
  fs.writeFileSync(file, flowText.replace(/(## Matches[\s\S]*?\| --- \| --- \|\n)/, '$1| `join.lobby` | page `/l` |\n'));
  assert.equal(spawnSync(process.execPath, [FLOWFILE, file, '--check'], { encoding: 'utf8' }).status, 1);
});

test('an event named <state>.<verb> matches without a row; another flow\'s does not', () => {
  const ev = (name) => ({ person: 'anon-0000001', time: 1, kind: 'event', name, path: null, text: null, id: null, walk: false });
  const s = usage(flow, chart, [ev('join.invite.opened'), ev('join.name.typed'), ev('other.room.entered'), ev('join.room')], {});
  assert.equal(s.events_matched, 2);
  assert.deepEqual(s.states.filter((x) => x.reached).map((x) => x.id), ['join.invite', 'join.name']);
});

console.log(failures ? `\n${failures} usage test(s) failed` : '\nall usage tests passed');
process.exitCode = failures ? 1 : 0;
