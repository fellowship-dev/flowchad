#!/usr/bin/env node
// run.mjs — the scan on real React apps it was not built on, each pinned to a commit.
//
//   node tests/apps/run.mjs [--set open|held|all] [--only <text>] [--part <i/n>] [--base <flowchad checkout>]
//                           [--cache <dir>] [--out <file.json>] [--minutes <n>]
//
// Prints one line for each app: time, places followed, findings, doubts. With --base, the
// same apps are scanned by that checkout too, and what differs is printed, finding by finding.
// `held` apps are for one blind reading: the run prints their counts and never their findings.
// Nothing of an app is installed or run. Node built-ins, tar and the network (first run only).
//
// Exit: 0 every app was scanned, 3 an app could not be fetched or the scan broke on it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../..');
export const loadApps = () => JSON.parse(fs.readFileSync(path.join(HERE, 'apps.json'), 'utf8'));
export const options = (argv, o) => {
  for (let i = 0; i < argv.length; i++) { const k = argv[i].replace(/^--/, ''); if (!argv[i].startsWith('--') || !(k in o) || argv[i + 1] === undefined) throw new Error(`unknown or empty option: ${argv[i]}`); o[k] = typeof o[k] === 'number' ? Number(argv[++i]) : argv[++i]; }
  return o;
};

const sh = (cmd, args, opts = {}) => new Promise((done) => {
  const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] }); const out = []; let err = '';
  p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => { err += d; });
  p.on('error', (e) => done({ code: -1, out: '', err: String(e) })); p.on('close', (code) => done({ code, out: Buffer.concat(out).toString('utf8'), err }));
});

// The apps asked for; `part` "2/6" is the second of six shares, for a run spread over machines.
export function chosen({ set, only, part }) {
  const all = loadApps().filter((a) => (set === 'all' || a.set === set) && a.repo.toLowerCase().includes(only.toLowerCase())); const [i, of] = part.split('/').map(Number);
  if (!(i >= 1 && i <= of)) throw new Error(`--part ${part}: a share such as 2/6`);
  return all.filter((_, n) => n % of === i - 1);
}

// As many at once as there are cores; the results keep the order of the list.
export async function pool(list, run, width = os.availableParallelism()) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await run(list[i], i); } }));
  return out;
}

export async function fetchApp({ repo, sha }, cache) {
  const dir = path.join(cache, `${repo.replace('/', '__')}@${sha.slice(0, 12)}`); if (fs.existsSync(dir)) return dir;
  fs.mkdirSync(cache, { recursive: true }); const part = fs.mkdtempSync(path.join(cache, 'part-'));
  for (let turn = 0; ; turn++) {
    try {
      const r = await fetch(`https://codeload.github.com/${repo}/tar.gz/${sha}`); if (!r.ok) throw new Error(`${repo}: ${r.status}`);
      fs.writeFileSync(`${part}.tgz`, Buffer.from(await r.arrayBuffer()));
      const t = await sh('tar', ['xzf', `${part}.tgz`, '-C', part, '--strip-components', '1']); if (t.code) throw new Error(`${repo}: tar ${t.err.slice(0, 200)}`);
      fs.rmSync(`${part}.tgz`); fs.renameSync(part, dir); return dir;
    } catch (e) { if (turn === 2) throw e; await new Promise((r) => setTimeout(r, 2000 * (turn + 1))); }
  }
}

// What a finding is, whatever its words or its line: the same fault under two builds has one key.
export const keyOf = (f) => crypto.createHash('sha256').update([f.file, f.kind, f.rule, f.asks?.replace(/:\d+$/, ''), f.code.map((l) => l.s.trim()).join('\n')].join('|')).digest('hex').slice(0, 12);

export async function scanApp(build, dir, minutes = 5, swap = null) {
  const start = Date.now();
  const r = await sh('node', [...(swap ? ['--import', pathToFileURL(path.join(HERE, 'swap.mjs')).href] : []), path.join(build, '.flowchad/skills/flow-scan/scripts/scan.mjs'), dir, '--json', '--minutes', String(minutes)], { env: { ...process.env, ...swap } });
  const ms = Date.now() - start; if (![0, 1, 4].includes(r.code)) return { ms, broke: r.err.slice(0, 600) || `exit ${r.code}` };
  const j = JSON.parse(r.out); const count = (k) => j.unsure.reduce((n, u) => n + u[k], 0);
  return {
    ms, trouble: j.trouble, stopped: !!j.read.stopped, files: j.read.files, components: j.read.components, asks: j.read.asks, followed: j.read.followed, outside: j.read.outside.length, doubts: count('count'),
    why: Object.fromEntries(j.unsure.map((u) => [u.why, u.count])), where: Object.fromEntries(j.unsure.map((u) => [u.why, u.where])), findings: [...j.findings, ...j.aside.map((f) => ({ ...f, aside: true }))].map((f) => ({ key: keyOf(f), rule: f.rule, kind: f.kind, says: f.says, file: f.file, line: f.line, harm: f.harm, score: f.score, sure: f.sure, asks: f.asks, ...(f.aside ? { aside: true } : {}) })),
  };
}

const line = (name, r) => (r.broke ? `${name}  BROKE ${r.broke.split('\n')[0]}` : `${name.padEnd(36)} ${(r.ms / 1000).toFixed(1).padStart(6)}s  followed ${String(r.followed).padStart(4)} of ${String(r.asks).padEnd(4)}  findings ${String(r.findings.filter((f) => !f.aside).length).padStart(3)}  apart ${String(r.findings.filter((f) => f.aside).length).padStart(3)}  doubts ${String(r.doubts).padStart(4)}${r.stopped ? '  STOPPED EARLY: not comparable' : ''}${r.trouble ? `  ${r.trouble}` : ''}`);
export function differ(was, now) {
  const has = (list, f) => list.some((x) => x.key === f.key);
  return { gone: was.findings.filter((f) => !has(now.findings, f)), fresh: now.findings.filter((f) => !has(was.findings, f)) };
}

// What may be written down: of a held app its counts and the keys that tell findings apart, and nothing that can be read.
export const veiled = (all) => Object.fromEntries(Object.entries(all).map(([repo, x]) => { if (x.set !== 'held') return [repo, x]; const bare = (r) => r && { ...r, ...(r.broke ? { broke: 'not said for a held app' } : { where: {}, trouble: r.trouble ? 'the scan could not judge it' : null, findings: r.findings.map((f) => ({ key: f.key, ...(f.aside ? { aside: true } : {}) })) }) }; return [repo, { ...x, now: bare(x.now), was: bare(x.was) }]; }));

// The report on a run: `all` is what --out keeps, by repository.
export function report(all) {
  const out = []; const sum = { apps: 0, asks: 0, followed: 0, findings: 0, doubts: 0 };
  for (const [repo, { set, now, was }] of Object.entries(all)) {
    if (!now) { out.push(`${repo}  NOT FETCHED`); continue; }
    out.push(line(repo, now)); if (now.broke) continue;
    sum.apps++; for (const k of ['asks', 'followed', 'doubts']) sum[k] += now[k]; sum.findings += now.findings.filter((f) => !f.aside).length;
    if (!was) continue; if (was.broke) { out.push(`  base broke: ${was.broke.split('\n')[0]}`); continue; }
    if (now.ms > was.ms * 1.5 && now.ms - was.ms > 3000) out.push(`  SLOWER: ${(was.ms / 1000).toFixed(1)}s before`);
    const d = differ(was, now); if (was.followed !== now.followed || was.doubts !== now.doubts) out.push(`  was: followed ${was.followed}, doubts ${was.doubts}`);
    if (set === 'held') { if (d.gone.length || d.fresh.length) out.push(`  held: ${d.gone.length} gone, ${d.fresh.length} new`); continue; }
    for (const [mark, list] of [['-', d.gone], ['+', d.fresh]]) for (const f of list) out.push(`  ${mark} ${f.file}:${f.line} [${f.kind}${f.aside ? ', apart' : ''}] ${f.says}`);
  }
  out.push('', `${sum.apps} apps: followed ${sum.followed} of ${sum.asks} places that ask a server (${Math.round((100 * sum.followed) / Math.max(1, sum.asks))}%), ${sum.findings} findings, ${sum.doubts} doubts.`);
  return out;
}
export const keep = (file, data) => { if (file) { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 1)); } };

async function main() {
  const o = options(process.argv.slice(2), { set: 'open', only: '', part: '1/1', base: '', cache: path.join(os.tmpdir(), 'flowchad-apps'), out: '', minutes: 5 });
  const apps = chosen(o); if (!apps.length) throw new Error('no app matches'); const start = Date.now();
  const dirs = await pool(apps, (a) => fetchApp(a, o.cache).catch((e) => { console.error(e.message); return null; }), 6);
  const jobs = apps.flatMap((a, i) => (dirs[i] ? [['now', ROOT], ...(o.base ? [['was', path.resolve(o.base)]] : [])].map(([name, build]) => ({ a, dir: dirs[i], name, build })) : []));
  let all = Object.fromEntries(apps.map((a) => [a.repo, { sha: a.sha, set: a.set }]));
  await pool(jobs, async (j) => { all[j.a.repo][j.name] = await scanApp(j.build, j.dir, o.minutes); });
  all = veiled(all); for (const l of report(all)) console.log(l);
  console.log(`Took ${((Date.now() - start) / 1000).toFixed(0)}s.`); keep(o.out, all);
  process.exitCode = Object.values(all).some((x) => !x.now || x.now.broke) ? 3 : 0;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exitCode = 2; });
