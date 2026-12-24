#!/usr/bin/env node
// Tests for tests/apps/: which apps, what is planted, what is reported. No network: node tests/apps_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HERE, chosen, differ, loadApps, report, scanApp, veiled, ROOT } from './apps/run.mjs';
import { blank, outcome, pick, report as planted, row, said, tells } from './apps/plant.mjs';

let failed = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apps-test-'));
const write = (at, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(at, f)), { recursive: true }); fs.writeFileSync(path.join(at, f), text); } return at; };

const f = (key, says) => ({ key, says, file: 'a.tsx', line: 1, kind: 'quiet' }); const run = (list) => ({ ms: 1000, trouble: null, stopped: false, asks: 4, followed: 3, doubts: 1, findings: list });

await test('each app is pinned to a whole commit, named once, and in one of the two sets', () => {
  const apps = loadApps(); assert.equal(new Set(apps.map((a) => a.repo)).size, apps.length);
  for (const a of apps) { assert.match(a.sha, /^[0-9a-f]{40}$/, a.repo); assert.match(a.set, /^(?:open|held)$/, a.repo); }
  assert.ok(apps.some((a) => a.set === 'held') && apps.some((a) => a.set === 'open'));
});
await test('the shares of a run are every app of the set, once', () => {
  const all = [1, 2, 3, 4].flatMap((i) => chosen({ set: 'open', only: '', part: `${i}/4` }).map((a) => a.repo));
  assert.deepEqual(all.sort(), loadApps().filter((a) => a.set === 'open').map((a) => a.repo).sort());
  assert.throws(() => chosen({ set: 'open', only: '', part: '5/4' }), /share/);
});
await test('what tells of a failure: a catch that waited, .catch, onError, a refused answer', () => {
  const at = (body) => tells(body, 'a.tsx').map((t) => `${t.line} ${t.name} ${t.how}`);
  assert.deepEqual(at("async function f() {\n try { await go(); } catch (e) {\n toast.error('no');\n } }"), ['3 toast.error catch']);
  assert.deepEqual(at("const f = () => go().catch((e) => { setError('no'); });"), ['1 setError .catch']);
  assert.deepEqual(at("useMutation({ mutationFn: go, onError: () => { alert('no'); } });"), ['1 alert onError']);
  assert.deepEqual(at("async function f() { const r = await go(); if (!r.ok) { notify('no'); } }"), ['1 notify if']);
});
await test('left out: a try that waits for nothing, a wait of another function in it, clearing an error, a function that tells twice', () => {
  for (const body of ["function f() { try { JSON.parse(x); } catch { toast.error('no'); } }", "function f() { try { run(async () => { await go(); }); } catch { toast.error('no'); } }",
    "async function f() { try { await go(); } catch { setError(null); } }", "async function f() { try { await go(); } finally { alert('done'); } }", "async function f() { try { await go(); } catch { setError('no'); toast.error('no'); } }", "function F({ error }) { if (error) { toast.error(error); } }"]) assert.deepEqual(tells(body, 'a.tsx'), [], body);
});
await test('left out: a line after which the person may still be told', () => {
  const caught = (body) => tells(`async function f() { try { await go(); } catch (e) { ${body} } }`, 'a.tsx').length;
  for (const body of ["setError('no'); throw e;", "toast.error('no'); navigate('/login');", "toast.error('no'); setStatus('failed');", "if (e.status === 409) { toast.error('twice'); }", "if (e instanceof Taken) toast.error('taken');", "if (on) toast.error('no'); else handle(e);", "toast.error('no'); window.location.href = '/';", 'setErrors({});', "toast.error('no'); handleError(e);"]) assert.equal(caught(body), 0, body);
  for (const body of ["toast.error('no'); setBusy(false);", "if (on && !gone()) { setError(true); }", "console.error(e); setError('no'); setList([]);"]) assert.equal(caught(body), 1, body);
});
await test('how a planted fault ends: a new finding, a new doubt, nothing, or a scan that did not finish', () => {
  const scan = (findings, why = {}, more = {}) => ({ findings, why, where: {}, ...more }); const a = { file: 'a.tsx', line: 1, kind: 'quiet' }; const b = { ...a, line: 9 };
  assert.equal(outcome(scan([a]), scan([a, b])).end, 'found'); assert.deepEqual(outcome(scan([a]), scan([a, b])).fresh, [b]); assert.equal(outcome(scan([a], { x: 1 }), scan([a], { x: 2 })).end, 'doubt');
  assert.equal(outcome(scan([a, b], { x: 2 }), scan([a], { x: 1 })).end, 'silent'); assert.equal(outcome(scan([a]), scan([a, b], {}, { stopped: true })).end, 'none'); assert.equal(outcome(scan([]), { broke: 'x' }).end, 'none');
});
await test('what a build says of a function decides if a fault there is tried, never which faults are taken', () => {
  const t = { file: 'a.tsx', from: 3, to: 9 }; const at = (line, asks) => ({ findings: [{ file: 'a.tsx', line, asks }], where: {} });
  assert.ok(said(at(5), t)); assert.ok(said(at(1, 'a.tsx:9'), t)); assert.ok(said({ findings: [], where: { why: ['a.tsx:3'] } }, t)); assert.ok(!said(at(10), t)); assert.ok(!said({ findings: [], where: { why: ['b.tsx:4'] } }, t));
  const all = Array.from({ length: 20 }, (_, i) => ({ file: 'a.tsx', line: i })); assert.deepEqual(pick('x/y', all, 5), pick('x/y', [...all].reverse(), 5)); assert.equal(pick('x/y', all, 5).length, 5);
});
await test('what is kept of a held app says nothing of it; the report comes out the same', () => {
  const said = { ...run([{ ...f('k1', 'secret says'), code: 'x' }]), where: { why: ['src/secret.tsx:4'] }, trouble: 'too large (src/secret.tsx:4)' }; const all = { 'x/y': { set: 'held', now: said, was: { ms: 1, broke: 'secret stack' } }, 'x/z': { set: 'open', now: said } }; const kept = veiled(all);
  assert.doesNotMatch(JSON.stringify(kept['x/y']), /secret|a\.tsx/); assert.deepEqual(kept['x/z'], all['x/z']); assert.equal(report(kept)[0].split('  the scan')[0], report(all)[0].split('  too large')[0]);
});
await test('a line taken out leaves a file that can still be read, each line where it was', () => {
  const text = "async function f() {\n  try { await go(); } catch (e) {\n    if (on) toast.error(\n      'no');\n  }\n}\n"; const [t] = tells(text, 'a.tsx'); const now = blank(text, t);
  assert.doesNotMatch(now, /toast/); assert.equal(now.length, text.length); assert.equal(now.split('\n').length, text.split('\n').length); assert.doesNotThrow(() => new Function(now));
});
await test('two builds: what is gone and what is new; of a held app only how many', () => {
  assert.deepEqual(differ(run([f('a'), f('b')]), run([f('b'), f('c')])), { gone: [f('a')], fresh: [f('c')] });
  const both = { was: run([f('a', 'secret one')]), now: run([f('b', 'secret two')]) }; const open = report({ 'x/y': { set: 'open', ...both } }).join('\n'); const held = report({ 'x/y': { set: 'held', ...both } }).join('\n');
  assert.match(open, /- a\.tsx:1 \[quiet\] secret one\n {2}\+ a\.tsx:1 \[quiet\] secret two/); assert.doesNotMatch(held, /secret/); assert.match(held, /held: 1 gone, 1 new/); assert.match(held, /followed 3 of 4 places that ask a server \(75%\)/);
});
await test('a build that takes much longer on an app is named, a second or two is not', () => {
  const said = (was, now) => /SLOWER: 27\.0s before/.test(report({ 'x/y': { set: 'held', was: { ...run([]), ms: was }, now: { ...run([]), ms: now } } }).join('\n'));
  assert.ok(said(27000, 119000)); assert.ok(!said(27000, 30000)); assert.ok(!said(1000, 2500));
});
await test('planted faults: the places nothing was said of are named for an open app, never for a held one', () => {
  const kept = (set, end) => ({ repo: 'x/y', set, of: 9, end, file: 'src/a.tsx', line: 7, name: 'alert', how: 'catch' });
  assert.match(planted([kept('open', 'silent'), kept('open', 'found')]).join('\n'), /silent src\/a\.tsx:7 alert[\s\S]*2 planted: found 1 \(50%\)/); assert.doesNotMatch(planted([kept('held', 'silent')]).join('\n'), /a\.tsx/);
  assert.match(planted([kept('open', 'none'), kept('open', 'known')]).join('\n'), /NOT TRIED 1[\s\S]*1 planted: .*known 1 \(100%\).* 1 more NOT TRIED/);
});
await test('what is kept of a planted fault is how it ended, with its place for an open app only; an end nobody knows stops the report', () => {
  const [t] = tells("const f = () => go().catch((e) => { setError('no'); });", 'src/a.tsx'); const made = (set, end) => row({ a: { repo: 'x/y', set }, of: 3, t, end, fresh: [] });
  assert.deepEqual(made('held', 'found'), { repo: 'x/y', set: 'held', of: 3, end: 'found' }); assert.equal(made('open', 'silent').end, 'silent');
  assert.match(planted([made('open', 'silent'), made('open', 'found')]).join('\n'), /silent src\/a\.tsx:1 setError[\s\S]*2 planted: found 1 \(50%\)/); assert.throws(() => planted([made('open', 41)]), /none of/);
});
const CUP = (tell) => `import { toast } from 'sonner'; export const Cup = () => <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${tell} } }}>Delete cup</button>;`;
await test('a file read as another text: the scan sees the fault, and the file stays as it was', async () => {
  const app = write(path.join(tmp, 'app'), { 'package.json': '{"dependencies":{"react":"19","sonner":"2"}}', 'src/Cup.tsx': CUP("toast.error('no');") }); const file = path.join(app, 'src/Cup.tsx'); const text = path.join(tmp, 'other.txt'); fs.writeFileSync(text, CUP(''));
  const before = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const was = await scanApp(ROOT, app); const now = await scanApp(ROOT, app, 5, { SWAP_FILE: fs.realpathSync(file), SWAP_TEXT: text });
  assert.equal(now.findings.filter((x) => x.kind === 'quiet').length, was.findings.filter((x) => x.kind === 'quiet').length + 1); assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before);
});
await test('one report from the parts of a run', () => {
  const dir = write(path.join(tmp, 'parts'), { 'apps-1.json': JSON.stringify({ 'x/y': { set: 'open', now: run([]) } }), 'apps-2.json': JSON.stringify({ 'x/z': { set: 'held', now: run([]) } }), 'plant-1.json': '[]' });
  const r = spawnSync('node', [path.join(HERE, 'summary.mjs'), dir, '2'], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /2 apps: followed 6 of 8/); assert.match(r.stdout, /NOT COMPLETE: plant-2\.json did not arrive/);
});
fs.rmSync(tmp, { recursive: true });
console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exitCode = failed ? 1 : 0;
