#!/usr/bin/env node
// plant.mjs — how many silent failures does the scan miss in real code? It plants some and counts.
//
//   node tests/apps/plant.mjs [--set open|held|all] [--only <text>] [--part <i/n>] [--per <n for each app>]
//                             [--cache <dir>] [--out <file.json>] [--minutes <n>]
//
// In each app of apps.json it finds the lines that tell a person of a failure: a call such as
// `toast.error(…)`, `alert(…)` or `setError(…)`, standing alone in a `catch`, a `.catch(…)`, an
// `onError` or an `if (!res.ok)`, where something is waited for. One at a time it blanks such a line (swap.mjs, in memory) and scans
// the app again. The person is now told nothing there, so the scan should say something it did
// not say before, in that file or about the same request:
//
//   found    a new finding
//   doubt    no finding, and a new doubt: it says it could not tell
//   silent   neither: it says nothing about a fault that is there
//
// An app marked `slow` in apps.json gets half as many. Left out: a function that tells the person twice, and one the scan already has a finding or a doubt
// in, since the planted fault would change nothing it says. Which lines are taken is fixed by a
// hash of their place, so two runs plant the same faults. Nothing of an app is run.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ROOT, chosen, fetchApp, keep, options, pool, scanApp } from './run.mjs';

const { parse } = createRequire(import.meta.url)(path.join(ROOT, '.flowchad/skills/flow-scan/scripts/vendor/babel-parser.cjs'));
const TELL = /^(?:(?:\w+\.)*(?:toast|notify|message|notification|notifications|snackbar|enqueueSnackbar|toaster)(?:\.(?:error|show|warning|add))?|toast\.error|alert|window\.alert|set\w*Err(?:or)?s?\w*|show\w*Err(?:or)?\w*)$/i;
const SKIP = /(?:^|\/)(?:node_modules|dist|build|\.git|\.next|coverage|__tests__|__mocks__|e2e|tests?|cypress|server|backend|scripts)(?:\/|$)|\.(?:test|spec|stories|d)\.[jt]sx?$/;

const files = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => { const f = at ? `${at}/${e.name}` : e.name; if (SKIP.test(f)) return []; return e.isDirectory() ? files(dir, f) : /\.[jt]sx?$/.test(e.name) ? [f] : []; });
const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'MemberExpression' && !n.computed ? `${nameOf(n.object)}.${n.property.name}` : '');
const FN = /Function|ObjectMethod|ClassMethod/;
const kids = (n) => Object.entries(n).filter(([k]) => !/^(?:loc|leadingComments|trailingComments|innerComments|extra)$/.test(k)).flatMap(([, v]) => (Array.isArray(v) ? v : [v])).filter((v) => typeof v?.type === 'string');
const awaits = (n) => n.type === 'AwaitExpression' || kids(n).some((c) => !FN.test(c.type) && awaits(c)); // a `try` that waits for nothing does not catch a request

// Every place that tells of a failure, with the function it is in.
export function tells(text, file) {
  let ast; try { ast = parse(text, { sourceType: 'module', plugins: ['jsx', /\.tsx?$/.test(file) ? 'typescript' : 'flow', 'decorators-legacy'], errorRecovery: true }); } catch { return []; }
  const out = [];
  const walk = (n, ctx) => {
    if (!n || typeof n.type !== 'string') return;
    if (FN.test(n.type)) ctx = { ...ctx, fn: n };
    if (n.type === 'TryStatement') { walk(n.block, ctx); walk(n.handler, awaits(n.block) ? { ...ctx, failed: 'catch' } : ctx); walk(n.finalizer, ctx); return; }
    if (n.type === 'CallExpression' && n.callee.property?.name === 'catch') { walk(n.callee, ctx); for (const a of n.arguments) walk(a, { ...ctx, failed: '.catch' }); return; }
    if (/^Object(?:Property|Method)$/.test(n.type) && n.key?.name === 'onError') { walk(n.type === 'ObjectMethod' ? n.body : n.value, { ...ctx, failed: 'onError' }); return; }
    if (n.type === 'IfStatement') { const t = text.slice(n.test.start, n.test.end); walk(n.test, ctx); walk(n.consequent, /^!\s*\(?[\w.]+\.ok\b|^\w*error$/i.test(t) && ctx.fn?.async ? { ...ctx, failed: 'if' } : ctx); walk(n.alternate, ctx); return; }
    if (n.type === 'ExpressionStatement') {
      const call = n.expression.type === 'AwaitExpression' ? n.expression.argument : n.expression; const name = nameOf(call.callee);
      if (ctx.failed && call.type === 'CallExpression' && TELL.test(name) && !/^(?:null|undefined|''|""|false|\s*)$/.test(text.slice(call.arguments[0]?.start ?? 0, call.arguments[0]?.end ?? 0))) out.push({ start: n.start, end: n.end, line: n.loc.start.line, name, how: ctx.failed, fn: ctx.fn?.start ?? -1, from: ctx.fn?.loc.start.line ?? n.loc.start.line, to: ctx.fn?.loc.end.line ?? n.loc.end.line });
    }
    for (const c of kids(n)) walk(c, ctx);
  };
  walk(ast.program, {});
  return out.filter((t) => out.filter((x) => x.fn === t.fn).length === 1).map((t) => ({ ...t, file }));
}

// The file without that line. A `;` stays, since it may be all that an `if` without braces does.
export const blank = (text, t) => `${text.slice(0, t.start)};${text.slice(t.start + 1, t.end).replace(/[^\n]/g, ' ')}${text.slice(t.end)}`;

// The report on a run: `all` is what --out keeps.
export function report(all) {
  const count = (list, end) => list.filter((r) => r.end === end).length; const share = (n, of) => `${n} (${Math.round((100 * n) / Math.max(1, of))}%)`; const out = [];
  for (const repo of new Set(all.map((r) => r.repo))) {
    const of = all.filter((r) => r.repo === repo); out.push(`${repo.padEnd(36)} planted ${String(of.length).padStart(2)} of ${String(of[0].of).padEnd(3)}  found ${count(of, 'found')}  doubt ${count(of, 'doubt')}  silent ${count(of, 'silent')}`);
    if (of[0].set === 'open') for (const r of of) if (r.end === 'silent') out.push(`  silent ${r.file}:${r.line} ${r.name} (${r.how})`);
  }
  const n = all.length - count(all, 'none'); out.push('', `${n} planted: found ${share(count(all, 'found'), n)}, doubt ${share(count(all, 'doubt'), n)}, silent ${share(count(all, 'silent'), n)}.`);
  return out;
}

// Does the scan already say something of the function this line is in?
const said = (r, t) => [...r.findings.flatMap((f) => [`${f.file}:${f.line}`, f.asks]), ...Object.values(r.where).flat()].some((at) => { const [, file, line] = /^(.*):(\d+)$/.exec(at || '') || []; return file === t.file && line >= t.from && line <= t.to; });

async function main() {
  const o = options(process.argv.slice(2), { set: 'open', only: '', part: '1/1', per: 8, cache: path.join(os.tmpdir(), 'flowchad-apps'), out: '', minutes: 4 });
  const apps = chosen(o); const start = Date.now();
  const dirs = await pool(apps, (a) => fetchApp(a, o.cache), 6); const base = await pool(apps, (a, i) => scanApp(ROOT, dirs[i], o.minutes));
  const jobs = apps.flatMap((a, i) => {
    if (base[i].broke || base[i].stopped) { console.log(`${a.repo}  left out: ${base[i].broke ? 'the scan broke' : 'the scan ran out of time'}`); return []; }
    const all = files(dirs[i]).flatMap((f) => tells(fs.readFileSync(path.join(dirs[i], f), 'utf8'), f)).filter((t) => !said(base[i], t)); const h = (t) => crypto.createHash('sha256').update(`${a.repo}|${t.file}|${t.line}`).digest('hex');
    return all.sort((x, y) => (h(x) < h(y) ? -1 : 1)).slice(0, a.slow ? Math.ceil(o.per / 2) : o.per).map((t) => ({ a, dir: dirs[i], was: base[i], t, of: all.length }));
  });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plant-'));
  const res = await pool(jobs, async (j, n) => {
    const text = fs.readFileSync(path.join(j.dir, j.t.file), 'utf8'); const swap = path.join(tmp, `${n}.txt`); fs.writeFileSync(swap, blank(text, j.t));
    const now = await scanApp(ROOT, j.dir, o.minutes, { SWAP_FILE: fs.realpathSync(path.join(j.dir, j.t.file)), SWAP_TEXT: swap }); if (now.broke || now.stopped) return { ...j, end: 'none' };
    const id = (f) => `${f.file}|${f.line}|${f.kind}`; const old = new Set(j.was.findings.map(id)); const fresh = now.findings.filter((f) => !old.has(id(f)));
    return { ...j, fresh, end: fresh.length ? 'found' : Object.entries(now.why).some(([w, c]) => c > (j.was.why[w] || 0)) ? 'doubt' : 'silent' };
  });
  fs.rmSync(tmp, { recursive: true });
  const kept = res.map((r) => ({ repo: r.a.repo, set: r.a.set, of: r.of, ...r.t, end: r.end, fresh: r.fresh }));
  for (const l of report(kept)) console.log(l);
  console.log(`Took ${((Date.now() - start) / 1000).toFixed(0)}s.`); keep(o.out, kept);
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exitCode = 2; });
