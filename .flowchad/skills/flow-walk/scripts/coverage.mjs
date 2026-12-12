#!/usr/bin/env node
// coverage.mjs — which states of the flow files are built, and which of those
// has a walk been in?
//
//   node coverage.mjs <file.md | folder>... --source <file | folder>...
//                     [--walk <results.json | folder>]... [--flow <id>]
//                     [--marker <data-attribute>] [--json] [--check]
//
// Reads the proposal of each flow (After, or the only chart). The format and
// what each answer means are in references/flow-files.md, "What is built".
//
//   --source  the product's code, without its tests: a test that names a state
//             does not build it
//   --walk    walk records of this build; without one, nothing is said about walks
//   --flow    report this flow only; the others are still read
//   --check   exit 1 when the code does not name a state it should, no walk was
//             in one, or the files and the code disagree
//
// Exit: 0 read, 1 gaps with --check, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MapError } from './flowmap.mjs';
import { ID_PATTERN, proposal, readFlowFiles } from './flowfile.mjs';
import { MARKER } from './state.mjs';

const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage']);

function filesUnder(p, skip = SKIP) {
  if (!fs.existsSync(p)) throw new MapError(`not found: ${p}`);
  if (!fs.statSync(p).isDirectory()) return [p];
  return fs.readdirSync(p, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => {
    if (e.name.startsWith('.') || (e.isDirectory() && skip.has(e.name))) return [];
    return e.isDirectory() ? filesUnder(path.join(p, e.name), skip) : e.isFile() ? [path.join(p, e.name)] : [];
  });
}

// The line of each place in a text, asked for in order: counts on from the last
// answer, so a file with thousands of ids is read once and not once for each.
function lineCounter(text) {
  let line = 1; let nl = text.indexOf('\n');
  return (at) => {
    while (nl !== -1 && nl < at) { line++; nl = text.indexOf('\n', nl + 1); }
    return line;
  };
}

// What the code says: `named` has every state id written whole in quotes, `set`
// those written straight into the marker, each with the first place it is found.
// An id put together from parts is not found. A selector, [data-flow-state="..."],
// looks for a state and does not build it.
export function readSources(paths, { marker = MARKER } = {}) {
  if (!/^data-[a-z0-9-]+$/.test(marker)) throw new MapError(`not a marker attribute: ${marker} (write data-something)`);
  const key = marker.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const quoted = new RegExp(`(\\\\?["'\`])(${ID_PATTERN})\\1`, 'g');
  // No two runs of spaces side by side here: on a long run they try every split.
  const marked = new RegExp(`(?:${marker}["']?\\s*[=,:]|dataset\\.${key}\\s*=)\\s*(?:\\{\\s*)?\\\\?["'\`]\\s*(${ID_PATTERN})\\s*\\\\?["'\`]`, 'g');
  const bare = new RegExp(`(?<=\\s)${marker}=(${ID_PATTERN})(?=[\\s/>])`, 'g');
  const selector = new RegExp(`\\[\\s*${marker}\\s*[~|^$*]?=[^\\]]{0,200}\\]`, 'g');
  const named = new Map(); const set = new Map(); let read = 0;
  for (const f of new Set(paths.flatMap((p) => filesUnder(p)))) {
    if (f.endsWith('.md')) continue; // prose about a state does not build it
    let text;
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { throw new MapError(`cannot read ${f}: ${e.message}`); }
    text = text.replace(selector, (m) => m.replace(/[^\n]/g, ' '));
    if (text.includes('\0')) continue;
    read++;
    const note = (map, pattern, group) => {
      const lineAt = lineCounter(text);
      for (const m of text.matchAll(pattern)) if (!map.has(m[group])) map.set(m[group], `${f}:${lineAt(m.index)}`);
    };
    note(named, quoted, 2);
    for (const map of [named, set]) { note(map, marked, 1); note(map, bare, 1); }
  }
  if (!read) throw new MapError(`no code to read in ${paths.join(', ')}`);
  return { named, set };
}

// The states a walk was in: the step passed, and the page named the state the
// step expected.
export function readWalks(paths) {
  const files = paths.flatMap((p) => filesUnder(p, new Set()).filter((f) => f === p || path.basename(f) === 'results.json'));
  if (!files.length) throw new MapError(`no results.json in ${paths.join(', ')}`);
  const walked = new Set();
  for (const f of files) {
    let r;
    try { r = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw new MapError(`${f}: ${e.message}`); }
    if (!r || !Array.isArray(r.steps)) throw new MapError(`${f} is not a walk record: it has no steps`);
    for (const s of r.steps) if (s?.status === 'pass' && s.state?.expected && s.state.seen === s.state.expected) walked.add(s.state.seen);
  }
  return walked;
}

// "**Not built**; today the link answers 404" is not built. "Lines today; the
// tick: not built" is built in part, so the state should be in the code.
const notBuilt = (cell) => /^\W*not built\b/i.test(cell);
// An email or a line of text for an agent: no page can name it.
const offPage = (cell) => /^\W*not on a page\b/i.test(cell);

// One answer for each state, and where the files and the code disagree.
export function coverFlows(flows, { named, set }, walked = null) {
  const known = new Set(flows.flatMap((f) => f.charts.flatMap((c) => [
    ...[...c.nodes.values()].map((n) => n.sid), ...(c.states || []).map((s) => s.id)])));
  const out = flows.map((f) => {
    const chart = proposal(f.charts);
    const cells = new Map((chart.states || []).map((s) => [s.id, s.code]));
    const ids = new Set([...[...chart.nodes.values()].map((n) => n.sid).filter(Boolean), ...cells.keys()]);
    return {
      id: f.id, name: f.name,
      // a state drawn without an id cannot be looked for, so it is a gap by its label
      unnamed: [...chart.nodes.values()].filter((n) => n.shape === 'screen' && !n.sid).map((n) => n.label),
      states: [...ids].map((id) => {
        const at = named.get(id) || null;
        const cell = cells.get(id) || '';
        const been = !!walked?.has(id); // a walk was there: built, however the code writes the id
        const answer = notBuilt(cell) ? (at || been ? 'marked not built, in the code' : 'not built')
          : been ? 'walked' : offPage(cell) ? 'not on a page'
            : !at ? 'not named in the code' : walked ? 'not walked' : 'in the code';
        return { id, answer, at };
      }),
    };
  });
  const unknown = [...set].filter(([id]) => !known.has(id)).map(([id, at]) => ({ id, at }));
  for (const id of walked || []) if (!known.has(id) && !set.has(id)) unknown.push({ id, at: 'a walk' });
  return { flows: out, unknown };
}

const GAPS = ['not named in the code', 'not walked', 'marked not built, in the code'];
export const gapsIn = ({ flows, unknown }) => flows.reduce((n, f) => n + f.unnamed.length + f.states.filter((s) => GAPS.includes(s.answer)).length, unknown.length);

// ---------- command line ----------

export function report(covered) {
  const out = []; const total = new Map();
  for (const f of covered.flows) {
    out.push(`${f.id}: ${f.name}`);
    for (const answer of ['walked', 'in the code', 'not walked', 'marked not built, in the code', 'not named in the code', 'not built', 'not on a page']) {
      const states = f.states.filter((s) => s.answer === answer);
      if (!states.length) continue;
      total.set(answer, (total.get(answer) || 0) + states.length);
      out.push(`  ${GAPS.includes(answer) ? '!' : ' '} ${answer}: ${states.map((s) => s.id).join(', ')}`);
    }
    if (f.unnamed.length) {
      total.set('without an id', (total.get('without an id') || 0) + f.unnamed.length);
      out.push(`  ! without an id: ${f.unnamed.map((l) => `"${l}"`).join(', ')}`);
    }
    out.push('');
  }
  for (const u of covered.unknown) out.push(`! ${u.at} ${u.at === 'a walk' ? 'was in' : 'sets'} ${u.id}, which no flow file has`);
  if (covered.flows.every((f) => f.states.every((s) => !s.at && s.answer !== 'walked'))) out.push('The code names no state at all: the page has to say which one it is in before this can tell built from not built.');
  const states = covered.flows.reduce((n, f) => n + f.states.length + f.unnamed.length, 0);
  out.push(`${covered.flows.length} flows · ${states} states · ${[...total].map(([a, n]) => `${n} ${a}`).join(' · ')}`);
  return out.join('\n') + '\n';
}

function main(argv) {
  const files = []; const sources = []; const walks = []; let only = null; let marker; let json = false; let check = false;
  for (let i = 0; i < argv.length; i++) {
    const next = () => { if (argv[i + 1] === undefined) throw new MapError(`${argv[i]} needs a value`); return argv[++i]; };
    if (argv[i] === '--source') sources.push(next());
    else if (argv[i] === '--walk') walks.push(next());
    else if (argv[i] === '--flow') only = next();
    else if (argv[i] === '--marker') marker = next();
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--check') check = true;
    else if (argv[i].startsWith('--')) throw new MapError(`unknown option ${argv[i]}`);
    else files.push(argv[i]);
  }
  if (!files.length || !sources.length) throw new MapError('usage: coverage.mjs <file.md | folder>... --source <file | folder>... [--walk <results.json | folder>] [--flow <id>] [--marker <data-attribute>] [--json] [--check]');
  const covered = coverFlows(readFlowFiles(files), readSources(sources, { marker }), walks.length ? readWalks(walks) : null);
  if (only) {
    covered.flows = covered.flows.filter((f) => f.id === only);
    if (!covered.flows.length) throw new MapError(`no flow is called ${only}`);
  }
  process.stdout.write(json ? JSON.stringify(covered, null, 2) + '\n' : report(covered));
  if (check && gapsIn(covered)) process.exitCode = 1;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`coverage: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
