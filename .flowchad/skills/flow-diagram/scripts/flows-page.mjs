#!/usr/bin/env node
// flows-page.mjs — one Markdown page with every flow of a folder, each with its
// chart, for a person to open (GitHub draws the Mermaid blocks). No browser, no
// model call, no network.
//
//   node flows-page.mjs [<flows folder>] [--out <page.md>] [--check] [--force]
//
// The folder (default .flowchad/flows) may hold state-chart flow files (*.md,
// flow-walk/references/flow-files.md), flow maps (*.map.md, flow-maps.md) and
// YAML step flows (*.yml). Charts are copied as their files have them; the
// reading and the measures are flowfile.mjs's and flowmap.mjs's. The index and
// the sections are the flows that have a chart. A YAML flow has no chart: it is
// one line (its top-level name, linked to its file) in one short list at the end
// of the page, under the command that draws one. Once <id>.map.md or <id>.md has
// a chart, <id>.yml is the same flow and is not listed again. A Markdown file
// with no chart is notes, and is left out. One folder is read; the page says which.
//
// A flowchart that marks its value moment (:::value or `class x value`) and gives
// that class no look of its own is printed with one more line, VALUE_STYLE, so
// the step stands out. The flow file is not changed. State charts are printed as
// they are: their value moment is named on the **Value moment:** line, not in the chart.
//
// The page (default .flowchad/FLOWS.md) is the same bytes for the same flows.
//
//   --check   write nothing; exit 1 when the page is missing or out of date
//   --force   write over a file at --out that this command did not write
//
// A file that cannot be read is on the page with the reason, and the exit is 1.
// Exit: 0 written (or up to date), 1 check failed or a flow could not be read,
// 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { MapError, extractMermaid, isCommand, mapResults, valueMarks } from '../../flow-walk/scripts/flowmap.mjs';
import { parseFlowFile, proposal, scoreChart } from '../../flow-walk/scripts/flowfile.mjs';

const FLOW_FILE = /\.(md|ya?ml)$/;
const STEPS_FILE = /\.ya?ml$/;
// The first line of every page: how the command knows a page is its own.
export const MARKER = '<!-- Made by flows-page.mjs from the flow files. Change them and run it again; do not edit this page. -->';
// Where a path really is, also when its last parts do not exist yet.
const real = (p) => {
  const abs = path.resolve(p);
  try { return fs.realpathSync(abs); } catch { const up = path.dirname(abs); return up === abs ? abs : path.join(real(up), path.basename(abs)); }
};
// A thick green border and nothing else: no fill and no text colour, so it reads
// on GitHub's light and dark themes alike.
export const VALUE_STYLE = 'classDef value stroke:#2da44e,stroke-width:4px';
export const STEPS_ANCHOR = 'step-lists-with-no-chart';
// A `#` inside quotes is part of the value; after them, or after a bare value, it starts a comment.
const unquote = (v) => {
  const quoted = v.trim().match(/^(["'])(.*?)\1\s*(?:#.*)?$/);
  return quoted ? quoted[2] : v.replace(/\s+#.*$/, '').trim();
};
// The chart as the page prints it: as its file has it, plus VALUE_STYLE when a
// flowchart marks a value node and does not style that class itself.
export function withValueStyle(src) {
  const code = src.replace(/%%.*$/gm, '');
  if (!/^\s*(flowchart|graph)\b/m.test(code)) return src;
  if (!/:::value(?![\w-])/.test(code) && !/^\s*class\s+[\w,\s]+?\s+value\s*;?\s*$/m.test(code)) return src;
  if (/^\s*classDef\s+(?:[\w-]+\s*,\s*)*value(?![\w-])/m.test(code)) return src;
  const lines = src.replace(/\s+$/, '').split('\n');
  return [...lines, lines[lines.length - 1].match(/^\s*/)[0] + VALUE_STYLE].join('\n');
}
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

function pathToValue(kind, c) {
  const m = c.measures;
  const to = !c.value_reachable ? 'not reached'
    : kind === 'flow map' ? `${count(m.screens_to_value, 'screen')}, ${count(m.decisions_to_value, 'decision')}, ${count(m.waits, 'wait')}`
      : count(m.states_to_value, 'state');
  const marks = kind === 'flow map' ? valueMarks(c.map) : ''; // more than one value node: the path is to one of them
  return `${m.dead_ends ? `${to}, ${count(m.dead_ends, 'dead end')}` : to}${marks ? `; ${marks}` : ''}`;
}

const mapFlow = (text, id) => {
  const r = mapResults(text, id);
  return { kind: 'flow map', name: r.name, value_moment: r.value_moment, charts: [{ role: 'now', src: extractMermaid(text).replace(/\r\n/g, '\n'), ...r }] };
};

// Only the top-level `key: value` lines: there is no YAML parser here.
const topLevel = (text, key) => {
  const v = text.match(new RegExp(`^${key}:[ \\t]*(\\S.*)$`, 'm'))?.[1];
  return (v && unquote(v)) || null;
};

// One flow, or null for notes. Throws what the parsers throw.
export function readFlow(file) {
  const name = path.basename(file);
  const text = fs.readFileSync(file, 'utf8');
  if (STEPS_FILE.test(name)) {
    const id = name.replace(STEPS_FILE, '');
    return { kind: 'steps', id, name: topLevel(text, 'name') || id, charts: [] };
  }
  if (name.endsWith('.map.md')) return mapFlow(text, name.slice(0, -'.map.md'.length));
  const id = name.slice(0, -'.md'.length);
  const flow = parseFlowFile(text, id);
  if (!flow) return /^\s*```mermaid\s*$/m.test(text) ? mapFlow(text, id) : null; // a flow chart in a plain .md is a map
  const charts = flow.charts.map((c) => ({ role: c.role, src: c.src, ...scoreChart(c, flow.value_ids) }));
  return { kind: 'state chart', name: flow.name, value_moment: flow.value_moment, charts };
}

// The page for this folder, as it would be written to `out` (links are relative to it).
export function buildPage(dir, out) {
  const flows = []; const unreadable = []; const drawn = new Set();
  const from = real(path.dirname(out)); const folder = real(dir);
  const href = (to) => encodeURI(path.relative(from, to).split(path.sep).join('/'));
  // the page itself may sit in the folder: it is not a flow
  const names = fs.readdirSync(dir).filter((f) => FLOW_FILE.test(f) && path.join(folder, f) !== real(out)).sort();
  // charts first, so a YAML flow knows whether its chart is drawn
  for (const name of [...names.filter((f) => !STEPS_FILE.test(f)), ...names.filter((f) => STEPS_FILE.test(f))]) {
    const steps = STEPS_FILE.test(name);
    if (steps && drawn.has(name.replace(STEPS_FILE, ''))) continue;
    const file = path.join(dir, name);
    const to = href(path.join(folder, name));
    const entry = { file: name, anchor: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), href: to, source: `[\`${name}\`](${to})` };
    let flow;
    try { flow = readFlow(file); } catch (e) {
      // the system's messages carry the path it was given: on the page, the place in the folder
      const message = oneLine(String(e.message).split(path.resolve(file)).join(name).split(file).join(name));
      unreadable.push({ file: name, message });
      flow = { kind: 'unreadable', name, message, charts: [] };
    }
    if (!flow) continue;
    if (!steps && flow.kind !== 'unreadable') drawn.add(name.replace(/(\.map)?\.md$/, '')); // a file nobody could read drew nothing
    flows.push({ ...entry, ...flow });
  }
  flows.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  // a file that could not be read stays with the charts, at the top, whatever its kind
  const lists = flows.filter((f) => f.kind === 'steps');
  const charted = flows.filter((f) => f.kind !== 'steps').map((f) => ({ ...f, charts: f.charts.map((c) => { const as = c.src.replace(/\r?\n$/, ''); return { ...c, as, shown: withValueStyle(as) }; }) }));
  const cell = (s) => oneLine(s).replace(/\|/g, '\\|');
  const main = (f) => proposal(f.charts);
  const lines = [
    MARKER,
    '# User flows',
    '',
    `The user flows in [\`${path.basename(folder)}/\`](${href(folder) || '.'}/) that have a chart, each with its chart.${lists.length ? ` Step lists with no chart are [at the end](#${STEPS_ANCHOR}).` : ''} This page is made from those files: change a flow file and make the page again with \`/flow-diagram --page\`. Do not edit it here.`,
  ];
  if (charted.length) lines.push('', '| Flow | Kind | Value moment | Path to value |', '| --- | --- | --- | --- |');
  for (const f of charted) {
    const [kind, value, to] = f.kind === 'unreadable' ? ['could not be read', '—', '—']
      : [f.kind, f.value_moment || 'not declared', pathToValue(f.kind, main(f))];
    lines.push(`| [${cell(f.name)}](#${f.anchor}) | ${kind} | ${cell(value)} | ${cell(to)} |`);
  }
  if (charted.some((f) => f.charts.some((c) => c.shown !== c.as))) lines.push('', 'In a chart, the step with the thick green border is the value moment.');
  for (const f of charted) {
    lines.push('', `<a id="${f.anchor}"></a>`, `## ${oneLine(f.name)}`, '');
    if (f.kind === 'unreadable') {
      lines.push(`Could not be read: ${f.message}`, '', `Fix ${f.source} and make this page again.`);
      continue;
    }
    lines.push(`**Value moment:** ${f.value_moment || 'not declared'}`, '');
    lines.push(`${f.kind[0].toUpperCase()}${f.kind.slice(1)} · path to value: ${pathToValue(f.kind, main(f))} · ${f.source}`);
    for (const c of f.charts) {
      if (c.role !== 'now') lines.push('', `### ${c.role[0].toUpperCase()}${c.role.slice(1)}`);
      lines.push('', '```mermaid', c.shown, '```');
    }
  }
  if (lists.length) {
    lines.push('', `<a id="${STEPS_ANCHOR}"></a>`, '## Step lists with no chart', '',
      'These files list the steps of a flow and have no chart. `/flow-diagram <id> --save-map` draws one, where `<id>` is the file name without its ending. A check that is not a user flow can stay as it is.', '');
    const text = (s) => oneLine(s).replace(/[\\[\]]/g, '\\$&');
    for (const f of lists) lines.push(f.name === f.id ? `- [\`${f.id}\`](${f.href})` : `- [${text(f.name)}](${f.href}) (\`${f.id}\`)`);
  }
  return { page: lines.join('\n') + '\n', flows, lists, unreadable };
}

function main(argv) {
  const paths = []; let out = '.flowchad/FLOWS.md'; let check = false; let force = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') { if (argv[i + 1] === undefined) throw new MapError('--out needs a value'); out = argv[++i]; }
    else if (argv[i] === '--check') check = true;
    else if (argv[i] === '--force') force = true;
    else if (argv[i].startsWith('--')) throw new MapError(`unknown option ${argv[i]}`);
    else paths.push(argv[i]);
  }
  if (paths.length > 1) throw new MapError('usage: flows-page.mjs [<flows folder>] [--out <page.md>] [--check] [--force]');
  const dir = paths[0] || '.flowchad/flows';
  if (!fs.existsSync(dir)) throw new MapError(`not found: ${dir}`);
  if (!fs.statSync(dir).isDirectory()) throw new MapError(`not a folder: ${dir}`);
  const { page, flows, lists, unreadable } = buildPage(dir, out);
  // what is on the page: the flows with a chart (or a file that should have one), then the step lists
  const counted = `${count(flows.length - lists.length, 'flow')}${lists.length ? `, ${count(lists.length, 'step list')} with no chart` : ''}`;
  if (!flows.length) throw new MapError(`no flow files in ${dir} (*.md with a chart, *.map.md, *.yml)`);
  if (check) {
    const have = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
    if (have === null) process.stderr.write(`flows-page: ${out} is missing: run flows-page.mjs without --check and commit it\n`);
    else if (have !== page) process.stderr.write(`flows-page: ${out} is out of date, a flow file changed: run flows-page.mjs without --check and commit it\n`);
    else process.stdout.write(`Flows page: ${out} is up to date · ${counted}\n`);
    if (have !== page) process.exitCode = 1;
  } else {
    if (!force && fs.existsSync(out) && !fs.readFileSync(out, 'utf8').startsWith(MARKER)) throw new MapError(`${out} was not written by this command: move it, or write over it with --force`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, page);
    process.stdout.write(`Flows page: ${out} · ${counted}${unreadable.length ? `, ${unreadable.length} could not be read` : ''}\n`);
  }
  for (const u of unreadable) process.stderr.write(`flows-page: ${path.join(dir, u.file)}: ${u.message}\n`);
  if (unreadable.length) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`flows-page: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
