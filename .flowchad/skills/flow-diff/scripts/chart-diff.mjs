#!/usr/bin/env node
// chart-diff.mjs — what a change to the flow files did to their state charts: the states and
// transitions added, changed and removed, the shortest path to the value moment before and
// after, and one Mermaid state diagram of both, colored, for a pull request's comment.
//
//   node chart-diff.mjs --before <flows folder> --after <flows folder> [--json] [--most <chars>]
//
// Each side is read by flowfile.mjs (flow-walk/references/flow-files.md); a missing or empty
// folder is a side with no flows. A flow is its file's name, and its chart is the proposal
// (After, or the only chart). A state is its <flow>.<state> id, so a new Mermaid alias is no
// change; a state whose id changed while its words stayed is renamed, and its transitions go
// with it. Prints the comment's section (Markdown), or the diff as JSON with --json.
// Exit: 0 printed, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import { MapError, isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { END, START, proposal, readFlowFiles, scoreFlows } from '../../flow-walk/scripts/flowfile.mjs';

// GitHub renders ```mermaid in comments, classDef and class included. Transitions cannot be
// styled in a state diagram, so their labels carry the mark; states carry it too, so the
// chart reads right where the colors do not.
export const MARK = { added: '+', changed: '~', renamed: '~', removed: '−' };
const CLASS = {
  added: 'fill:#dafbe1,stroke:#1a7f37,stroke-width:2px,color:#0a3622',
  changed: 'fill:#fff8c5,stroke:#9a6700,stroke-width:2px,color:#3b2300',
  removed: 'fill:#ffebe9,stroke:#cf222e,stroke-width:2px,stroke-dasharray:5 4,color:#82071e',
};
export const LEGEND = 'Green **+** added, amber **~** changed, red dashed **−** removed; the rest is as it was.';
// A comment holds at most 65536 characters, and the rest of the check's comment needs room.
export const MOST = 30000;
const STATES = 40; // more than this in one diagram is not read at a glance: the lists stay
const ROWS = 25;

// A state's key: its id, or the chart's own name for a choice, a start or an end.
const keyOf = (chart, id) => {
  if (id === START || id === END) return id;
  const n = chart.nodes.get(id);
  return n.sid || `#${id}`;
};

function statesOf(chart) {
  const out = new Map();
  if (!chart) return out;
  for (const n of chart.nodes.values()) {
    if (n.shape === 'terminal') continue;
    out.set(keyOf(chart, n.id), { key: keyOf(chart, n.id), text: n.text, choice: n.shape === 'decision' });
  }
  return out;
}

// Arrows between the same two states are one transition, their labels together.
function movesOf(chart, rename = new Map()) {
  const out = new Map();
  if (!chart) return out;
  for (const [a, b, label] of chart.edges) {
    const from = rename.get(keyOf(chart, a)) || keyOf(chart, a);
    const to = rename.get(keyOf(chart, b)) || keyOf(chart, b);
    const k = `${from}\u0000${to}`;
    const m = out.get(k) || { from, to, labels: [] };
    if (label && !m.labels.includes(label)) m.labels.push(label);
    out.set(k, m);
  }
  for (const m of out.values()) m.label = m.labels.join(' / ');
  return out;
}

// One chart against another: { states, moves }, each entry with a kind
// (same, added, changed, renamed, removed); a changed or renamed one says what it `was`.
export function diffCharts(before, after) {
  const was = statesOf(before); const now = statesOf(after);
  const gone = [...was.values()].filter((s) => !now.has(s.key));
  // A rename only when the words pair one removed state with one new one; text that
  // two states share ("Loading") proves nothing, so those stay removed plus added.
  const byText = (list) => {
    const m = new Map();
    for (const s of list) if (!s.choice && s.text) m.set(s.text, [...(m.get(s.text) || []), s]);
    return m;
  };
  const goneBy = byText(gone);
  const newBy = byText([...now.values()].filter((s) => !was.has(s.key)));
  const rename = new Map();
  for (const [text, fresh] of newBy) {
    const old = goneBy.get(text);
    if (fresh.length === 1 && old?.length === 1) rename.set(old[0].key, fresh[0].key);
  }
  const renamedFrom = new Map([...rename].map(([a, b]) => [b, a]));
  const states = [];
  for (const s of now.values()) {
    const old = was.get(s.key) || was.get(renamedFrom.get(s.key));
    if (!old) states.push({ ...s, kind: 'added' });
    else if (renamedFrom.has(s.key)) states.push({ ...s, kind: 'renamed', was: old.key });
    else if (old.text !== s.text) states.push({ ...s, kind: 'changed', was: old.text });
    else states.push({ ...s, kind: 'same' });
  }
  for (const s of gone) if (!rename.has(s.key)) states.push({ ...s, kind: 'removed' });
  const mBefore = movesOf(before, rename); const mAfter = movesOf(after);
  const moves = [];
  for (const [k, m] of mAfter) {
    const old = mBefore.get(k);
    if (!old) moves.push({ ...m, kind: 'added' });
    else if (old.label !== m.label) moves.push({ ...m, kind: 'changed', was: old.label });
    else moves.push({ ...m, kind: 'same' });
  }
  for (const [k, m] of mBefore) if (!mAfter.has(k)) moves.push({ ...m, kind: 'removed' });
  return { states, moves };
}

const changed = (d) => [...d.states, ...d.moves].some((x) => x.kind !== 'same');

// The flows of two sides, as readFlowFiles reads them, set against each other. Only the flows
// with a change are returned, each with its shortest path to value on both sides.
export function diffFlows(beforeFlows, afterFlows) {
  const scored = (flows) => new Map(scoreFlows(flows).map((f, i) => {
    const role = proposal(flows[i].charts).role;
    return [f.id, { flow: flows[i], chart: flows[i].charts.find((c) => c.role === role), score: f.charts.find((c) => c.role === role) }];
  }));
  const b = scored(beforeFlows); const a = scored(afterFlows);
  const ids = [...new Set([...a.keys(), ...b.keys()])];
  const steps = (side) => (!side ? null : side.score.value_reachable
    ? { states: side.score.measures.states_to_value, path: side.score.path }
    : { states: null, path: [], why: side.score.value_declared ? 'not reached' : 'no value moment' });
  return ids.map((id) => {
    const before = b.get(id); const after = a.get(id);
    const d = diffCharts(before?.chart || null, after?.chart || null);
    return {
      id, name: (after || before).flow.name,
      status: !before ? 'added' : !after ? 'removed' : 'changed',
      value: (after || before).flow.value_ids,
      before: steps(before), after: steps(after),
      ...d,
    };
  }).filter((f) => changed(f) || f.before?.states !== f.after?.states || String(f.before?.path) !== String(f.after?.path));
}

// Mermaid's own text: a straight quote would end a state's label.
const label = (s) => String(s).replace(/"/g, '”').replace(/\s+/g, ' ').trim();
const cut = (s, most) => (s.length > most ? `${s.slice(0, most).replace(/\s+\S*$/, '')}…` : s);

// The diagram: the after chart, the removed states and transitions with it, every change marked.
export function diagram(flow) {
  const ids = new Map(); const lines = ['stateDiagram-v2'];
  const idOf = (key) => {
    if (key === START || key === END) return '[*]';
    if (!ids.has(key)) ids.set(key, `s${ids.size}`);
    return ids.get(key);
  };
  const classes = { added: [], changed: [], removed: [] };
  for (const s of flow.states) {
    const id = idOf(s.key);
    if (s.choice) { lines.push(`    state ${id} <<choice>>`); continue; }
    const mark = MARK[s.kind] ? `${MARK[s.kind]} ` : '';
    const words = [`${mark}${s.key}`, s.text && cut(s.text, 80),
      s.kind === 'changed' && `was: ${cut(s.was || '(no words)', 80)}`, s.kind === 'renamed' && `was ${s.was}`].filter(Boolean);
    lines.push(`    state "${label(words.join('<br/>'))}" as ${id}`);
    if (s.kind !== 'same') classes[s.kind === 'renamed' ? 'changed' : s.kind].push(id);
  }
  for (const m of flow.moves) {
    const words = m.kind === 'same' ? m.label
      : m.kind === 'changed' ? `~ ${m.label} (was: ${m.was || 'no label'})`
        : `${MARK[m.kind]} ${m.label}`.trim();
    lines.push(`    ${idOf(m.from)} --> ${idOf(m.to)}${words ? ` : ${label(cut(words, 120))}` : ''}`);
  }
  for (const [k, style] of Object.entries(CLASS)) {
    if (!classes[k].length) continue;
    lines.push(`    classDef ${k} ${style}`, `    class ${classes[k].join(',')} ${k}`);
  }
  return lines.join('\n');
}

const tick = (k) => (k === START ? 'start' : k === END ? 'end' : `\`${k}\``);
const stepsText = (s) => (!s ? 'no flow' : s.states === null ? s.why : `${s.states} ${s.states === 1 ? 'state' : 'states'}`);

// The comment's section for every flow that changed, under `most` characters: past it a
// flow's diagram is left out, then the flow itself, and the section says so.
export function flowSection(flows, { most = MOST } = {}) {
  if (!flows.length) return '';
  const head = ['#### Flows', '', LEGEND, ''];
  const blocks = flows.map((f) => {
    const lines = [`**${f.name}** (\`${f.id}\`)${f.status === 'added' ? ', a new flow' : f.status === 'removed' ? ', removed' : ''}`, ''];
    const v = f.value.length ? ` (${f.value.map(tick).join(', ')})` : '';
    const none = [f.before, f.after].every((x) => !x || x.why === 'no value moment');
    lines.push(none ? 'No value moment is declared, so there is no path to count.' : `Shortest path to the value moment${v}: ${stepsText(f.before)} before, ${stepsText(f.after)} after.`, '');
    if (f.after?.path?.length) lines.push(`Now: ${f.after.path.map((p) => `\`${p}\``).join(' → ')}`, '');
    const list = [];
    for (const s of f.states.filter((x) => x.kind !== 'same' && !x.choice)) {
      list.push(`- ${MARK[s.kind]} ${s.kind === 'renamed' ? `${tick(s.key)}, renamed from ${tick(s.was)}` : `${tick(s.key)} ${s.kind}${s.kind === 'changed' ? `: “${cut(s.text, 120)}”, was “${cut(s.was, 120)}”` : ''}`}`);
    }
    for (const m of f.moves.filter((x) => x.kind !== 'same')) {
      const what = m.kind === 'changed' ? `: “${cut(m.label, 120)}”, was “${cut(m.was || '', 120)}”` : m.label ? ` (“${cut(m.label, 120)}”)` : '';
      list.push(`- ${MARK[m.kind]} ${tick(m.from)} → ${tick(m.to)} ${m.kind}${what}`);
    }
    const rows = list.length > ROWS ? [...list.slice(0, ROWS), `- and ${list.length - ROWS} more`] : list;
    const words = rows.map((r) => r.replace(/</g, '&lt;'));
    const shown = f.states.length;
    const chart = shown > STATES
      ? [`The diagram is left out: ${shown} states are more than ${STATES}, too many to read in a comment.`, '']
      : ['```mermaid', diagram(f), '```', ''];
    return { full: [...lines, ...chart, ...words, ''].join('\n'), bare: [...lines, 'The diagram is left out to keep the comment under GitHub’s limit.', '', ...words, ''].join('\n') };
  });
  const out = [...head]; let size = out.join('\n').length; let left = 0;
  for (const [i, b] of blocks.entries()) {
    const room = most - size - 200;
    if (b.full.length <= room) { out.push(b.full); size += b.full.length + 1; } else if (b.bare.length <= room) { out.push(b.bare); size += b.bare.length + 1; } else { left = blocks.length - i; break; }
  }
  if (left) out.push(`And ${left} more ${left === 1 ? 'flow' : 'flows'} changed, left out to keep the comment under GitHub’s limit.`, '');
  return out.join('\n');
}

// A folder of flow files, or none: a side with no flows.
export function readSide(dir) {
  if (!dir || !fs.existsSync(dir) || !fs.readdirSync(dir).some((n) => n.endsWith('.md'))) return [];
  try { return readFlowFiles([dir]); } catch (e) {
    if (e instanceof MapError && /no file has a stateDiagram/.test(e.message)) return [];
    throw e;
  }
}

// The section from two folders; a chart that cannot be read is said, never thrown.
export function sectionOf(beforeDir, afterDir, opts) {
  try { return flowSection(diffFlows(readSide(beforeDir), readSide(afterDir)), opts); } catch (e) {
    if (!(e instanceof MapError)) throw e;
    return `#### Flows\n\nThe flow files could not be compared: ${String(e.message).replace(/</g, '&lt;')}\n`;
  }
}

function main(argv) {
  const given = (n) => { const i = argv.indexOf(`--${n}`); return i < 0 ? null : argv[i + 1]; };
  if (!given('before') || !given('after')) throw new MapError('usage: chart-diff.mjs --before <flows folder> --after <flows folder> [--json] [--most <chars>]');
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(diffFlows(readSide(given('before')), readSide(given('after'))), null, 1)}\n`);
    return;
  }
  process.stdout.write(sectionOf(given('before'), given('after'), { most: Number(given('most')) || MOST }) || 'No flow changed.\n');
}

if (isCommand(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`chart-diff: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
