#!/usr/bin/env node
// flowfile.mjs — read flow files (a state chart, its tables and its open
// decisions, in one Markdown file), score each chart, and say where the chart
// and the tables disagree.
//
//   node flowfile.mjs <file.md | folder>... [--value <state id>]...
//                     [--out <folder>] [--json] [--check]
//
// The format is references/flow-files.md. Give the whole folder when the flows
// point at each other: an exit to a state no file defines is reported.
//
//   --value   count to this state in charts whose file names no value moment;
//             a trial, it does not declare one
//   --out     write <flow>.<before|after|now>.results.json for each chart, the
//             gate's input (kind: "map")
//   --check   exit 1 when a chart and its tables disagree
//
// Exit: 0 read, 1 disagreements with --check, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MapError, START, END, isStateChart, measureMap, parseStateChart } from './flowmap.mjs';

const ID = /^[a-z0-9]+\.[a-z0-9_]+$/;
const ID_IN_TEXT = /\b[a-z0-9]+\.[a-z0-9_]+\b/g;
const ticked = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((x) => ID.test(x));
// who moves the flow on: the person the flow is about, or anything else
const PERSON = /^(you\b|(the |your )?(agent|person|user|visitor)\b)/i;

// ---------- reading ----------

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());

function tableAfter(lines, i) {
  while (i < lines.length && !lines[i].startsWith('|')) { if (/^#{1,6} /.test(lines[i])) return []; i++; }
  const rows = [];
  for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(cells(lines[i]));
  return rows.slice(2);
}

const roleOf = (text) => {
  const m = text.match(/\b(before|after)\b/i);
  return m ? m[1].toLowerCase() : null;
};

// Cells hold state ids in backticks, "a / b" for several. A cell in words ("any",
// "back") cannot be compared: `partial` keeps the states whose rows are only
// partly readable, so nothing is reported about what those words may cover.
function transitions(rows) {
  const out = []; const partial = { from: new Set(), to: new Set() };
  for (const [from = '', to = '', cause = ''] of rows) {
    const froms = ticked(from);
    if (!froms.length && /^\(?start\)?$/i.test(from)) froms.push(START);
    const tos = to.split(/\s+\/\s+/);
    const actor = cause.replace(/`[^`]*`/g, '').match(/^([^:;]*)/)[1].trim();
    if (!froms.length) for (const id of ticked(to)) partial.to.add(id);
    for (const f of froms) {
      for (const t of tos) {
        const ids = ticked(t);
        if (!ids.length) partial.from.add(f);
        for (const id of ids) out.push({ from: f, to: id, person: PERSON.test(actor), cause });
      }
    }
  }
  return { list: out, partial };
}

function decisions(text) {
  const out = [];
  const heads = [...text.matchAll(/^\*\*([A-Z]+-\d+)\. ([\s\S]+?)\*\*/gm)];
  heads.forEach((h, i) => {
    const body = text.slice(h.index + h[0].length, heads[i + 1]?.index).split(/^## /m)[0];
    const decided = body.match(/^\*{0,2}Decided:?\*{0,2}:?\s*(.+)$/m);
    out.push({
      id: h[1], title: h[2].replace(/\s+/g, ' ').replace(/\.$/, ''),
      options: [...body.matchAll(/^- ([A-Z])\. /gm)].map((m) => m[1]),
      recommended: body.match(/Recommend(?:ed|s)?:?\s+\*\*([A-Z])\b/)?.[1] || null,
      basis: /\bBasis:/.test(body),
      decided: decided ? decided[1].trim() : null,
    });
  });
  return out;
}

export function parseFlowFile(text, id) {
  const lines = text.split(/\r?\n/);
  const charts = []; const titles = [];
  const tables = { states: new Map(), transitions: new Map() };
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = line.match(/^#{2,6} (.+)$/);
    if (h) {
      heading = h[1];
      const t = heading.match(/^(States|Transitions)\b(.*)$/i);
      if (t) tables[t[1].toLowerCase()].set(roleOf(t[2]), tableAfter(lines, i + 1));
    }
    for (const th of line.matchAll(/<th[^>]*>(.*?)<\/th>/gi)) titles.push(th[1]);
    if (/^\s*```mermaid\s*$/.test(line)) {
      const start = i + 1;
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i]));
      const src = lines.slice(start, i).join('\n');
      if (isStateChart(src)) charts.push({ src, line: start, heading });
    }
  }
  if (!charts.length) return null;
  // a chart is before or after by its column title, else by its heading
  charts.forEach((c, i) => { c.role = roleOf((titles.length === charts.length ? titles[i] : c.heading) || '') || 'now'; });
  if (new Set(charts.map((c) => c.role)).size !== charts.length) {
    throw new MapError(`${id}: ${charts.length} charts need titles that tell them apart (Before, After)`);
  }
  // a table with no role belongs to the only chart, or to the proposal
  const main = charts.find((c) => c.role === 'after') || charts[0];
  const pick = (map, role) => map.get(role) || (role === main.role ? map.get(null) : undefined) || null;

  const valueLine = text.match(/^\s*(?:-\s*)?\*\*Value moment:\*\*\s*(.+(?:\n(?!\s*(?:-|\n|#)).+)*)/m);
  const valueText = valueLine ? valueLine[1].replace(/\s+/g, ' ').trim() : null;
  return {
    id, name: text.match(/^# (.+)$/m)?.[1].trim() || id,
    value_moment: valueText, value_ids: valueText ? ticked(valueText) : [],
    charts: charts.map((c) => {
      let chart;
      try { chart = parseStateChart(c.src); } catch (e) {
        if (e instanceof MapError) e.message = `${id}, ${c.role} chart (line ${c.line}): ${e.message}`;
        throw e;
      }
      const rows = pick(tables.states, c.role);
      const moves = pick(tables.transitions, c.role);
      return {
        role: c.role, ...chart,
        states: rows && rows.flatMap((r) => ticked(r[0] || '').map((sid) => ({ id: sid, shows: r[1] || '', code: r[2] || '' }))),
        moves: moves && transitions(moves),
      };
    }),
    decisions: decisions(text),
  };
}

// ---------- scoring ----------

// Copies the chart with the value moment marked, and with a state the person
// cannot move on from marked as a wait. A loop is a way back the person did not
// ask for, so Cancel and Back are not loops. Only a transitions table says who
// causes a move: without one, waits and loops are unknown (null), not zero.
export function scoreChart(chart, valueIds) {
  const nodes = new Map([...chart.nodes].map(([k, n]) => [k, { ...n }]));
  for (const n of nodes.values()) if (valueIds.includes(n.sid)) n.value = true;
  if (chart.moves) {
    for (const n of nodes.values()) {
      if (n.value || n.shape !== 'screen') continue;
      const out = chart.moves.list.filter((m) => m.from === n.sid);
      if (out.length && !chart.moves.partial.from.has(n.sid) && !out.some((m) => m.person)) n.shape = 'wait';
    }
  }
  const m = measureMap({ nodes, edges: chart.edges.map(([a, b]) => [a, b]) });
  const p = m.measures;
  const at = new Map(m.path.map((label, i) => [label, i]));
  const loops = chart.moves && m.value_reachable ? chart.edges.filter(([a, b]) => {
    if (a === b) return false; // the same screen still, not one that came back
    const [from, to] = [nodes.get(a), nodes.get(b)];
    if (!(at.get(to.label) <= at.get(from.label)) || from.value) return false;
    return !chart.moves.list.some((x) => x.from === from.sid && x.to === to.sid && x.person);
  }).length : null;
  return {
    ...m,
    path: m.path.filter((l) => l !== START),
    measures: {
      states_to_value: m.value_reachable ? p.screens_to_value + p.decisions_to_value + p.waits : null,
      ...p,
      screens_to_value: chart.moves ? p.screens_to_value : null,
      // a state chart does not say which screens ask a question
      decisions_to_value: null,
      waits: chart.moves ? p.waits : null,
      loops,
    },
  };
}

export function chartProblems(chart, known) {
  const out = []; const add = (kind, text) => out.push({ kind, text });
  const drawn = new Map(); // state id -> node id
  for (const n of chart.nodes.values()) {
    if (n.shape !== 'screen') continue;
    if (!n.sid) add('no id', `"${n.label}" has no <flow>.<state> id`);
    else if (drawn.has(n.sid)) add('drawn twice', `${n.sid} is two states in the chart`);
    else drawn.set(n.sid, n.id);
  }
  const sid = (id) => chart.nodes.get(id).sid;
  // an exit names the state it goes to in another flow: "--> [*] : Leave, leave.confirm"
  const edges = chart.edges.map(([a, b, label]) => ({
    from: a === START ? START : sid(a),
    to: b === END ? (label.match(ID_IN_TEXT) || []).find((x) => known.has(x) || !drawn.has(x)) || null : sid(b),
    exit: b === END,
  }));
  for (const e of edges) if (e.exit && e.to && !known.has(e.to)) add('unknown state', `${e.from} leaves for ${e.to}, which no flow file has`);
  if (chart.states) {
    const rows = new Set(chart.states.map((s) => s.id));
    for (const id of drawn.keys()) if (!rows.has(id)) add('no row', `${id} is drawn but not in the states table`);
    for (const id of rows) if (!drawn.has(id)) add('not drawn', `${id} is in the states table but not drawn`);
  }
  if (chart.moves) {
    const key = (a, b) => `${a} → ${b}`;
    const inChart = new Set(edges.map((e) => key(e.from, e.to)));
    const inTable = new Set();
    const vagueExit = new Set(edges.filter((e) => e.exit && !e.to).map((e) => e.from));
    for (const m of chart.moves.list) {
      const from = drawn.has(m.from) ? m.from : START; // arriving from another flow is an entry
      inTable.add(key(from, m.to));
      if (!drawn.has(m.to) && !known.has(m.to)) add('unknown state', `${m.from} goes to ${m.to}, which no flow file has`);
      else if (from === START && !drawn.has(m.to)) add('not drawn', `${key(m.from, m.to)} is in the transitions table, and neither end is drawn`);
      else if (!inChart.has(key(from, m.to)) && (drawn.has(m.to) || !vagueExit.has(from))) add('not drawn', `${key(m.from, m.to)} is in the transitions table but not drawn`);
    }
    for (const e of edges) {
      if (e.from === START || !e.to || !e.from || chart.moves.partial.from.has(e.from) || chart.moves.partial.to.has(e.to)) continue;
      if (!inTable.has(key(e.from, e.to))) add('no row', `${key(e.from, e.to)} is drawn but not in the transitions table`);
    }
  }
  return out;
}

export function scoreFlows(flows, { value = [] } = {}) {
  const known = new Set(); const rowIn = new Map(); const decidedIn = new Map(); const shared = [];
  for (const f of flows) {
    for (const c of f.charts) {
      for (const n of c.nodes.values()) if (n.sid) known.add(n.sid);
      for (const s of c.states || []) {
        known.add(s.id);
        if (rowIn.has(s.id)) shared.push({ flow: f.id, kind: 'two rows', text: `${s.id} has a row in ${rowIn.get(s.id)} and in ${f.id}` });
        else rowIn.set(s.id, f.id);
      }
    }
    for (const d of f.decisions) {
      if (decidedIn.has(d.id)) shared.push({ flow: f.id, kind: 'two decisions', text: `${d.id} is in ${decidedIn.get(d.id)} and in ${f.id}` });
      else decidedIn.set(d.id, f.id);
    }
  }
  return flows.map((f) => {
    const ids = f.value_ids.length ? f.value_ids : value;
    const problems = shared.filter((s) => s.flow === f.id).map(({ kind, text }) => ({ kind, text }));
    for (const id of f.value_ids) if (!known.has(id)) problems.push({ kind: 'unknown state', text: `the value moment names ${id}, which no flow file has` });
    for (const d of f.decisions) {
      if (d.decided) continue;
      const lacks = [d.options.length < 2 && 'two options', !d.recommended && 'a recommendation', !d.basis && 'a basis'].filter(Boolean);
      if (lacks.length) problems.push({ kind: 'decision', text: `${d.id} lacks ${lacks.join(', ')}` });
    }
    return {
      id: f.id, name: f.name, value_moment: f.value_moment,
      charts: f.charts.map((c) => {
        const s = scoreChart(c, ids);
        for (const p of chartProblems(c, known)) problems.push({ chart: c.role, ...p });
        return { role: c.role, ...s };
      }),
      decisions: f.decisions, problems,
    };
  });
}

export const gateResults = (flow, chart, now = new Date()) => ({
  flow: flow.id, name: flow.name, kind: 'map', chart: chart.role,
  value_moment: flow.value_moment,
  timestamp: now.toISOString(),
  value_reachable: chart.value_reachable, goal_reached: chart.value_reachable,
  measures: chart.measures,
  map: { entry: chart.entry, value: chart.value, path: chart.path, dead_ends: chart.dead_ends },
  rule_results: [],
});

// ---------- command line ----------

const num = (v) => (v === null || v === undefined ? '?' : String(v));

export function report(flows) {
  const out = [];
  for (const f of flows) {
    out.push(`${f.id}: ${f.name}`, `  Value moment: ${f.value_moment || 'NOT DECLARED'}`);
    for (const c of f.charts) {
      const m = c.measures;
      out.push(`  ${c.role.padEnd(6)} ${c.value_reachable ? `${m.states_to_value} states to value${m.waits === null ? '' : `, ${m.waits} of them waits`}` : c.value_declared ? 'value NOT reached' : 'no value state'} · dead ends ${m.dead_ends} · loops ${num(m.loops)} · unreachable ${m.unreachable}`);
      if (c.path.length) out.push(`         ${c.path.join(' → ')}`);
      if (c.dead_ends.length) out.push(`         dead ends: ${c.dead_ends.join(', ')}`);
    }
    const open = f.decisions.filter((d) => !d.decided);
    if (f.decisions.length) out.push(`  Decisions: ${open.length} open of ${f.decisions.length}${open.length ? ` (${open.map((d) => d.id).join(', ')})` : ''}`);
    for (const p of f.problems) out.push(`  ! ${p.chart ? `${p.chart}: ` : ''}${p.text}`);
    out.push('');
  }
  const n = flows.reduce((a, f) => a + f.problems.length, 0);
  const sum = (role, k) => flows.reduce((a, f) => a + (f.charts.find((c) => c.role === role)?.measures[k] || 0), 0);
  out.push(`${flows.length} flows · dead ends before ${sum('before', 'dead_ends')}, after ${sum('after', 'dead_ends')} · ${flows.filter((f) => !f.value_moment).length} without a value moment · ${n} disagreements`);
  return out.join('\n') + '\n';
}

function main(argv) {
  const paths = []; const value = []; let outDir = null; let json = false; let check = false;
  for (let i = 0; i < argv.length; i++) {
    const next = () => { if (argv[i + 1] === undefined) throw new MapError(`${argv[i]} needs a value`); return argv[++i]; };
    if (argv[i] === '--value') { const v = next(); if (!ID.test(v)) throw new MapError(`not a state id: ${v}`); value.push(v); }
    else if (argv[i] === '--out') outDir = next();
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--check') check = true;
    else if (argv[i].startsWith('--')) throw new MapError(`unknown option ${argv[i]}`);
    else paths.push(argv[i]);
  }
  if (!paths.length) throw new MapError('usage: flowfile.mjs <file.md | folder>... [--value <state id>] [--out <folder>] [--json] [--check]');
  const files = new Set();
  for (const p of paths) {
    if (!fs.existsSync(p)) throw new MapError(`not found: ${p}`);
    if (fs.statSync(p).isDirectory()) for (const n of fs.readdirSync(p).sort()) { if (n.endsWith('.md')) files.add(path.join(p, n)); }
    else files.add(p);
  }
  const flows = [];
  for (const f of files) {
    const flow = parseFlowFile(fs.readFileSync(f, 'utf8'), path.basename(f, '.md'));
    if (flow) flows.push(flow);
  }
  if (!flows.length) throw new MapError('no file has a stateDiagram-v2 chart');
  const scored = scoreFlows(flows, { value });
  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    for (const f of scored) for (const c of f.charts) fs.writeFileSync(path.join(outDir, `${f.id}.${c.role}.results.json`), JSON.stringify(gateResults(f, c), null, 2) + '\n');
  }
  process.stdout.write(json ? JSON.stringify(scored, null, 2) + '\n' : report(scored));
  if (check && scored.some((f) => f.problems.length)) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`flowfile: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
