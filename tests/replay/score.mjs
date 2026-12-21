#!/usr/bin/env node
// score.mjs — compares a run's recorded outputs with the replay set's expected verdicts
// and prints the wrong calls, the false blockers, and both per 20 cases.
//
//   node tests/replay/score.mjs --outputs <a.json> [--outputs <b.json> …] [--cases <dir>] [--published <file>]
//
// A call is wrong when the output says "finding" where none was expected (a lookalike
// with any finding at all), says "none" where one was, or, where a rule is expected,
// names any rule besides it: an extra finding under another rule is a wrong call too. A false blocker is a wrong
// "finding" that the tool ranked at the top. With --published, the file must contain
// each summary line exactly as printed, so a published score cannot drift from the set.
//
// Node built-ins only. Exit: 0 scored (and published lines match), 1 the published
// file does not say the score, 2 bad input (a case without an output, an output
// without a case, a broken case file or run).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CASES = path.join(HERE, 'cases');
const VERDICTS = ['finding', 'none'];

class Bad extends Error {}

export function loadCases(dir = CASES) {
  const all = []; const ids = new Set();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    const { cases } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!Array.isArray(cases)) throw new Bad(`${file}: no "cases" list`);
    for (const c of cases) {
      const where = `${file}: ${c.id || '(no id)'}`;
      if (!c.id || ids.has(c.id)) throw new Bad(`${where}: a case needs an id of its own`);
      if (!c.skill || typeof c.seen !== 'boolean' || !c.input || !c.why) throw new Bad(`${where}: a case needs skill, seen, input and why`);
      if (!VERDICTS.includes(c.expected?.verdict)) throw new Bad(`${where}: expected.verdict is "finding" or "none"`);
      if (c.expected.rule !== undefined && c.expected.verdict !== 'finding') throw new Bad(`${where}: only a finding names a rule`);
      ids.add(c.id); all.push({ ...c, file });
    }
  }
  return all;
}

export function loadOutputs(files) {
  const outputs = {};
  for (const file of files) {
    const { outputs: got } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!got || typeof got !== 'object') throw new Bad(`${file}: no "outputs" map`);
    for (const [id, o] of Object.entries(got)) {
      if (outputs[id]) throw new Bad(`${id}: an output in more than one run`);
      if (o.error) throw new Bad(`${id}: the run broke: ${o.error}`);
      if (!VERDICTS.includes(o.verdict)) throw new Bad(`${id}: output verdict is "finding" or "none"`);
      outputs[id] = o;
    }
  }
  return outputs;
}

// One case against its output: null when right, or what went wrong.
export function judge(c, o) {
  const e = c.expected;
  if (e.verdict === 'none') return o.verdict === 'none' ? null : { wrong: 'a finding where there is none', blocker: o.blocker ?? null };
  if (o.verdict === 'none') return { wrong: 'missed', blocker: false };
  const rules = o.rules || [];
  if (e.rule !== undefined && (rules.length !== 1 || rules[0] !== e.rule)) return { wrong: `rule ${rules.join(', ') || 'unknown'} where only rule ${e.rule} was expected`, blocker: o.blocker ?? null };
  return null;
}

const per20 = (n, of) => (of ? (n / of) * 20 : 0).toFixed(1);
export function summary(name, rows) {
  const wrong = rows.filter((r) => r.wrong); const blockers = wrong.filter((r) => r.wrong.blocker === true).length;
  const unranked = wrong.filter((r) => r.wrong.blocker === null).length;
  return `${name} ${rows.length} cases: ${wrong.length} wrong calls and ${blockers} false blockers, ${per20(wrong.length, rows.length)} and ${per20(blockers, rows.length)} per 20 cases` +
    `${unranked ? `; ${unranked} of the wrong calls have no recorded rank` : ''}.`;
}

export function score(cases, outputs) {
  const missing = cases.filter((c) => !outputs[c.id]).map((c) => c.id);
  if (missing.length) throw new Bad(`no output for ${missing.length} case(s): ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}`);
  const known = new Set(cases.map((c) => c.id)); const stray = Object.keys(outputs).filter((id) => !known.has(id));
  if (stray.length) throw new Bad(`output for no case: ${stray.join(', ')}`);
  const rows = cases.map((c) => ({ case: c, out: outputs[c.id], wrong: judge(c, outputs[c.id]) }));
  return { rows, lines: [summary('All', rows), summary('Blind', rows.filter((r) => !r.case.seen))] };
}

function main(argv) {
  const all = (flag) => argv.flatMap((a, i) => (argv[i - 1] === flag ? [a] : []));
  const [casesDir] = all('--cases'); const [published] = all('--published');
  const { rows, lines } = score(loadCases(casesDir || CASES), loadOutputs(all('--outputs')));
  const by = {};
  for (const r of rows) { const b = (by[r.case.file] ??= { n: 0, wrong: 0 }); b.n++; if (r.wrong) b.wrong++; }
  for (const [file, b] of Object.entries(by)) console.log(`${file.padEnd(26)} ${String(b.n).padStart(3)} cases, ${b.wrong} wrong`);
  console.log('');
  for (const r of rows.filter((x) => x.wrong)) {
    console.log(`WRONG ${r.case.id}: ${r.wrong.wrong}${r.wrong.blocker ? ', ranked as a blocker' : ''}`);
    console.log(`      expected: ${r.case.why}`);
    if (r.out.says?.length) console.log(`      it said: ${r.out.says.join(' | ')}`);
  }
  console.log(''); for (const l of lines) console.log(l);
  if (published) {
    const text = fs.readFileSync(published, 'utf8'); const absent = lines.filter((l) => !text.includes(l));
    if (absent.length) { console.log(`\n${published} does not publish this score. Update it to say:\n${absent.join('\n')}`); process.exitCode = 1; }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (!(e instanceof Bad) && !(e instanceof SyntaxError) && e.code !== 'ENOENT') throw e;
    console.error(`score.mjs: ${e.message}`); process.exitCode = 2;
  }
}
