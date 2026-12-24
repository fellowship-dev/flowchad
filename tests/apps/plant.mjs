#!/usr/bin/env node
// plant.mjs — how many silent failures does the scan miss in real code? It plants some and counts.
//
//   node tests/apps/plant.mjs [--set open|held|all] [--only <text>] [--part <i/n>] [--per <n for each app>]
//                             [--cache <dir>] [--out <file.json>] [--minutes <n>]
//
// In each app of apps.json it finds the lines that tell a person of a failure: a call such as
// `toast.error(…)`, `alert(…)` or `setError(…)`, standing alone in a `catch`, a `.catch(…)`, an
// `onError` or an `if (!res.ok)`, where something is waited for. One at a time it blanks such a line
// (swap.mjs, in memory) and scans the app again. The person is now told nothing there. One line
// differs and the scan has no chance in it, so whatever it says anew is about that line:
//
//   found    a new finding
//   doubt    no finding, and a new doubt: it says it could not tell
//   known    not tried: it already had a finding or a doubt in that function
//   silent   none of these: it says nothing about a fault that is there
//   none     the second scan broke or ran out of time, so nothing is known
//
// Left out, since the person may still be told: a function that tells twice, a line for one kind
// of failure among others, and a place that also throws on, goes to another page or sets some
// other state. Which lines are taken is fixed by a hash of their place and never by what the scan
// says, so two builds get the same faults. An app marked `slow` gets half as many. Nothing of an
// app is run.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ROOT, chosen, fetchApp, keep, options, pool, scanApp } from './run.mjs';

const { parse } = createRequire(import.meta.url)(path.join(ROOT, '.flowchad/skills/flow-scan/scripts/vendor/babel-parser.cjs'));
const TELL = /^(?:(?:\w+\.)*(?:toast|notify|message|notification|notifications|snackbar|enqueueSnackbar|toaster)(?:\.(?:error|show|warning|add))?|toast\.error|alert|window\.alert|set\w*Err(?:or)?s?\w*|show\w*Err(?:or)?\w*)$/i;
const SKIP = /(?:^|\/)(?:node_modules|dist|build|\.git|\.next|coverage|__tests__|__mocks__|e2e|tests?|cypress|server|backend|scripts|cli)(?:\/|$)|\.(?:test|spec|stories|d)\.[jt]sx?$/;

const files = (dir, at = '') => fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => { const f = at ? `${at}/${e.name}` : e.name; if (SKIP.test(f)) return []; return e.isDirectory() ? files(dir, f) : /\.[jt]sx?$/.test(e.name) ? [f] : []; });
const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'MemberExpression' && !n.computed ? `${nameOf(n.object)}.${n.property.name}` : '');
const FN = /Function|ObjectMethod|ClassMethod/;
const kids = (n) => Object.entries(n).filter(([k]) => !/^(?:loc|leadingComments|trailingComments|innerComments|extra)$/.test(k)).flatMap(([, v]) => (Array.isArray(v) ? v : [v])).filter((v) => typeof v?.type === 'string');
const some = (n, test) => test(n) || kids(n).some((c) => !FN.test(c.type) && some(c, test));
const EMPTY = /^(?:null|undefined|''|""|``|false|\{\s*\}|\[\s*\]|\s*)$/; const ONE_KIND = /\b(?:status|code|message|name|type|kind)\b|instanceof|===?\s*(?:\d|['"`])/;
const awaits = (n) => n.type === 'AwaitExpression' || kids(n).some((c) => !FN.test(c.type) && awaits(c)); // a `try` that waits for nothing does not catch a request

// Every place that tells of a failure, with the function it is in.
export function tells(text, file) {
  const first = (call) => text.slice(call.arguments[0]?.start ?? 0, call.arguments[0]?.end ?? 0);
  // Besides this line, does anything where the failure is caught reach the person or pass it on?
  const besides = (block, it) => some(block, (n) => n.type === 'ThrowStatement' || (/^(?:Optional)?CallExpression$/.test(n.type) && n !== it && (/(?:^|\.)(?:reject|navigate|push|replace|redirect|signOut|logout)$|handle\w*Err|show\w*Warn/i.test(nameOf(n.callee)) || (/^set[A-Z]/.test(nameOf(n.callee)) && !EMPTY.test(first(n))))) || (n.type === 'AssignmentExpression' && /location/.test(text.slice(n.left.start, n.left.end))));
  let ast; try { ast = parse(text, { sourceType: 'module', plugins: ['jsx', /\.tsx?$/.test(file) ? 'typescript' : 'flow', 'decorators-legacy'], errorRecovery: true }); } catch { return []; }
  const out = [];
  const walk = (n, ctx) => {
    if (!n || typeof n.type !== 'string') return;
    if (FN.test(n.type)) ctx = { ...ctx, fn: n };
    if (n.type === 'TryStatement') { walk(n.block, ctx); if (n.handler) walk(n.handler, awaits(n.block) ? { ...ctx, failed: 'catch', at: n.handler.body } : ctx); walk(n.finalizer, ctx); return; }
    if (n.type === 'CallExpression' && n.callee.property?.name === 'catch') { walk(n.callee, ctx); for (const a of n.arguments) walk(a, { ...ctx, failed: '.catch', at: a.body || a }); return; }
    if (/^Object(?:Property|Method)$/.test(n.type) && n.key?.name === 'onError') { walk(n.type === 'ObjectMethod' ? n.body : n.value, { ...ctx, failed: 'onError', at: n.type === 'ObjectMethod' ? n.body : n.value.body || n.value }); return; }
    if (n.type === 'IfStatement') { const t = text.slice(n.test.start, n.test.end); walk(n.test, ctx); walk(n.consequent, /^!\s*\(?[\w.]+\.ok\b|^\w*error$/i.test(t) && ctx.fn?.async ? { ...ctx, failed: 'if', at: n.consequent } : ctx.failed && (n.alternate || ONE_KIND.test(t)) ? { ...ctx, failed: null } : ctx); walk(n.alternate, ctx.failed ? { ...ctx, failed: null } : ctx); return; }
    if (n.type === 'ExpressionStatement') {
      const call = n.expression.type === 'AwaitExpression' ? n.expression.argument : n.expression; const name = nameOf(call.callee);
      if (ctx.failed && call.type === 'CallExpression' && TELL.test(name) && !EMPTY.test(first(call))) out.push({ alone: !besides(ctx.at, call),  start: n.start, end: n.end, line: n.loc.start.line, name, how: ctx.failed, fn: ctx.fn?.start ?? -1, from: ctx.fn?.loc.start.line ?? n.loc.start.line, to: ctx.fn?.loc.end.line ?? n.loc.end.line });
    }
    for (const c of kids(n)) walk(c, ctx);
  };
  walk(ast.program, {});
  return out.filter((t) => out.filter((x) => x.fn === t.fn).length === 1 && t.alone).map(({ alone, ...t }) => ({ ...t, file }));
}

// The file without that line. A `;` stays, since it may be all that an `if` without braces does.
export const blank = (text, t) => `${text.slice(0, t.start)};${text.slice(t.start + 1, t.end).replace(/[^\n]/g, ' ')}${text.slice(t.end)}`;

// What is kept of one planted fault. Of a held app only how it ended.
export const row = ({ a, of, t, end, fresh }) => ({ repo: a.repo, set: a.set, of, end, ...(a.set === 'open' ? { file: t.file, line: t.line, name: t.name, how: t.how, fresh } : {}) });
const ENDS = ['found', 'doubt', 'known', 'silent', 'none'];

// The report on a run: `all` is what --out keeps.
export function report(all) {
  const odd = all.find((r) => !ENDS.includes(r.end)); if (odd) throw new Error(`a planted fault ended as “${odd.end}”, which is none of ${ENDS.join(', ')}`);
  const count = (list, end) => list.filter((r) => r.end === end).length; const share = (n, of) => `${n} (${Math.round((100 * n) / Math.max(1, of))}%)`; const out = [];
  for (const repo of new Set(all.map((r) => r.repo))) {
    const of = all.filter((r) => r.repo === repo); out.push(`${repo.padEnd(36)} planted ${String(of.length).padStart(2)} of ${String(of[0].of).padEnd(3)}  found ${count(of, 'found')}  doubt ${count(of, 'doubt')}  known ${count(of, 'known')}  silent ${count(of, 'silent')}${count(of, 'none') ? `  NOT TRIED ${count(of, 'none')}: the scan broke or ran out of time` : ''}`);
    if (of[0].set === 'open') for (const r of of) if (r.end === 'silent') out.push(`  silent ${r.file}:${r.line} ${r.name} (${r.how})`);
  }
  const lost = count(all, 'none'); const n = all.length - lost; out.push('', `${n} planted: found ${share(count(all, 'found'), n)}, doubt ${share(count(all, 'doubt'), n)}, known ${share(count(all, 'known'), n)}, silent ${share(count(all, 'silent'), n)}.${lost ? ` ${lost} more NOT TRIED.` : ''}`);
  return out;
}

// Does the scan already say something of the function this line is in?
export const said = (r, t) => [...r.findings.flatMap((f) => [`${f.file}:${f.line}`, f.asks]), ...Object.values(r.where).flat()].some((at) => { const [, file, line] = /^(.*):(\d+)$/.exec(at || '') || []; return file === t.file && line >= t.from && line <= t.to; });

// What the second scan says that the first did not. `fresh` are its new findings.
export function outcome(was, now) {
  if (now.broke || now.stopped) return { end: 'none', fresh: [] };
  const id = (f) => `${f.file}|${f.line}|${f.kind}`; const old = new Set(was.findings.map(id)); const fresh = now.findings.filter((f) => !old.has(id(f)));
  return { fresh, end: fresh.length ? 'found' : Object.entries(now.why).some(([w, c]) => c > (was.why[w] || 0)) ? 'doubt' : 'silent' };
}
// The lines to blank in an app: the same for every build.
export const pick = (repo, all, n) => { const h = (t) => crypto.createHash('sha256').update(`${repo}|${t.file}|${t.line}`).digest('hex'); return [...all].sort((x, y) => (h(x) < h(y) ? -1 : 1)).slice(0, n); };

async function main() {
  const o = options(process.argv.slice(2), { set: 'open', only: '', part: '1/1', per: 8, cache: path.join(os.tmpdir(), 'flowchad-apps'), out: '', minutes: 4 });
  const apps = chosen(o); const start = Date.now();
  const dirs = await pool(apps, (a) => fetchApp(a, o.cache), 6); const base = await pool(apps, (a, i) => scanApp(ROOT, dirs[i], o.minutes));
  const jobs = apps.flatMap((a, i) => {
    const all = files(dirs[i]).flatMap((f) => tells(fs.readFileSync(path.join(dirs[i], f), 'utf8'), f));
    return pick(a.repo, all, a.slow ? Math.ceil(o.per / 2) : o.per).map((t) => ({ a, dir: dirs[i], was: base[i], t, of: all.length }));
  });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plant-'));
  const res = await pool(jobs, async (j, n) => {
    if (j.was.broke || j.was.stopped) return { ...j, end: 'none' }; if (said(j.was, j.t)) return { ...j, end: 'known' };
    const text = fs.readFileSync(path.join(j.dir, j.t.file), 'utf8'); const swap = path.join(tmp, `${n}.txt`); fs.writeFileSync(swap, blank(text, j.t));
    const now = await scanApp(ROOT, j.dir, o.minutes, { SWAP_FILE: fs.realpathSync(path.join(j.dir, j.t.file)), SWAP_TEXT: swap });
    return { ...j, ...outcome(j.was, now) };
  });
  fs.rmSync(tmp, { recursive: true });
  const kept = res.map(row);
  for (const l of report(kept)) console.log(l);
  console.log(`Took ${((Date.now() - start) / 1000).toFixed(0)}s.`); keep(o.out, kept);
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exitCode = 2; });
