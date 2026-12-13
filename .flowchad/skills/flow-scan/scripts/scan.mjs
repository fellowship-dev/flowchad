#!/usr/bin/env node
// scan.mjs — what in this web app leaves a person stuck, misled or untold when
// a request fails, is slow or comes back empty? A ranked list, from the code
// alone: no model call, nothing to install, nothing of the repository is run.
//
//   node scan.mjs <repo> [--json] [--html <out.html>] [--top <n>] [--minutes <n>]
//
// The questions, the ranking and the limits are in ../SKILL.md.
//
// Exit: 0 scanned, 1 not an app it understands, 2 bad input, 3 the scan itself broke. Node built-ins and
// the parser in vendor/.

import fs from 'node:fs';
import path from 'node:path';
import { MapError, isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { page } from './page.mjs';
import { Scan } from './rules.mjs';
import { at, plain, Repo } from './source.mjs';

export const RULES = {
  1: 'A failed request nobody is told about',
  2: 'A default shown as if it were the truth',
  3: 'A screen left busy after a failure',
  4: 'A form that can be sent twice',
  5: 'A part of a screen nothing can show',
  6: 'A link to a page that is not there',
  7: 'A failure swallowed after a person acts',
  8: 'An empty form saved over the real thing',
};

// Harm to the person, 1 to 5, times three when what they are about to do cannot be taken back, times how many
// screens reach it: each doubling adds a quarter, up to twice as much. So no number of screens lifts a missing
// piece above the same piece missing beside “Delete”.
export const FINAL_TIMES = 3;
export const rank = (f) => Math.round(f.harm * (f.final ? FINAL_TIMES : 1) * Math.min(2, 1 + Math.log2(Math.max(1, f.screens.length)) / 4) * 10) / 10;
export const worse = (a, b) => b.score - a.score || b.harm - a.harm || (a.sure > b.sure) - (a.sure < b.sure) || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
// Listed apart, and not ranked: a small part missing beside nothing that is final, or a silence the code explains.
const apart = (f) => f.kind === 'blank';
const HARM = { 5: 'the person is stuck or told something false about what they did', 4: 'something the person did, or is told, is wrong', 3: 'something the person needs is missing or done twice', 2: 'a smaller thing fails without a word', 1: 'a detail is missing' };

export const MINUTES = 10;
export function scan(root, minutes = MINUTES) {
  const start = Date.now(); const end = start + minutes * 60_000;
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new MapError(`not a folder: ${root}`);
  const repo = new Repo(root, start + (end - start) / 4); const s = new Scan(repo, { start, end }).run();
  const ui = [...repo.deps].filter((d) => /^(?:react|preact|@preact\/signals(?:-react)?|@tanstack\/react-query|swr|next|react-router(?:-dom)?|@tanstack\/react-router)$/.test(d)).sort();
  const read = {
    files: repo.modules.size, left: [...repo.left].map(([why, list]) => ({ why, count: list.reduce((n, x) => n + x.count, 0), where: list.map((x) => x.file) })), unfollowed: repo.unfollowed, unread: repo.unread, other: { ...repo.other }, libraries: ui,
    components: s.components, handlers: s.seen.handlers, screens: new Set(s.found.leaves.flatMap((r) => r.path)).size, asks: s.asks.all, followed: s.asks.led, links: s.linked,
    stopped: s.went.over || repo.unreached ? { minutes, took: Math.round((Date.now() - start) / 6000) / 10, shown: s.went.looked, pressed: s.went.pressed, unreached: repo.unreached } : null,
  };
  const all = [...s.findings.values()].map((f) => ({
    rule: f.rule, title: RULES[f.rule], kind: f.kind, says: f.says, file: f.file, line: f.line, code: f.lines, component: f.component || null,
    screens: f.screens.slice().sort(), sure: f.sure, harm: f.harm, final: !!f.final, score: rank(f), note: f.note || f.also || (f.at.size > 1 ? `the same in this function at line${f.at.size > 2 ? 's' : ''} ${[...f.at].filter((n) => n !== f.line).sort((a, b) => a - b).join(', ')}` : null), asks: f.asks ? at(f.asks) : null, by: f.by || null,
    why: `${HARM[f.harm][0].toUpperCase()}${HARM[f.harm].slice(1)} (harm ${f.harm} of 5)${f.final ? `, times ${FINAL_TIMES} because ${f.kind === 'over' ? 'what was there is lost' : `“${f.act}” cannot be taken back`}` : ''}, ${f.screens.length === 1 ? 'on 1 screen' : f.screens.length ? `on ${f.screens.length} screens` : 'on no screen the scan could name, counted as 1'}.`,
  })).sort(worse);
  const unsure = [...s.unsure].map(([why, where]) => ({ why, count: where.size, where: [...where].sort() }));
  if (s.asks.all > s.asks.led) unsure.push({ why: 'a request no screen or handler led the scan to', count: s.asks.all - s.asks.led, where: s.asks.lost });
  return { repo: path.basename(path.resolve(root)), read, trouble: trouble(read, s), findings: all.filter((f) => !apart(f)), aside: all.filter(apart), unsure };
}

// Why an empty list would be a lie here, or null.
function trouble(read, s) {
  const foreign = Object.entries(read.other).sort((a, b) => b[1] - a[1])[0];
  if (!read.files) return `No JavaScript or TypeScript was read${foreign ? `: this looks like ${foreign[0]} (${foreign[1]} files)` : ''}.`;
  if (foreign && foreign[1] > s.components) return `Most of its screens are ${foreign[0]} (${foreign[1]} files), which the scan does not read.`;
  if (!s.components && !s.seen.handlers) return 'No React or Preact component and no page script was found.';
  if (read.unread.filter((u) => !/\.json$/.test(u.file)).length > read.files) return 'More files failed to parse than were read.';
  if (!read.asks && !s.seen.requests.size) return 'No request to a server was found, so there is no failure to follow.' + (s.asks.theirs ? ` ${many(s.asks.theirs, 'place')} that ask one are in folders named as a server names them, and no screen led there.` : '');
  if (!s.seen.requests.size && !s.seen.queries) return `${read.asks} places ask a server, and the scan could not reach any of them from a screen.`;
  return null;
}

const some = (list, max = 3) => `${list.slice(0, max).join(', ')}${list.length > max ? ` and ${list.length - max} more` : ''}`;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export function readLines(r) {
  const { read: x } = r; const out = [];
  out.push(`Read ${many(x.files, 'file')}: ${many(x.components, 'component')}, ${many(x.handlers, 'handler')}, ${many(x.screens, 'screen')}${x.libraries.length ? ` (${x.libraries.join(', ')})` : ''}.`);
  out.push(`Followed ${x.followed} of the ${many(x.asks, 'place')} that ask a server.${x.asks > 7 && x.followed * 2 < x.asks ? ' That is less than half: a short list here says little about this app.' : ''}`);
  if (x.stopped) out.push(`Stopped after ${many(x.stopped.minutes, 'minute')}, the time it was given (--minutes)${x.stopped.took > x.stopped.minutes * 1.05 && x.stopped.minutes >= 1 ? `, and ${x.stopped.took} in all` : ''}. ${x.stopped.unreached ? `${many(x.stopped.unreached, 'file')} not opened. ` : ''}Of ${many(x.components, 'component')}, the most used first, it saw what ${x.stopped.shown} show and what happens when a person uses ${x.stopped.pressed}. The rest is not judged.`);
  if (x.left.length) out.push(`Left out ${many(x.left.reduce((n, l) => n + l.count, 0), 'file')}: ${x.left.map((l) => `${l.count} ${l.why} (${some(l.where)})`).join('; ')}.`);
  if (x.unfollowed.length) out.push(`Not followed: ${many(x.unfollowed.length, 'link')} to a file or folder elsewhere (${some(x.unfollowed, 5)}).`);
  const other = Object.entries(x.other); if (other.length) out.push(`Not read: ${other.map(([k, n]) => `${n} ${k}`).join(', ')}.`);
  if (x.unread.length) out.push(`Could not read: ${x.unread.slice(0, 5).map((u) => `${u.file} (${u.why})`).join('; ')}${x.unread.length > 5 ? `; and ${x.unread.length - 5} more` : ''}.`);
  return out.map(plain);
}

// Every line may hold words of the repository, so every line is made plain here, at the last moment.
const print = (lines) => lines.map(plain).join('\n');
function report(r, top) {
  const out = [r.repo, '', ...readLines(r), ''];
  if (r.trouble) return print([...out, `Not scanned. ${r.trouble}`]);
  out.push(r.findings.length ? `${many(r.findings.length, 'fault')}, worst first.` : 'No fault found by these eight rules. That is not a promise that there is none.' + (r.unsure.length ? ' What it could not tell is below.' : ''), '');
  r.findings.slice(0, top).forEach((f, i) => {
    out.push(`${i + 1}. ${f.says}`, `   ${f.file}:${f.line}${f.component ? `  <${f.component}>` : ''}`);
    for (const l of f.code.slice(0, 3)) out.push(`   ${String(l.n).padStart(5)} | ${l.s}`);
    out.push(`   Screens: ${f.screens.length ? f.screens.slice(0, 4).join(', ') + (f.screens.length > 4 ? ` and ${f.screens.length - 4} more` : '') : 'none named'}. How sure: ${f.sure}. Rule ${f.rule}. Score ${f.score}.`, `   ${f.why}${f.note ? ` ${f.note[0].toUpperCase()}${f.note.slice(1)}.` : ''}`, '');
  });
  if (r.findings.length > top) out.push(`${many(r.findings.length - top, 'more fault')}: use --top, --json or --html.`, '');
  if (r.aside.length) out.push(`Apart: ${many(r.aside.length, 'part')} of a screen quietly missing when a request fails. Often meant; listed in --json and --html.`);
  for (const u of r.unsure) out.push(`Could not tell: ${u.why} (${u.count}): ${some(u.where)}.`);
  return print(out);
}

function main(argv) {
  const o = { repo: null, json: false, html: null, top: 15, minutes: MINUTES };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; const next = () => { const v = argv[++i]; if (v === undefined || v.startsWith('--')) throw new MapError(`${a} needs a value`); return v; };
    if (a === '--json') o.json = true; else if (a === '--html') o.html = next(); else if (a === '--top') { o.top = Number(next()); if (!Number.isInteger(o.top) || o.top < 1) throw new MapError('--top needs a whole number'); } else if (a === '--minutes') { o.minutes = Number(next()); if (!(o.minutes > 0)) throw new MapError('--minutes needs a number above 0'); } else if (a.startsWith('--')) throw new MapError(`unknown option ${a}`); else if (o.repo === null) o.repo = a; else throw new MapError('one repository at a time');
  }
  if (!o.repo) throw new MapError('usage: node scan.mjs <repo> [--json] [--html <out.html>] [--top <n>] [--minutes <n>]');
  const r = scan(o.repo, o.minutes);
  if (o.html) fs.writeFileSync(o.html, page(r));
  process.stdout.write(`${o.json ? JSON.stringify(r, null, 2).replace(/[\u007f-\uffff]/g, (c) => (plain(c) === c ? c : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)) : report(r, o.top)}\n`);
  if (r.trouble) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`scan: ${e.message}\n`); process.exitCode = 2; } else { process.stderr.write(`scan: it broke on this repository, so nothing was judged: ${plain(e?.stack || e)}\n`); process.exitCode = 3; }
  }
}
