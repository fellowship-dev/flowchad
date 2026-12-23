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
// reading and the measures are flowfile.mjs's and flowmap.mjs's. A YAML flow has
// no chart: its top-level name, url and priority are listed, with the command
// that draws one. Once <id>.map.md or <id>.md has a chart, <id>.yml is the same
// flow and is not listed again. A Markdown file with no chart is notes, and is
// left out. One folder is read; the page says which.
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
import { MapError, extractMermaid, isCommand, mapResults, valueMoment } from '../../flow-walk/scripts/flowmap.mjs';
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
const unquote = (v) => v.replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2');
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

function pathToValue(kind, c) {
  const m = c.measures;
  const to = !c.value_reachable ? 'not reached'
    : kind === 'flow map' ? `${count(m.screens_to_value, 'screen')}, ${count(m.decisions_to_value, 'decision')}, ${count(m.waits, 'wait')}`
      : count(m.states_to_value, 'state');
  return m.dead_ends ? `${to}, ${count(m.dead_ends, 'dead end')}` : to;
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
    const value = valueMoment(text);
    return { kind: 'steps', id, name: topLevel(text, 'name') || id, value_moment: value && unquote(value), url: topLevel(text, 'url'), priority: topLevel(text, 'priority'), charts: [] };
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
    const entry = { file: name, anchor: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), source: `[\`${name}\`](${href(path.join(folder, name))})` };
    let flow;
    try { flow = readFlow(file); } catch (e) {
      // the system's messages carry the path it was given: on the page, the place in the folder
      const message = oneLine(String(e.message).split(path.resolve(file)).join(name).split(file).join(name));
      unreadable.push({ file: name, message });
      flow = { kind: 'unreadable', name, message, charts: [] };
    }
    if (!flow) continue;
    if (!steps) drawn.add(name.replace(/(\.map)?\.md$/, ''));
    flows.push({ ...entry, ...flow });
  }
  flows.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const cell = (s) => oneLine(s).replace(/\|/g, '\\|');
  const main = (f) => proposal(f.charts);
  const draw = (f) => `\`/flow-diagram ${f.id} --save-map\``;
  const lines = [
    MARKER,
    '# User flows',
    '',
    `Every user flow in [\`${path.basename(folder)}/\`](${href(folder) || '.'}/), with its chart when it has one. This page is made from those files: change a flow file and make the page again with \`/flow-diagram --page\`. Do not edit it here.`,
    '',
    '| Flow | Kind | Value moment | Path to value |',
    '| --- | --- | --- | --- |',
  ];
  for (const f of flows) {
    const [kind, value, to] = f.kind === 'unreadable' ? ['could not be read', '—', '—']
      : f.kind === 'steps' ? ['steps only, no chart yet', f.value_moment || 'not declared', `draw it: ${draw(f)}`]
        : [f.kind, f.value_moment || 'not declared', pathToValue(f.kind, main(f))];
    lines.push(`| [${cell(f.name)}](#${f.anchor}) | ${kind} | ${cell(value)} | ${cell(to)} |`);
  }
  for (const f of flows) {
    lines.push('', `<a id="${f.anchor}"></a>`, `## ${oneLine(f.name)}`, '');
    if (f.kind === 'unreadable') {
      lines.push(`Could not be read: ${f.message}`, '', `Fix ${f.source} and make this page again.`);
      continue;
    }
    lines.push(`**Value moment:** ${f.value_moment || 'not declared'}`, '');
    if (f.kind === 'steps') {
      const facts = ['Steps only, no chart yet', f.url && `starts at \`${f.url}\``, f.priority && `priority ${f.priority}`, f.source].filter(Boolean);
      lines.push(facts.join(' · '), '', `Draw its chart with ${draw(f)}.`);
      continue;
    }
    lines.push(`${f.kind[0].toUpperCase()}${f.kind.slice(1)} · path to value: ${pathToValue(f.kind, main(f))} · ${f.source}`);
    for (const c of f.charts) {
      if (c.role !== 'now') lines.push('', `### ${c.role[0].toUpperCase()}${c.role.slice(1)}`);
      lines.push('', '```mermaid', c.src.replace(/\r?\n$/, ''), '```');
    }
  }
  return { page: lines.join('\n') + '\n', flows, unreadable };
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
  const { page, flows, unreadable } = buildPage(dir, out);
  if (!flows.length) throw new MapError(`no flow files in ${dir} (*.md with a chart, *.map.md, *.yml)`);
  if (check) {
    const have = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
    if (have === null) process.stderr.write(`flows-page: ${out} is missing: run flows-page.mjs without --check and commit it\n`);
    else if (have !== page) process.stderr.write(`flows-page: ${out} is out of date, a flow file changed: run flows-page.mjs without --check and commit it\n`);
    else process.stdout.write(`Flows page: ${out} is up to date · ${count(flows.length, 'flow')}\n`);
    if (have !== page) process.exitCode = 1;
  } else {
    if (!force && fs.existsSync(out) && !fs.readFileSync(out, 'utf8').startsWith(MARKER)) throw new MapError(`${out} was not written by this command: move it, or write over it with --force`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, page);
    process.stdout.write(`Flows page: ${out} · ${count(flows.length, 'flow')}${unreadable.length ? `, ${unreadable.length} could not be read` : ''}\n`);
  }
  for (const u of unreadable) process.stderr.write(`flows-page: ${path.join(dir, u.file)}: ${u.message}\n`);
  if (unreadable.length) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`flows-page: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
