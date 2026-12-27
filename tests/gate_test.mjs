// gate_test.mjs — flow-gate/scripts/gate.mjs against the shipped rules.
// Node built-ins only: node tests/gate_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluate as evaluateRaw, loadRules, parseThreshold, flowMeasures, renderMarkdown, writeRecord, redact, redactUrl, parseConfig, gateOptionsFromConfig, InputError } from '../.flowchad/skills/flow-gate/scripts/gate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = path.join(ROOT, '.flowchad/skills/flow-walk/rules');
const GATE = path.join(ROOT, '.flowchad/skills/flow-gate/scripts/gate.mjs');
const rules = loadRules([RULES]);
// Most tests gate a walk of www.example.com for a tester who opens the same address.
const TARGET = { target: 'https://www.example.com' };
const evaluate = (w, r, o = {}) => evaluateRaw(w, r, { ...TARGET, ...o });
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').join('\n     ')}`); }
};

const BLOCKERS_STEP_FLOW = [...rules.values()].filter((r) => r.severity === 'blocker' && !r.retired && r.applies.some((a) => a === 'step' || a === 'flow')).map((r) => r.id);

// A clean three-step walk: every blocker judged, measures within thresholds.
function walk(over = {}) {
  const step = (index, extra = {}) => ({
    index, action: 'navigate', status: 'pass', screen: `/s${index}`,
    measures: {
      words: 40, decisions: 1, fields: 1, clicks: 1, non_task_elements: 0,
      scroll_before_primary_vh: { 1440: 0, 375: 0 }, horizontal_overflow_px: { 1440: 0, 375: 0 },
      wait_ms: 500, wait_feedback: false, dead_end: false, revisit: false,
      access_critical: { 1440: 0, 375: 0 }, access_serious: { 1440: 0, 375: 0 },
    },
    ...extra,
  });
  return {
    flow: 'new-user-sets-up', name: 'New user sets up', kind: 'screens',
    value_moment: 'The dashboard shows the first check',
    timestamp: '2026-11-15T16:00:00-03:00',
    config: { url: 'https://www.example.com' }, surface: { mode: 'read-only-live', commit: 'abc1234' },
    goal_reached: true, counts: { time_to_first_value_ms: 42000 },
    steps: [step(1), step(2), step(3, { first_value: true })],
    rule_results: BLOCKERS_STEP_FLOW.map((id) => ({ id, result: 'pass' })),
    ...over,
  };
}

test('rules load: 46 active rules, blockers include FOLD-01, DEC-02 and ACC-01', () => {
  assert.equal([...rules.values()].filter((r) => !r.retired).length, 46);
  assert.ok(BLOCKERS_STEP_FLOW.includes('FOLD-01') && BLOCKERS_STEP_FLOW.includes('DEC-02') && BLOCKERS_STEP_FLOW.includes('ACC-01'));
  assert.equal(rules.get('ACC-02').severity, 'should-fix');
});

// Accessibility checker counts (flow-walk/scripts/a11y.mjs): only critical
// violations fail the gate; serious ones are known rough edges; moderate and
// minor have no rule and stay in the step's evidence.
const without = (ids) => BLOCKERS_STEP_FLOW.filter((id) => !ids.includes(id)).map((id) => ({ id, result: 'pass' }));
test('a critical accessibility violation at one width fails ACC-01, even when the walker passed it', () => {
  const w = walk(); w.steps[1].measures.access_critical = { 1440: 0, 375: 2 };
  const r = evaluate(w, rules);
  assert.equal(r.status, 'FAIL');
  const f = r.failed_blockers.find((b) => b.id === 'ACC-01');
  assert.ok(f, 'ACC-01 failed'); assert.equal(f.evidence[0].step, 2); assert.equal(f.evidence[0].width, '375');
  assert.match(f.evidence[0].observed, /access_critical = 2/);
});
test('serious accessibility violations are a rough edge, not a failure', () => {
  const w = walk(); w.steps[0].measures.access_serious = { 1440: 3, 375: 3 };
  const r = evaluate(w, rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
  assert.ok(r.rough_edges.some((e) => e.id === 'ACC-02'));
});
test('ACC-01 is judged by the measure alone when every step was checked', () => {
  const r = evaluate(walk({ rule_results: without(['ACC-01']) }), rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
});
test('a step the checker could not run on: ACC-01 not evaluated, a residual risk, never a gap or a pass', () => {
  const w = walk({ rule_results: without(['ACC-01']) });
  delete w.steps[2].measures.access_critical; delete w.steps[2].measures.access_serious;
  w.steps[2].accessibility = { checker: 'axe-core 4.14.1', errors: { 1440: 'checker could not be loaded into the page' } };
  const r = evaluate(w, rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
  assert.ok(!r.not_judged.some((x) => x.id === 'ACC-01'));
  const ne = r.not_evaluated.find((x) => x.id === 'ACC-01');
  assert.ok(ne, JSON.stringify(r.not_evaluated)); assert.match(ne.reason, /could not run on step 3/);
  assert.match(renderMarkdown(r), /### Not evaluated \(residual risk\)[\s\S]*ACC-01[\s\S]*could not run on step 3/);
});
test('a walk recorded before rules 0.6.0 (no accessibility measures) still passes, with ACC not evaluated', () => {
  const w = walk({ rule_results: without(['ACC-01']) });
  for (const s of w.steps) { delete s.measures.access_critical; delete s.measures.access_serious; }
  const r = evaluate(w, rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
  assert.deepEqual(r.not_evaluated.map((x) => x.id), ['ACC-01', 'ACC-02']);
  assert.match(r.not_evaluated[0].reason, /no accessibility measures/);
});
test('a walker cannot pass ACC-01 by hand: without the counts it is not evaluated', () => {
  const w = walk();
  for (const s of w.steps) { delete s.measures.access_critical; delete s.measures.access_serious; }
  const r = evaluate(w, rules);
  assert.ok(r.not_evaluated.some((x) => x.id === 'ACC-01'));
  assert.match(renderMarkdown(r), /### Not evaluated/);
});
test('a walk with every count measured lists nothing as not evaluated', () => {
  const r = evaluate(walk(), rules);
  assert.deepEqual(r.not_evaluated, []);
  assert.ok(!renderMarkdown(r).includes('### Not evaluated'));
});

test('threshold parsing', () => {
  assert.deepEqual(parseThreshold('scroll_before_primary_vh = 0'), { measure: 'scroll_before_primary_vh', op: '=', value: 0, text: 'scroll_before_primary_vh = 0' });
  const t = parseThreshold('wait_feedback = true when wait_ms >= 2000');
  assert.equal(t.value, true); assert.deepEqual(t.when, { measure: 'wait_ms', op: '>=', value: 2000 });
  assert.throws(() => parseThreshold('vibes are good'), InputError);
});

test('a clean walk passes', () => {
  const r = evaluate(walk(), rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
  assert.equal(r.rough_edges.length, 0);
});

test('fold threshold fails a blocker at one width', () => {
  const w = walk(); w.steps[1].measures.scroll_before_primary_vh = { 1440: 0, 375: 1.4 };
  const r = evaluate(w, rules);
  assert.equal(r.status, 'FAIL');
  const f = r.failed_blockers.find((b) => b.id === 'FOLD-01');
  assert.ok(f, 'FOLD-01 failed');
  assert.match(f.evidence[0].observed, /= 1\.4/); assert.equal(f.evidence[0].step, 2); assert.equal(f.evidence[0].width, '375');
});

test('a hidden primary element (null) fails the fold rule', () => {
  const w = walk(); w.steps[0].measures.scroll_before_primary_vh = { 1440: null, 375: 0 };
  assert.ok(evaluate(w, rules).failed_blockers.some((b) => b.id === 'FOLD-01'));
});

test('the walker passing a rule does not hide a failed threshold', () => {
  const w = walk(); w.steps[2].measures.scroll_before_primary_vh = { 1440: 2, 375: 2 };
  assert.ok(w.rule_results.some((x) => x.id === 'FOLD-01' && x.result === 'pass'));
  assert.equal(evaluate(w, rules).status, 'FAIL');
});

test('steps after the value moment are not counted', () => {
  const w = walk(); w.steps.push({ ...w.steps[0], index: 4, screen: '/after', measures: { ...w.steps[0].measures, scroll_before_primary_vh: { 1440: 3, 375: 3 } } });
  const r = evaluate(w, rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
  assert.equal(r.measures.find((m) => m.measure === 'screens_to_value').now, 3);
});

test('should-fix failures are rough edges, not gate failures', () => {
  const w = walk(); w.steps[0].measures.wait_ms = 4000; w.steps[0].measures.wait_feedback = false;
  w.rule_results.push({ id: 'NOISE-01', result: 'fail', step: 2, observed: 'plan badge, promo banner' });
  const r = evaluate(w, rules);
  assert.equal(r.status, 'PASS', r.reasons.join('; '));
  assert.deepEqual(r.rough_edges.map((x) => x.id).sort(), ['NOISE-01', 'WAIT-01']);
});

test('the when-clause skips short waits', () => {
  const w = walk(); w.steps[0].measures.wait_ms = 1500; w.steps[0].measures.wait_feedback = false;
  assert.equal(evaluate(w, rules).rough_edges.length, 0);
});

test('a walker-failed blocker fails the gate', () => {
  const w = walk(); w.rule_results = w.rule_results.map((x) => (x.id === 'DEC-02' ? { ...x, result: 'fail', step: 3, observed: 'password asked again' } : x));
  const r = evaluate(w, rules);
  assert.equal(r.status, 'FAIL'); assert.ok(r.reasons.some((x) => x.includes('DEC-02')));
});

test('a step that names its state counts only where the page agreed', () => {
  const at = (state, extra = {}) => { const w = walk(); Object.assign(w.steps[1], { state, ...extra }); return evaluate(w, rules, { target: 'https://www.example.com' }); };
  assert.equal(at({ expected: 'book.times', seen: 'book.times' }).status, 'PASS');
  const other = at({ expected: 'book.times', seen: 'book.saving' });
  assert.equal(other.status, 'FAIL');
  assert.ok(other.reasons.includes('step 2 expected book.times, and the page was in book.saving'));
  const none = at({ expected: 'book.times', seen: null });
  assert.equal(none.status, 'INCOMPLETE');
  assert.ok(none.reasons.includes('step 2 expected book.times, and the page names no state'));
  assert.equal(at({ seen: 'book.times' }).status, 'INCOMPLETE');
  assert.equal(at(null).status, 'INCOMPLETE');
  assert.equal(at({ expected: 'book.times', seen: null }, { status: 'skipped' }).reasons.some((x) => x.includes('book.times')), false);
  const optional = at({ expected: 'book.times', seen: 'book.saving' }, { optional: true });
  assert.equal(optional.status, 'PASS');
  assert.ok(optional.notes.some((n) => n.includes('step 2') && n.includes('book.times')));
  assert.equal(at({ expected: 'book.times', seen: 'book.saving' }, { optional: true, first_value: true }).status, 'FAIL');
  assert.equal(at({ expected: 'book.times', seen: 'book.times, book.saving' }).status, 'FAIL');
  assert.equal(at({ expected: 'book.times', seen: 'book.saving' }, { status: 'fail' }).status, 'FAIL');
  assert.equal(at({ expected: 'book.times', seen: 'book.saving' }, { optional: 'no' }).status, 'FAIL');
  for (const seen of [null, 'book.times']) {
    const broke = at({ expected: 'book.times', seen }, { status: 'error' });
    assert.equal(broke.status, 'INCOMPLETE');
    assert.ok(broke.reasons.includes('step 2 broke, so whether it landed in book.times is not known'));
  }
  assert.equal(at({ expected: 'book.times', seen: 'book.saving' }, { status: 'error' }).status, 'FAIL');
});

test('a fail that does not say what was seen is noted', () => {
  const says = (extra) => {
    const w = walk(); w.rule_results = w.rule_results.map((x) => (x.id === 'DEC-02' ? { id: 'DEC-02', result: 'fail', ...extra } : x));
    const r = evaluate(w, rules); assert.equal(r.status, 'FAIL');
    return r.notes.some((n) => n.includes('DEC-02') && n.includes('observed'));
  };
  assert.equal(says({ evidence: 'the wrong field' }), true);
  assert.equal(says({ observed: ' ' }), true);
  assert.equal(says({ observed: 'password asked again' }), false);
});

test('an unjudged blocker makes the gate incomplete', () => {
  const w = walk(); w.rule_results = w.rule_results.filter((x) => x.id !== 'WORD-05');
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE'); assert.ok(r.not_judged.some((x) => x.id === 'WORD-05'));
});

test('n/a with a reason counts as judged', () => {
  const w = walk(); w.rule_results = w.rule_results.map((x) => (x.id === 'WORD-05' ? { id: 'WORD-05', result: 'n/a', observed: 'the flow states no facts' } : x));
  assert.equal(evaluate(w, rules).status, 'PASS');
});

test('an old walk without measures cannot pass', () => {
  const w = walk(); for (const s of w.steps) delete s.measures;
  w.rule_results = w.rule_results.filter((x) => !['FOLD-01', 'ERR-01'].includes(x.id));
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE');
  assert.ok(r.not_judged.some((x) => x.id === 'FOLD-01') && r.not_judged.some((x) => x.id === 'ERR-01'));
});

test('no value moment fails PATH-01', () => {
  const r = evaluate(walk({ value_moment: undefined }), rules);
  assert.equal(r.status, 'FAIL'); assert.ok(r.failed_blockers.some((b) => b.id === 'PATH-01'));
});

test('goal not reached fails, with where it stopped', () => {
  const w = walk({ goal_reached: false, stopped_at: { step: 2, screen: '/s2', words: 'Something went wrong' } });
  w.steps[2].status = 'fail';
  const r = evaluate(w, rules);
  assert.equal(r.status, 'FAIL'); assert.ok(r.reasons.some((x) => /goal not reached .*Something went wrong/.test(x)));
});

test('stopping before a write step on production is incomplete, not failed', () => {
  const w = walk({ goal_reached: false, value_reached: true, stopped_at: { step: 3, reason: 'stopped before a write step (surface is read-only-live)' } });
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE', r.reasons.join('; '));
});

test('a dead end on the path fails ERR-01', () => {
  const w = walk(); w.steps[1].measures.dead_end = true;
  assert.ok(evaluate(w, rules).failed_blockers.some((b) => b.id === 'ERR-01'));
});

test('an override with a reason is an accepted exception', () => {
  const w = walk({ rule_overrides: [{ id: 'DEC-01', reason: 'expert repeat screen' }] }); w.steps[0].measures.decisions = 3;
  const r = evaluate(w, rules);
  assert.equal(r.status, 'PASS');
  assert.equal(r.accepted_exceptions[0].id, 'DEC-01'); assert.equal(r.rough_edges.length, 0);
});

test('an override without a reason is an input error', () => {
  assert.throws(() => evaluate(walk({ rule_overrides: [{ id: 'DEC-01' }] }), rules), InputError);
});

test('an unknown rule id is an input error', () => {
  const w = walk(); w.rule_results.push({ id: 'NOPE-99', result: 'fail' });
  assert.throws(() => evaluate(w, rules), /unknown rule NOPE-99/);
});

test('the target host must match', () => {
  assert.equal(evaluate(walk(), rules, { target: 'https://www.example.com/start' }).status, 'PASS');
  const r = evaluate(walk({ config: { url: 'http://localhost:3000' } }), rules, { target: 'https://www.example.com' });
  assert.equal(r.status, 'FAIL'); assert.ok(r.reasons.some((x) => x.includes('localhost:3000')));
});

test('a walk older than the last deploy fails', () => {
  assert.equal(evaluate(walk(), rules, { notBefore: '2026-11-15T20:00:00Z' }).status, 'FAIL');
  assert.equal(evaluate(walk(), rules, { notBefore: '2026-11-15T18:00:00Z' }).status, 'PASS');
});

test('measures against the previous walk', () => {
  const prev = walk({ timestamp: '2026-11-12T10:00:00-03:00' });
  prev.steps.unshift({ ...prev.steps[0], index: 0, screen: '/extra' });
  const r = evaluate(walk(), rules, { previous: prev });
  const s = r.measures.find((m) => m.measure === 'screens_to_value');
  assert.equal(s.previous, 4); assert.equal(s.now, 3);
  const md = renderMarkdown(r);
  assert.match(md, /\| `screens_to_value` \| 4 \| 3 \| -1 \|/);
  assert.match(md, /previous walk 2026-11-12/);
});

test('docs walk: unanswered questions fail DOCS-01', () => {
  const docs = { flow: 'agent-installs', kind: 'docs', config: { url: 'https://www.example.com/docs' }, value_moment: 'A working install', goal_reached: true, timestamp: '2026-11-15T16:00:00Z', measures: { unanswered_questions: 2, commands_to_install: 7 }, rule_results: [{ id: 'WORD-05', result: 'pass' }] };
  const r = evaluate(docs, rules);
  assert.equal(r.status, 'FAIL'); assert.ok(r.failed_blockers.some((b) => b.id === 'DOCS-01'));
  docs.measures.unanswered_questions = 0;
  assert.equal(evaluate(docs, rules).status, 'PASS');
});

test('retired rules are ignored with a note', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-rules-'));
  fs.writeFileSync(path.join(dir, 'x.md'), '<!-- prefix: X -->\n### X-01 · Old\n\n- **Rule:** Old.\n- **Severity:** blocker\n- **Applies to:** step\n- **Retired:** 0.6.0 — gone\n');
  const local = loadRules([dir]);
  const r = evaluate({ flow: 'f', kind: 'screens', config: { url: 'https://www.example.com' }, value_moment: 'v', goal_reached: true, steps: [{ index: 1, first_value: true, status: 'pass', measures: {} }], rule_results: [{ id: 'X-01', result: 'fail' }] }, local);
  assert.equal(r.status, 'PASS'); assert.match(r.notes[0], /X-01 is retired/);
});

test('record is redacted and names the commit', () => {
  const w = walk({ config: { url: 'https://www.example.com/start?token=secret' } });
  w.rule_results.push({ id: 'NOISE-01', result: 'fail', step: 1, observed: 'banner for someone@example.com, account 123456789012' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-walks-'));
  const file = writeRecord(evaluate(w, rules), dir);
  assert.equal(path.basename(file), '2026-11-15-new-user-sets-up.md');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^- \*\*Commit:\*\* abc1234$/m); assert.match(text, /^- \*\*Gate:\*\* PASS$/m);
  assert.doesNotMatch(text, /someone@|123456789012|token=secret/);
  assert.match(text, /\[email\]/);
  assert.equal(redact('see https://a.example/x?y=1 now'), 'see https://a.example/x now');
});

test('cli: exit codes 0 pass, 1 fail, 2 bad input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-cli-'));
  const ok = path.join(dir, 'ok.json'); fs.writeFileSync(ok, JSON.stringify(walk()));
  const bad = walk(); bad.steps[0].measures.scroll_before_primary_vh = { 375: 2 };
  const badf = path.join(dir, 'bad.json'); fs.writeFileSync(badf, JSON.stringify(bad));
  const T = ['--target', 'https://www.example.com'];
  const run = { encoding: 'utf8', cwd: dir };
  const out = execFileSync(process.execPath, [GATE, ok, ...T, '--record', path.join(dir, 'walks')], run);
  assert.match(out, /## Gate: PASS/); assert.match(out, /Record: /);
  assert.equal(spawnSync(process.execPath, [GATE, badf, ...T], run).status, 1);
  assert.equal(spawnSync(process.execPath, [GATE, path.join(dir, 'missing.json')], run).status, 2);
  assert.equal(spawnSync(process.execPath, [GATE, ok, '--bogus'], run).status, 2);
  const j = JSON.parse(execFileSync(process.execPath, [GATE, ok, ...T, '--json', '--rules', RULES], run));
  assert.equal(j.status, 'PASS');
});

test('flowMeasures sums to value', () => {
  const m = flowMeasures(walk()).measures;
  assert.equal(m.decisions_to_value, 3); assert.equal(m.fields_to_value, 3); assert.equal(m.words_to_value, 120);
  assert.equal(m.reading_time_to_value_s, 30); assert.equal(m.time_to_value_ms, 42000);
  assert.deepEqual(m.max_scroll_before_primary_vh, { 1440: 0, 375: 0 });
});

// ---------- review fixes: each of these failed before the fix ----------

// A1: the value moment needs evidence, not a flag
test('A1 a self-declared value_reached with no steps is incomplete, not a pass', () => {
  const r = evaluate(walk({ steps: [], value_reached: true }), rules);
  assert.equal(r.status, 'INCOMPLETE', r.reasons.join('; '));
  assert.ok(r.reasons.some((x) => /no evidence the value moment was reached: the walk recorded no steps/.test(x)));
});

test('A1 value_reached:true with no step marked first_value is incomplete', () => {
  const w = walk({ value_reached: true }); for (const s of w.steps) delete s.first_value;
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /no step is marked first_value/.test(x)));
});

test('A1 a step on the path without a per-step record is incomplete', () => {
  const w = walk(); delete w.steps[1].measures;
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /step 2 has no per-step record/.test(x)));
});

test('A1 a failed value step fails PATH-01, whatever value_reached says', () => {
  const w = walk({ value_reached: true }); w.steps[2].status = 'fail';
  const r = evaluate(w, rules);
  assert.equal(r.status, 'FAIL'); assert.ok(r.failed_blockers.some((b) => b.id === 'PATH-01'));
});

test('A1 a docs walk that did not reach its goal fails', () => {
  const docs = { flow: 'd', kind: 'docs', config: { url: 'https://www.example.com/docs' }, value_moment: 'A working install', goal_reached: false, timestamp: '2026-11-15T16:00:00Z', measures: { unanswered_questions: 0 }, rule_results: [{ id: 'WORD-05', result: 'pass' }] };
  assert.equal(evaluate(docs, rules).status, 'FAIL');
});

// A2: overrides of blockers
const OVR = { id: 'DEC-02', reason: 'the second ask is a legal re-consent we cannot remove yet', by: 'release owner', date: '2026-11-15' };
const failDec02 = (over = {}) => { const w = walk(over); w.rule_results = w.rule_results.map((x) => (x.id === 'DEC-02' ? { ...x, result: 'fail', step: 2, observed: 'asked twice' } : x)); return w; };

test('A2 the value-moment rule cannot be overridden', () => {
  const w = walk({ rule_overrides: [{ id: 'PATH-01', reason: 'we know it does not reach value yet, ship anyway', by: 'someone', date: '2026-11-15' }] });
  assert.throws(() => evaluate(w, rules), /PATH-01: this rule states that the value moment was reached and cannot be overridden/);
});

test('A2 a blocker override needs a meaningful reason, who and when', () => {
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, reason: 'x' }] }), rules), /at least 4 words/);
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, reason: 'because' }] }), rules), /at least 4 words/);
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, by: '' }] }), rules), /who accepted it/);
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, date: 'soon' }] }), rules), /say when/);
});

test('A2 an overridden blocker gives PASS-WITH-OVERRIDES, listed first under known rough edges', () => {
  const r = evaluate(failDec02({ rule_overrides: [OVR] }), rules);
  assert.equal(r.status, 'PASS-WITH-OVERRIDES', r.reasons.join('; '));
  const md = renderMarkdown(r);
  assert.match(md, /## Gate: PASS-WITH-OVERRIDES/);
  const edges = md.split('### Known rough edges (1)')[1];
  assert.ok(edges, md);
  assert.match(edges, /^\n\n- \*\*DEC-02\*\* \(blocker, \*\*OVERRIDDEN\*\* by release owner on 2026-11-15\) Ask once — failed: step 2: asked twice; accepted because: the second ask/);
});

test('A2 cli: PASS-WITH-OVERRIDES has its own exit code (3)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-ovr-'));
  const f = path.join(dir, 'w.json'); fs.writeFileSync(f, JSON.stringify(failDec02({ rule_overrides: [OVR] })));
  assert.equal(spawnSync(process.execPath, [GATE, f, '--target', 'https://www.example.com'], { cwd: dir }).status, 3);
});

// A3: target and staleness are not optional
test('A3 no target from flags or config is incomplete ("target not stated")', () => {
  const r = evaluateRaw(walk(), rules, {});
  assert.equal(r.status, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /^target not stated/.test(x)));
});

test('A3 a configured deploy check makes the deploy time required', () => {
  const r = evaluate(walk(), rules, { deployTracked: true });
  assert.equal(r.status, 'INCOMPLETE'); assert.ok(r.reasons.some((x) => /deploy time not stated/.test(x)));
  assert.equal(evaluate(walk(), rules, { deployTracked: true, notBefore: '2026-11-15T18:00:00Z' }).status, 'PASS');
});

test('A3 config: gate.target and deploy checks are read', () => {
  const cfg = parseConfig([
    '# comment', 'url: https://staging.example.com', 'gate:', '  target: https://www.example.com   # tester address',
    '  rules: [.flowchad/rules]', 'environments:', '  production:', '    url: https://www.example.com', '    deploy_check: vercel',
    '  staging:', '    url: https://staging.example.com', '    deploy_check: none',
  ].join('\n'));
  assert.equal(cfg.gate.target, 'https://www.example.com');
  assert.deepEqual(cfg.gate.rules, ['.flowchad/rules']);
  const o = gateOptionsFromConfig(cfg);
  assert.equal(o.target, 'https://www.example.com'); assert.equal(o.deployTracked, true);
  assert.equal(gateOptionsFromConfig(cfg, { target: 'https://staging.example.com' }).deployTracked, false);
});

test('A3 cli reads gate.target from .flowchad/config.yml', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-cfg-'));
  fs.mkdirSync(path.join(dir, '.flowchad'));
  const f = path.join(dir, 'w.json'); fs.writeFileSync(f, JSON.stringify(walk()));
  fs.writeFileSync(path.join(dir, '.flowchad/config.yml'), 'gate:\n  target: https://other.example.org\n');
  const p = spawnSync(process.execPath, [GATE, f], { cwd: dir, encoding: 'utf8' });
  assert.equal(p.status, 1); assert.match(p.stdout, /but the tester will open other\.example\.org/);
  fs.writeFileSync(path.join(dir, '.flowchad/config.yml'), 'gate:\n  target: https://www.example.com\n');
  assert.equal(spawnSync(process.execPath, [GATE, f], { cwd: dir }).status, 0);
  const none = spawnSync(process.execPath, [GATE, f, '--config', path.join(dir, 'missing.yml')], { cwd: dir });
  assert.equal(none.status, 2);
});

// A4: a blocker nobody judged
test('A4 ERR-01 is not judged when no step recorded dead_end', () => {
  const w = walk(); for (const s of w.steps) delete s.measures.dead_end;
  w.rule_results = w.rule_results.filter((x) => x.id !== 'ERR-01');
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE'); assert.ok(r.not_judged.some((x) => x.id === 'ERR-01'));
});

test('A4 a step measure recorded on only some steps does not pass a blocker', () => {
  const w = walk(); delete w.steps[1].measures.scroll_before_primary_vh;
  w.rule_results = w.rule_results.filter((x) => x.id !== 'FOLD-01');
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE'); assert.ok(r.not_judged.some((x) => x.id === 'FOLD-01'));
});

test('A4 n/a without a reason counts as not judged', () => {
  const w = walk(); w.rule_results = w.rule_results.map((x) => (x.id === 'WORD-05' ? { id: 'WORD-05', result: 'n/a' } : x));
  const r = evaluate(w, rules);
  assert.equal(r.status, 'INCOMPLETE'); assert.ok(r.not_judged.some((x) => x.id === 'WORD-05'));
});

// A5: the record stays inside the walks folder
test('A5 an unsafe flow id is refused and nothing is written outside walks/', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-trav-'));
  const walks = path.join(base, 'a', 'walks');
  for (const flow of ['../../../escaped', '../x', 'a/b', '.hidden', '', 'x'.repeat(200)]) {
    assert.throws(() => writeRecord(evaluate(walk({ flow }), rules), walks), InputError, flow);
  }
  assert.ok(!fs.existsSync(path.join(base, 'a', 'escaped.md')) && !fs.existsSync(path.join(base, 'escaped.md')));
  assert.ok(!fs.existsSync(walks) || fs.readdirSync(walks).length === 0);
  const ok = writeRecord(evaluate(walk({ timestamp: '../../../../x' }), rules), walks);
  assert.equal(path.dirname(ok), path.resolve(walks));
});

// B: redaction of every free-text field
// Secret-shaped fixtures are built at run time so no token-like literal sits in the repo.
const J = (...p) => p.join('');
const SHAPES = {
  email: ['mail jane.doe@client-corp.example', 'jane.doe@'],
  github: [J('Bearer gh', 'p_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'), 'p_AbCd'],
  stripe: [J('key sk', '_live_', '51HxYzAbCdEfGhIjKlMnOp'), '_live_'],
  aws: [J('AK', 'IA', 'IOSFODNN7EXAMPLE'), 'IOSFODNN7'],
  jwt: ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123', 'eyJhbGci'],
  bearer: ['Authorization: Bearer abc.def-ghi_jkl', 'abc.def-ghi_jkl'],
  query: ['https://app.example.org/reset?token=secret123#frag', 'secret123'],
  pathToken: ['https://app.example.org/invite/9f8e7d6c5b4a39281706f5e4d3c2b1a0', '9f8e7d6c5b4a'],
  uuid: ['https://app.example.org/s/3f2b1c9e-8a7d-4e6f-9b0a-1c2d3e4f5a6b/x', '3f2b1c9e'],
  userinfo: ['https://user:pass@app.example.org/signup', 'user'],
  account: ['acct 123456789012', '123456789012'],
  accountHyphen: ['acct 1234-5678-9012', '1234-5678-9012'],
  phone: ['phone +44 20 7946 0958', '7946 0958'],
  phoneUS: ['call (555) 123-4567', '123-4567'],
  card: ['card 4242 4242 4242 4242', '4242 4242'],
  kv: ['token=zzz and password: hunter2 and api_key=abc', 'zzz'],
  kv2: ['password: hunter2', 'hunter2'],
  hex: ['sha 0123456789abcdef0123456789abcdef', '0123456789abcdef0123'],
  base64: [J('k wJalrXUtnFEMI', '/K7MDENG/bPxRfiCYEXAMPLEKEY'), 'wJalrXUtnFEMI'],
};
for (const [name, [input, leak]] of Object.entries(SHAPES)) {
  test(`B redact: ${name}`, () => {
    const out = redact(input);
    assert.ok(!out.includes(leak), `${input} -> ${out}`);
  });
}

test('B redact: hosts, dates, versions and short numbers survive', () => {
  assert.equal(redactUrl('https://user:pass@app.example.org:8443/signup?invite=abc#x'), 'https://app.example.org:8443/signup');
  assert.equal(redact('walk at 2026-11-15T16:00:00-03:00 on http://localhost:3000/a'), 'walk at 2026-11-15T16:00:00-03:00 on http://localhost:3000/a');
  assert.equal(redact('step 3 @375: scroll_before_primary_vh = 1.4, needs scroll_before_primary_vh = 0'), 'step 3 @375: scroll_before_primary_vh = 1.4, needs scroll_before_primary_vh = 0');
  assert.equal(redact('card 4242 4242 4242 4242'), 'card [card]');
  assert.equal(redact('rules 0.5.0, order 12345, 3 of 5 done'), 'rules 0.5.0, order 12345, 3 of 5 done');
});

test('B the record redacts every free-text field, including flow name, value moment and target', () => {
  const leaks = ['jane.doe@', '123456789012', 'user:pass', 'user@', 'p_AbCd', '_live_', 'IOSFODNN7', 'eyJhbGci', 'zzz', '9f8e7d6c', '+44', '4242 4242', 'invite=abc'];
  const secret = Object.values(SHAPES).map((x) => x[0]).join(' | ');
  const w = walk({ name: 'Flow for jane.doe@client-corp.example', value_moment: 'sees 123456789012',
    config: { url: 'https://user:pass@app.example.org/signup?invite=abc' }, not_covered: [secret] });
  w.rule_results.push({ id: 'NOISE-01', result: 'fail', step: 1, observed: secret });
  w.rule_overrides = [{ id: 'NOISE-01', reason: 'ok for jane.doe@client-corp.example token=zzz', by: 'jane.doe@client-corp.example' }];
  const r = evaluate(w, rules, { target: 'https://app.example.org' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-red-'));
  const text = fs.readFileSync(writeRecord(r, dir), 'utf8');
  for (const l of leaks) assert.ok(!text.includes(l), `record leaks ${l}:\n${text}`);
  assert.match(text, /^- \*\*Target:\*\* https:\/\/app\.example\.org\/signup /m);
  assert.match(text, /Review before committing/);
});

// C: second review. Each case failed before the fix.
const NOW = Date.parse('2026-11-16T12:00:00Z');
test('C a walk timestamp in the future is refused', () => {
  assert.throws(() => evaluate(walk({ timestamp: '2026-11-17T12:00:00Z' }), rules, { now: NOW }), /in the future/);
  assert.throws(() => evaluate(walk({ timestamp: '2099-01-01T00:00:00Z' }), rules), InputError);
  assert.equal(evaluate(walk(), rules, { now: NOW }).status, 'PASS');
});
test('C cli: a walk timestamp in the future is bad input (exit 2)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-fut-'));
  const f = path.join(dir, 'w.json'); fs.writeFileSync(f, JSON.stringify(walk({ timestamp: '2099-01-01T00:00:00Z' })));
  const r = spawnSync(process.execPath, [GATE, f, '--target', 'https://www.example.com'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 2); assert.match(r.stderr, /in the future/);
});
test('C an override by nobody or only punctuation is refused', () => {
  for (const by of ['', '   ', '-', '...', '?!', '—']) {
    assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, by }] }), rules, { now: NOW }), /who accepted it|only punctuation/, JSON.stringify(by));
  }
  // also when the rule is not a blocker and by: is given
  assert.throws(() => evaluate(walk({ rule_overrides: [{ id: 'NOISE-01', reason: 'fine here', by: '--' }] }), rules, { now: NOW }), /only punctuation/);
});
test('C an override dated in the future, before the walk or on no real day is refused', () => {
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, date: '2026-12-01' }] }), rules, { now: NOW }), /in the future/);
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, date: '2026-11-14' }] }), rules, { now: NOW }), /before the walk/);
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, date: '2026-02-30' }] }), rules, { now: NOW }), /a real date/);
  assert.throws(() => evaluate(failDec02({ rule_overrides: [{ ...OVR, date: '2026-11-15T10:00' }] }), rules, { now: NOW }), /a real date/);
  assert.equal(evaluate(failDec02({ rule_overrides: [{ ...OVR, date: '2026-11-16' }] }), rules, { now: NOW }).status, 'PASS-WITH-OVERRIDES');
});

test('run as a command it gives the verdict, through a linked skill folder too; imported by another script it runs nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-cmd-'));
  const f = path.join(dir, 'w.json'); fs.writeFileSync(f, JSON.stringify(walk()));
  const link = path.join(dir, 'flow-gate'); fs.symlinkSync(path.join(ROOT, '.flowchad/skills/flow-gate'), link);
  const user = path.join(dir, 'user.mjs'); fs.writeFileSync(user, `import ${JSON.stringify(pathToFileURL(GATE).href)};\nconsole.log('imported');\n`);
  const run = (script) => { const { status, stdout, stderr } = spawnSync(process.execPath, [script, f, '--target', 'https://www.example.com', '--json'], { cwd: dir, encoding: 'utf8' }); return { status, stdout, stderr }; };
  for (const script of [GATE, path.join(link, 'scripts/gate.mjs')]) {
    const r = run(script);
    assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(r.stdout).status, 'PASS');
  }
  assert.deepEqual(run(user), { status: 0, stdout: 'imported\n', stderr: '' });
});

const MORE = {
  ipv6Query: ['opened http://[2001:db8::1]:8080/reset?token=sekret42 today', 'sekret42'],
  ipv6Bare: ['opened http://[::1]/a?session=abc123xyz', 'abc123xyz'],
  bareQuery: ['see app.example.org/reset?code=zq81ab done', 'zq81ab'],
  sessionid: ['cookie sessionid=s3ss10nvalue1', 's3ss10nvalue1'],
  session: ['session=qwerty9876', 'qwerty9876'],
  sid: ['sid=abcd1234', 'abcd1234'],
  auth: ['auth=xyz9876', 'xyz9876'],
  passwd: ['passwd=letmein77', 'letmein77'],
  secretKv: ['client_secret=s3cr3tv4l', 's3cr3tv4l'],
  keyKv: ['x-api-key=k3yv4lue', 'k3yv4lue'],
  passwordProse: ['typed password hunter2 twice', 'hunter2'],
  passwordIs: ['the password is Tr0ub4dor', 'Tr0ub4dor'],
  bearerShort: ['Authorization: Bearer abc', 'abc'],
  dataUri: [J('img data:image/png;base64,', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'), 'iVBORw0KGgo'],
  dataUriText: ['link data:text/plain,hello-secret-value', 'hello-secret-value'],
  idnEmail: ['write to jörg@exämple.test now', 'jörg@'],
  idnEmail2: ['write to 用户@例子.测试 now', '用户@'],
  punycodeEmail: ['mail ana@xn--exmple-cua.xn--zckzah', 'ana@'],
  splitToken: [J('token gh', 'p_AbCdEfGhIjKlMnOp\n', 'QrStUvWxYz0123456789 end'), 'QrStUvWxYz0123456789'],
};
for (const [name, [input, leak]] of Object.entries(MORE)) {
  test(`C redact: ${name}`, () => {
    const out = redact(input);
    assert.ok(!out.includes(leak), `${JSON.stringify(input)} -> ${JSON.stringify(out)}`);
  });
}
test('C redact: prose about passwords, hosts and punctuation survive', () => {
  assert.equal(redact('the password field blocks paste and the password manager fills it'), 'the password field blocks paste and the password manager fills it');
  assert.equal(redact('Did it reach example.com? Yes.'), 'Did it reach example.com? Yes.');
  assert.equal(redactUrl('http://[2001:db8::1]:8080/reset?token=x'), 'http://[2001:db8::1]:8080/reset');
  assert.match(redact('opened http://[::1]:3000/a?x=1 and more'), /^opened http:\/\/\[::1\]:3000\/a and more$/);
  assert.equal(redact('see data:image/png;base64,AAAA'), 'see data:image/png;base64,[data]');
});

console.log(failures ? `\n${failures} gate test(s) failed` : '\nall gate tests passed');
process.exitCode = failures ? 1 : 0;
