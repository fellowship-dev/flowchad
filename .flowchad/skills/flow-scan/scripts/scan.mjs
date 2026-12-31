#!/usr/bin/env node
// scan.mjs — what in this web app leaves a person stuck, misled or untold when
// a request fails, is slow or comes back empty? A ranked list, from the code
// alone: no model call, nothing to install, nothing of the repository is run.
//
//   node scan.mjs [repo] [--json] [--html <out.html>] [--top <n>] [--minutes <n>] [--doubts]
//
// The questions, the ranking and the limits are in ../SKILL.md.
//
// Exit: 0 scanned, with faults or with none, 1 not an app it understands, 2 bad input, 3 the scan itself broke,
// 4 scanned in part: time ran out or a file could not be read. Node built-ins and the parser in vendor/.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { page } from './page.mjs';
import { Scan, TOO_LARGE, worth } from './rules.mjs';
import { at, plain, Repo, TEMPLATE } from './source.mjs';

const USAGE = 'usage: flowchad [folder] [--json] [--html <out.html>] [--top <n>] [--minutes <n>] [--doubts]\nReads the source of a React app (this folder when none is named) and lists what leaves a person stuck, misled or untold. Nothing is installed or run, and nothing leaves the machine.';
class BadInput extends Error {} // this skill runs with no other skill beside it, so it borrows nothing from them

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
export function scan(root, minutes = MINUTES, say = undefined) {
  const start = Date.now(); const end = start + minutes * 60_000;
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new BadInput(`not a folder: ${root}`);
  say?.('Reading the source. A large app can take minutes.');
  const repo = new Repo(root, start + (end - start) / 4); const s = new Scan(repo, { start, end, say }).run();
  const ui = [...repo.deps].filter((d) => /^(?:react|preact|@preact\/signals(?:-react)?|@tanstack\/react-query|swr|next|react-router(?:-dom)?|@tanstack\/react-router)$/.test(d)).sort();
  const read = {
    files: repo.modules.size, left: [...repo.left].map(([why, list]) => ({ why, count: list.reduce((n, x) => n + x.count, 0), where: list.map((x) => x.file) })), unfollowed: repo.unfollowed, unread: repo.unread, other: { ...repo.other }, libraries: ui,
    components: s.components, handlers: s.seen.handlers, screens: new Set(s.found.leaves.flatMap((r) => r.path)).size, asks: s.asks.all, followed: s.asks.led, offScreen: s.asks.off, ownServer: s.asks.own, outside: s.outside, links: s.linked,
    stopped: s.went.over || repo.unreached ? { minutes, took: Math.round((Date.now() - start) / 6000) / 10, shown: s.went.looked, pressed: s.went.pressed, unreached: repo.unreached, cut: [...s.went.cut] } : null,
  };
  const all = [...s.findings.values()].map((f) => ({
    rule: f.rule, title: RULES[f.rule], kind: f.kind, says: f.says, file: f.file, line: f.line, code: f.lines, component: f.component || null,
    screens: f.screens.slice().sort(), sure: f.sure, harm: f.harm, final: !!f.final, score: rank(f), note: f.note || f.also || (f.at.size > 1 ? `the same in this function at line${f.at.size > 2 ? 's' : ''} ${[...f.at].filter((n) => n !== f.line).sort((a, b) => a - b).join(', ')}` : null), asks: f.asks ? at(f.asks) : null, by: f.by || null, usedAt: f.usedAt || null,
    why: `${HARM[f.harm][0].toUpperCase()}${HARM[f.harm].slice(1)} (harm ${f.harm} of 5)${f.final ? `, times ${FINAL_TIMES} because ${f.kind === 'over' ? 'what was there is lost' : `“${f.act}” cannot be taken back`}` : ''}, ${f.screens.length === 1 ? 'on 1 screen' : f.screens.length ? `on ${f.screens.length} screens` : 'on no screen the scan could name, counted as 1'}.`,
  })).sort(worse);
  // The doubts, those most worth a look first: what was tried before what was not, what changes something before what only reads.
  const first = (a, b) => worth(a.why) - worth(b.why) || b.writes - a.writes || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  const doubts = [...s.unsure].flatMap(([why, places]) => [...places.values()].map((p) => ({ why, ...p }))).sort(first);
  const unsure = [...new Set(doubts.map((d) => d.why))].map((why) => { const of = doubts.filter((d) => d.why === why); return { why, count: of.length, changes: of.filter((d) => d.writes).length, where: of.map((d) => d.at) }; });
  const findings = all.filter((f) => !apart(f)); const why = trouble(read, s);
  return { repo: path.basename(path.resolve(root)), headline: headline(read, findings, why), read, trouble: why, findings, aside: all.filter(apart), look: doubts.slice(0, 5).map((d) => ({ at: d.at, why: d.why })), unsure };
}

// One fault in many places is one thing to read: the worst of them in full, the others as a line each. They are the
// same when they say the same of other things. Of what cannot be taken back, “Delete order” and “Delete account” are two.
const pattern = (f) => [f.rule, f.kind, f.final, f.final ? f.says : f.says.replace(/ It runs after .*$/, '').replace(/“[^”]*”/g, '“”').replace('if “” fails', 'if the request fails').replace('answers “” with', 'answers with').replace(/ \([\w$.]+\)/g, '')].join('|');
export function alike(findings) {
  const out = new Map(); for (const f of findings) { const k = pattern(f); if (out.has(k)) out.get(k).more.push(f); else out.set(k, { first: f, more: [] }); }
  return [...out.values()];
}
// Where to go for it: the last place on the way to the request that is part of a component. The request itself often
// stands in a file that all screens share, and so does the button.
export const place = (f) => f.usedAt || `${f.file}:${f.line}`;
export const usedAt = (f) => (place(f).startsWith(`${f.file}:`) ? '' : `Used at ${place(f)}.`);
// A fault among others that say the same: only what is its own.
export const short = (f) => { const after = / It runs after (.*?)\.?$/.exec(f.says)?.[1]; const [named] = f.says.match(/“[^”]*”/) || []; const [fn] = f.says.match(/\([\w$.]+\)/) || []; return [named || fn?.slice(1, -1) || f.component || 'here', after && after !== `pressing ${named}` ? `after ${after}` : ''].filter(Boolean).join(', '); };

// The one place that says how the scan went, for the terminal, the page and the JSON: what was looked for and what
// was found, never that the app is fine.
const broken = (read) => read.unread.filter((u) => !/\.json$/.test(u.file) && u.why !== TEMPLATE).length;
function headline(read, findings, why) {
  if (why) return { kind: 'trouble', partial: false, text: `Not scanned. ${why}` };
  const n = read.followed; const cut = [read.stopped && 'it ran out of time', broken(read) && `${many(broken(read), 'file')} could not be read`].filter(Boolean);
  const found = findings.length ? `${many(findings.length, 'fault')} found, worst first.` : `None of the ${Object.keys(RULES).length} faults this looks for was found in ${n < read.asks ? `the ${n} it could follow of ${read.asks} places that ask a server` : `${many(n, 'place that asks', 'places that ask')} a server`}.`;
  return { kind: findings.length ? 'faults' : 'none', partial: cut.length > 0, text: `${found}${cut.length ? ` Only a part was scanned: ${cut.join(', and ')}.` : ''} It reads source only and can miss some: walk the flow to be sure.` };
}
const screens = (read) => Object.entries(read.other).filter(([k]) => k !== 'MDX');

// Why an empty list would be a lie here, or null.
function trouble(read, s) {
  const foreign = screens(read).sort((a, b) => b[1] - a[1])[0];
  if (!read.files) return `No JavaScript or TypeScript was read${foreign ? `: this looks like ${foreign[0]} (${foreign[1]} files)` : ''}.`;
  if (foreign && foreign[1] > s.components) return `Most of its screens are ${foreign[0]} (${foreign[1]} files), which the scan does not read.`;
  if (!s.components && !s.seen.handlers) return 'No React or Preact component and no page script was found.';
  if (broken(read) > read.files) return 'More files failed to parse than were read.';
  if (!read.asks && !s.seen.requests.size) return 'No request to a server was found, so there is no failure to follow.' + (read.offScreen ? ` ${many(read.offScreen, 'place that asks', 'places that ask')} one ${read.offScreen === 1 ? 'is' : 'are'} in code for a server or in scripts, and no screen led there.` : '');
  // A part given up as too large is said here as well: the doubts are not printed under this line.
  const large = [...s.unsure].filter(([why]) => TOO_LARGE.test(why)).flatMap(([, places]) => [...places.values()].map((p) => p.at)).sort();
  if (!s.seen.requests.size && !s.seen.queries) return `${many(read.asks, 'place')} in it ${read.asks === 1 ? 'asks' : 'ask'} a server, and the scan could not reach any from a screen${large.length ? `: ${many(large.length, 'part')} of it ${large.length === 1 ? 'was' : 'were'} too large to work through (${some(large)})` : ''}.`;
  return null;
}

const some = (list, max = 3) => `${list.slice(0, max).join(', ')}${list.length > max ? ` and ${list.length - max} more` : ''}`;
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const NO_SCREENS = ' A screen here is a page address (a route) found in the source. None was found, so a fault says where it is in the code and not on which screen, and how many screens it touches does not count in the order.';
const OTHER_PATHS = ' That counts page addresses (routes). A fault below can also name a path traced another way, such as through a layout.';
// A layout is no screen of its own and still leads to paths, so a fault can name some where no screen was counted.
const named = (r) => r.read.screens > 0 || [...r.findings, ...r.aside].some((f) => f.screens.length);
// What the number and the order mean, once, above the first fault: rank() in words.
export const orderLine = (r) => (r.findings.length ? `The highest score first: the harm to a person, 1 to 5, times ${FINAL_TIMES} when what they are doing cannot be undone${named(r) ? ', plus a quarter each time the number of screens it is on doubles, up to twice as much' : ''}.` : '');
export function readLines(r) {
  const { read: x } = r; const out = [];
  out.push(`Read ${many(x.files, 'file')}: ${many(x.components, 'component')}, ${many(x.handlers, 'handler')}, ${many(x.screens, 'screen')}${x.libraries.length ? ` (${x.libraries.join(', ')})` : ''}.${x.screens ? '' : named(r) ? OTHER_PATHS : NO_SCREENS}`);
  out.push(`Followed ${x.followed} of the ${many(x.asks, 'place that asks', 'places that ask')} a server.${x.ownServer ? ` Also followed, and not in that count: ${many(x.ownServer, 'place that calls', 'places that call')} a server function of its own (“use server”).` : ''}${x.offScreen ? ` Not counted: ${x.offScreen} in code for a server or in scripts, where no screen led.` : ''}${x.asks > 7 && x.followed * 2 < x.asks ? ' That is less than half: a short list here says little about this app.' : ''}`);
  out.push(x.outside.length ? `Not followed: ${many(x.outside.length, 'call')} through packages or clients it does not know, as far as it can tell them apart (${some(x.outside.map((c) => `${c.call} at ${c.at}`), 5)}).` : 'Calls through packages or clients it does not know are not followed; it recognised none here.');
  if (x.stopped) out.push(`Stopped after ${many(x.stopped.minutes, 'minute')}, the time it was given (--minutes)${x.stopped.took > x.stopped.minutes * 1.05 && x.stopped.minutes >= 1 ? `, and ${x.stopped.took} in all` : ''}. ${x.stopped.unreached ? `${many(x.stopped.unreached, 'file or folder', 'files or folders')} not opened. ` : ''}Of ${many(x.components, 'component')}, the most used first, it saw what ${x.stopped.shown} show and what happens when a person uses ${x.stopped.pressed}. The rest is not judged.${x.stopped.cut.length ? ` Given up on the way: ${x.stopped.cut.join(', ')}.` : ''}`);
  if (x.left.length) out.push(`Left out ${many(x.left.reduce((n, l) => n + l.count, 0), 'file')}: ${x.left.map((l) => `${l.count} ${l.why} (${some(l.where)})`).join('; ')}.`);
  if (x.unfollowed.length) out.push(`Not followed: ${many(x.unfollowed.length, 'link')} to a file or folder elsewhere (${some(x.unfollowed, 5)}).`);
  const other = Object.entries(x.other); if (other.length) out.push(`Not read: ${other.map(([k, n]) => `${n} ${k}`).join(', ')}.`);
  if (x.unread.length) out.push(`Could not read: ${x.unread.slice(0, 5).map((u) => `${u.file} (${u.why})`).join('; ')}${x.unread.length > 5 ? `; and ${x.unread.length - 5} more` : ''}.`);
  return out;
}

// The doubts: how many and the five most worth a look, or all of them by reason.
export function doubtLines(r, all) {
  if (!r.unsure.length) return []; const sum = (k) => r.unsure.reduce((n, u) => n + u[k], 0); const n = sum('count');
  return [`Could not tell: ${many(n, 'place')}${sum('changes') ? `, ${sum('changes')} of them where something is changed or removed` : ''}.${all || n <= r.look.length ? '' : ` The ${r.look.length} most worth a look (--doubts and --json give all):`}`,
    ...(all ? r.unsure.map((u) => `${u.why} (${u.count}): ${u.where.join(', ')}`) : r.look.map((d) => `${d.at}: ${d.why}`))];
}

// What is listed apart, and why: a few are told one by one, more are only counted.
export const FEW = 5;
export const apartLine = (r) => `${many(r.aside.length, 'place')} where a failure is not told. Often meant, so not ranked`;

// Every line may hold words of the repository, so every line is made plain here, at the last moment.
const print = (lines) => lines.map(plain).join('\n');
const SAME = 8; // how many of the others the terminal names
function report(r, top, doubts) {
  const [read, followed, ...rest] = readLines(r); const out = [r.repo, '', read, followed, '', r.headline.text];
  if (r.trouble) return print([...out, '', ...rest]);
  if (orderLine(r)) out.push(orderLine(r));
  out.push('');
  const all = alike(r.findings);
  all.slice(0, top).forEach(({ first: f, more }, i) => {
    out.push(`${i + 1}. ${f.says}`, ...(usedAt(f) ? [`   ${usedAt(f)}`] : []), `   ${f.file}:${f.line}${f.component ? `  <${f.component}>` : ''}`);
    for (const l of f.code.slice(0, 3)) out.push(`   ${String(l.n).padStart(5)} | ${l.s}`);
    out.push(`   ${f.screens.length ? `Screens: ${f.screens.slice(0, 4).join(', ')}${f.screens.length > 4 ? ` and ${f.screens.length - 4} more` : ''}. ` : named(r) ? 'No screen was traced to it. ' : ''}How sure: ${f.sure}. Score ${f.score}. Rule ${f.rule}: ${f.title.toLowerCase()}.`, `   ${f.why}${f.note ? ` ${f.note[0].toUpperCase()}${f.note.slice(1)}.` : ''}`);
    if (more.length) out.push(`   The same ${more.length === 1 ? 'in 1 more place' : `in ${more.length} more places`}:`, ...more.slice(0, SAME).map((x) => `     ${short(x)}: ${place(x)}`), ...(more.length > SAME ? [`     and ${more.length - SAME} more: use --json or --html.`] : []));
    out.push('');
  });
  const more = all.slice(top).reduce((n, g) => n + 1 + g.more.length, 0); if (more) out.push(`${many(more, 'more fault')}: use --top, --json or --html.`, '');
  if (r.aside.length) out.push(...(r.aside.length > FEW ? [`Apart: ${apartLine(r)}; listed in --json and --html.`] : [`Apart: ${apartLine(r)}:`, ...r.aside.map((f) => `   ${place(f)}: ${f.says}`)]));
  doubtLines(r, doubts).forEach((l, i) => out.push(i ? `   ${l}` : l));
  out.push('', ...rest);
  return print(out);
}

function main(argv) {
  const o = { repo: null, json: false, html: null, top: 15, minutes: MINUTES, doubts: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; const next = () => { const v = argv[++i]; if (v === undefined || v.startsWith('--')) throw new BadInput(`${a} needs a value`); return v; };
    if (a === '--help' || a === '-h') o.help = true; else if (a === '--json' || a === '--doubts') o[a.slice(2)] = true; else if (a === '--html') o.html = next(); else if (a === '--top') { o.top = Number(next()); if (!Number.isInteger(o.top) || o.top < 1) throw new BadInput('--top needs a whole number'); } else if (a === '--minutes') { o.minutes = Number(next()); if (!(o.minutes > 0)) throw new BadInput('--minutes needs a number above 0'); } else if (a.startsWith('--')) throw new BadInput(`unknown option ${a}\n${USAGE}`); else if (o.repo === null) o.repo = a; else throw new BadInput('one repository at a time');
  }
  if (o.help) { process.stdout.write(`${USAGE}\n`); return; }
  o.repo ??= '.';
  const folder = (p) => fs.existsSync(p) && fs.statSync(p).isDirectory(); if (o.html && !folder(path.dirname(o.html))) throw new BadInput(`no folder ${path.dirname(o.html)} to write ${path.basename(o.html)} in`);
  if (o.html && folder(o.html)) throw new BadInput(`${o.html} is a folder: --html needs the name of a file`);
  // A large app takes minutes: a terminal shows how far it is on one line, and anything else gets a plain line now and then.
  const { stderr } = process; const tty = stderr.isTTY; let last = 0; const say = (text) => { if (Date.now() - last > (tty ? 200 : 15_000)) { last = Date.now(); stderr.write(tty ? `\r\x1b[K${text}` : `${text}\n`); } };
  const r = scan(o.repo, o.minutes, say); if (tty && last) stderr.write('\r\x1b[K');
  if (o.html) { fs.writeFileSync(o.html, page(r, o.doubts)); stderr.write(`The page is in ${o.html}\n`); }
  process.stdout.write(`${o.json ? JSON.stringify(r, null, 2).replace(/[\u007f-\uffff]/g, (c) => (plain(c) === c ? c : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)) : report(r, o.top, o.doubts)}\n`);
  process.exitCode = r.trouble ? 1 : r.headline.partial ? 4 : 0;
}

// Also through a linked skill folder or npx's link to it. An import is not a run.
const isCommand = () => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isCommand()) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof BadInput) { process.stderr.write(`scan: ${e.message}\n`); process.exitCode = 2; } else { process.stderr.write(`scan: it broke on this repository, so nothing was judged: ${plain(e?.stack || e)}\n`); process.exitCode = 3; }
  }
}
