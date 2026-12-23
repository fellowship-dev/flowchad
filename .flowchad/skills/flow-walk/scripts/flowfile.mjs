#!/usr/bin/env node
// flowfile.mjs — read flow files (a state chart, its tables and its open
// decisions, in one Markdown file), score each chart, and say where the chart
// and the tables disagree.
//
//   node flowfile.mjs <file.md | folder>... [--value <state id>]...
//                     [--flow <id>] [--out <folder>] [--json] [--check]
//
// The format is references/flow-files.md. Give the whole folder when the flows
// point at each other: an exit to a state no file defines is reported.
//
//   --value   count to this state in charts whose file names no value moment;
//             a trial, it does not declare one
//   --flow    report and write this flow only; the others are still read, so
//             exits to them can be checked
//   --out     write <flow>-<before|after|now>/results.json for each chart, the
//             gate's input (kind: "map"); now is a chart with no before or after
//   --check   exit 1 when a chart and its tables disagree
//
// Exit: 0 read, 1 disagreements with --check, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { MapError, isCommand, isStateChart, mapResult, measureMap, valueMoment } from './flowmap.mjs';

export const ID_PATTERN = '[a-z][a-z0-9]*\\.[a-z][a-z0-9_]*';
export const STATE_ID = new RegExp(`^${ID_PATTERN}$`);
const ticked = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((x) => STATE_ID.test(x));
// Who moves the flow on: the person the flow is about, or anything else, another
// person included, since then the first one waits.
const PERSON = /^(you\b|(the |your )?(agent|person|user|visitor)\b)/i;

// ---------- reading ----------

export const START = '[start]';
export const END = '[end]';

// stateDiagram-v2. A state's label starts with its id, "<flow>.<state>", since
// Mermaid ids cannot hold a dot; `sid` is that id, or null when it has none.
// Edges are [from, to, label].
export function parseStateChart(src) {
  const nodes = new Map(); const edges = []; const classed = [];
  const node = (id, shape = 'screen', label = id) => {
    if (!nodes.has(id)) nodes.set(id, { id, sid: null, shape, label, text: '', value: false, order: nodes.size });
    return nodes.get(id);
  };
  const describe = (n, label) => {
    const [first, ...rest] = label.split(/<br\s*\/?>|\\n/i).map((x) => x.trim());
    // the whole word or nothing: "signup.code-wrong" is not signup.code
    const m = first.match(/^([a-z][a-z0-9]*\.[a-z][a-z0-9_]*)(?=$|[\s(]|[:;,.]+(?:\s|$))\s*(.*)$/);
    n.sid = m ? m[1] : null;
    n.label = m ? m[1] : label;
    n.text = (m ? [m[2], ...rest] : rest).filter(Boolean).join(' ');
  };
  const end = (tok, side) => {
    if (tok === '[*]') return node(side === 'from' ? START : END, 'terminal').id;
    const m = tok.match(/^([A-Za-z0-9_]+)(?::::([A-Za-z0-9_-]+))?$/);
    if (!m) throw new MapError(`cannot read state "${tok}"`);
    if (m[2]) classed.push([m[1], m[2]]);
    return node(m[1]).id;
  };
  let inNote = false;
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.replace(/%%.*$/, '').trim();
    if (inNote) { if (/^end note$/.test(line)) inNote = false; continue; }
    if (!line || /^(stateDiagram(-v2)?|classDef|style|direction|scale|hide)\b(?!\s*(-->|:))/.test(line)) continue;
    if (/^note\b/.test(line)) { inNote = !line.includes(':'); continue; }
    let m = line.match(/^class\s+([A-Za-z0-9_,\s]+?)\s+([A-Za-z0-9_-]+)$/);
    if (m) { for (const id of m[1].split(/[,\s]+/).filter(Boolean)) classed.push([id, m[2]]); continue; }
    if (/\{$/.test(line) || line === '--') throw new MapError(`nested and parallel states are not read: "${line}"`);
    m = line.match(/^state\s+"(.*)"\s+as\s+([A-Za-z0-9_]+)$/);
    if (m) { describe(node(m[2]), m[1]); continue; }
    m = line.match(/^state\s+([A-Za-z0-9_]+)(?:\s+<<choice>>)?$/);
    if (m) { const n = node(m[1]); if (line.endsWith('>>')) n.shape = 'decision'; continue; }
    m = line.match(/^([A-Za-z0-9_]+):::([A-Za-z0-9_-]+)$/);
    if (m) { node(m[1]); classed.push([m[1], m[2]]); continue; }
    m = line.match(/^(\S+)\s*-->\s*([^\s:]+(?::::[A-Za-z0-9_-]+)?)\s*(?::\s*(.*))?$/);
    if (m) { edges.push([end(m[1], 'from'), end(m[2], 'to'), m[3] || '']); continue; }
    m = line.match(/^([A-Za-z0-9_]+)\s*:\s*(.+)$/);
    if (m) { describe(node(m[1]), m[2]); continue; }
    throw new MapError(`cannot read line "${line}"`);
  }
  for (const [id, cls] of classed) if (cls === 'value' && nodes.has(id)) nodes.get(id).value = true;
  if (!nodes.size) throw new MapError('the chart has no states');
  return { nodes, edges };
}

const cells = (line, bar = /(?<!\\)\|/) => line.trim().replace(/^\||\|$/g, '').split(bar).map((c) => c.trim());

function tableAfter(lines, i) {
  while (i < lines.length && !lines[i].startsWith('|')) { if (/^#{1,6} /.test(lines[i])) return []; i++; }
  const rows = [];
  for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(lines[i]);
  const width = rows.length && cells(rows[0]).length;
  return rows.slice(2).map((line) => {
    let r = cells(line);
    // wider than its heading: "a || b" is code in one cell, not an empty cell between two
    if (r.length > width) r = cells(line, /(?<![\\|])\|(?!\|)/);
    while (r.length < width) r.push('');
    return [...r.slice(0, width - 1), r.slice(width - 1).join(' | ')];
  });
}

const roleOf = (text) => {
  const m = text.match(/\b(before|after)\b/i);
  return m ? m[1].toLowerCase() : null;
};

// true: the person, false: something else, null: the cell does not say.
// "you: Copy; server: a link made" counts as the person's.
function causedBy(text, inherited) {
  const plain = text.replace(/\(?\[[^\]]*\]\([^)]*\)\)?/g, '').replace(/`[^`]*`/g, 'x').trim();
  if (!plain) return inherited;
  if (PERSON.test(plain) || plain.split(';').some((part) => PERSON.test(part.trim()))) return true;
  return inherited === null || /^[^:]+:/.test(plain) ? false : inherited;
}

// Cells hold state ids in backticks, "a / b" for several; causes "x / y" pair
// with them. A cell in words ("any", "back") cannot be compared: `partial` keeps
// the states whose rows are only partly readable, so nothing is reported about
// what those words may cover.
function transitions(rows) {
  const list = []; const partial = { from: new Set(), to: new Set() };
  for (const [from = '', to = '', cause = ''] of rows) {
    const froms = ticked(from);
    if (!froms.length && /^\(?start\)?$/i.test(from)) froms.push(START);
    if (!froms.length) for (const id of ticked(to)) partial.to.add(id);
    const tos = to.split(/\s+\/\s+/);
    const causes = cause.split(/\s+\/\s+/);
    const paired = causes.length === tos.length ? causes : tos.map(() => cause);
    let person = null;
    tos.forEach((t, i) => {
      person = causedBy(paired[i], person);
      const ids = ticked(t);
      for (const f of froms) {
        if (!ids.length) partial.from.add(f);
        for (const id of ids) list.push({ from: f, to: id, person });
      }
    });
  }
  return { list, partial };
}

function decisions(text) {
  const out = [];
  const heads = [...text.matchAll(/^\*\*([A-Z]+-\d+)\. ([\s\S]+?)\*\*/gm)];
  heads.forEach((h, i) => {
    const body = text.slice(h.index + h[0].length, heads[i + 1]?.index).split(/^## /m)[0];
    const decided = body.match(/^\*{0,2}Decided:\*{0,2}[ \t]*(\S.*)$/m);
    const plain = (t) => t.replace(/\s+/g, ' ').trim();
    const first = body.search(/^- [A-Z]\. /m);
    // the words, for a page that shows the decision: what comes before the options, each option, and the basis
    const choices = [...body.matchAll(/^- ([A-Z])\. (.*(?:\n {2,}\S.*)*)/gm)].map((m) => ({ key: m[1], text: plain(m[2]) }));
    out.push({
      id: h[1], title: h[2].replace(/\s+/g, ' ').replace(/\.$/, ''),
      options: choices.map((c) => c.key),
      context: plain(first < 0 ? '' : body.slice(0, first)),
      choices,
      because: plain(body.match(/\bBasis:[ \t]*([\s\S]*?)(?:\n[ \t]*\n|$)/)?.[1] || ''),
      recommended: body.match(/Recommend(?:ed|s)?:?\s+\*\*([A-Z])\b/)?.[1] || null,
      basis: /\bBasis:/.test(body),
      decided: decided ? decided[1].trim() : null,
    });
  });
  return out;
}

// The chart that is meant to be built: After, or the only one.
export const proposal = (charts) => charts.find((c) => c.role === 'after') || charts[0];

export function parseFlowFile(text, id) {
  const lines = text.split(/\r?\n/);
  const charts = []; const titles = [];
  const tables = { states: new Map(), transitions: new Map() }; const matchTables = [];
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = line.match(/^#{2,6} (.+)$/);
    if (h) {
      heading = h[1];
      const t = heading.match(/^(States|Transitions)\b(.*)$/i);
      if (t) tables[t[1].toLowerCase()].set(roleOf(t[2]), tableAfter(lines, i + 1));
      if (/^Matches\b/i.test(heading)) matchTables.push(...tableAfter(lines, i + 1));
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
  const main = proposal(charts);
  const pick = (map, role) => map.get(role) || (role === main.role ? map.get(null) : undefined)
    || (charts.length === 1 ? [...map.values()][0] : undefined) || null;

  const value = valueMoment(text);
  return {
    id, name: text.match(/^# (.+)$/m)?.[1].trim() || id,
    value_moment: value, value_ids: value ? ticked(value) : [],
    charts: charts.map((c) => {
      let chart;
      try { chart = parseStateChart(c.src); } catch (e) {
        if (e instanceof MapError) e.message = `${id}, ${c.role} chart (line ${c.line}): ${e.message}`;
        throw e;
      }
      const rows = pick(tables.states, c.role);
      const moves = pick(tables.transitions, c.role);
      return {
        role: c.role, src: c.src, ...chart, // src: the chart as written, for a page that shows it
        states: rows && rows.flatMap((r) => ticked(r[0] || '').map((sid) => ({ id: sid, shows: r[1] || '', code: r.at(-1) }))),
        moves: moves && transitions(moves),
      };
    }),
    decisions: decisions(text),
    ...matchRows(matchTables),
  };
}

// What a state looks like in analytics data: one event, page view or click
// (references/flow-files.md, "Matches"). Without a row, an event named
// `<flow>.<state>.<verb>` matches the state by its name.
export const MATCH_KINDS = ['event', 'page', 'click'];
export const conventionEvent = (stateId, name) => typeof name === 'string'
  && name.startsWith(`${stateId}.`) && /^[a-z0-9_]+$/.test(name.slice(stateId.length + 1));

function matchRows(rows) {
  const matches = []; const match_errors = [];
  for (const [state = '', cell = ''] of rows) {
    const ids = ticked(state);
    const m = cell.match(/^(event|page|click)\s+`([^`]+)`$/);
    if (ids.length !== 1 || !m) { match_errors.push(`cannot read the match row "${state} | ${cell}": one \`state id\`, then event, page or click and its value in backticks`); continue; }
    matches.push({ id: ids[0], kind: m[1], value: m[2] });
  }
  return { matches, match_errors };
}

// Every flow in these files and folders; a file with no state chart is skipped.
export function readFlowFiles(paths) {
  const files = new Set();
  for (const p of paths) {
    if (!fs.existsSync(p)) throw new MapError(`not found: ${p}`);
    if (fs.statSync(p).isDirectory()) for (const n of fs.readdirSync(p).sort()) { if (n.endsWith('.md')) files.add(path.join(p, n)); }
    else files.add(p);
  }
  const flows = [...files].map((f) => parseFlowFile(fs.readFileSync(f, 'utf8'), path.basename(f, '.md'))).filter(Boolean);
  if (!flows.length) throw new MapError('no file has a stateDiagram-v2 chart');
  return flows;
}

// ---------- scoring ----------

// The chart's arrows between states. A choice is not a state: what leads to it
// leads to what follows it, under the label of the last arrow.
export function stateEdges({ nodes, edges }) {
  const choice = (id) => nodes.get(id).shape === 'decision';
  const through = (id, label, seen) => {
    if (!choice(id)) return [[id, label]];
    if (seen.has(id)) return [];
    seen.add(id);
    return edges.filter(([a]) => a === id).flatMap(([, b, l]) => through(b, l, seen));
  };
  return edges.filter(([a]) => !choice(a))
    .flatMap(([a, b, label]) => through(b, label, new Set()).map(([to, l]) => [a, to, l]));
}

// Copies the chart without its choices, with the value moment marked, and with a
// state the person cannot move on from marked as a wait. A loop is a way back the
// person did not ask for, so Cancel and Back are not loops, but a way back that
// both take is one. Only a transitions table says who causes a move: without one,
// waits and loops are unknown (null), not zero, and so are the loops of a chart
// with a way back whose cause no row gives.
export function scoreChart(chart, valueIds) {
  const nodes = new Map([...chart.nodes].filter(([, n]) => n.shape !== 'decision').map(([k, n]) => [k, { ...n }]));
  const edges = stateEdges(chart);
  for (const n of nodes.values()) if (valueIds.includes(n.sid)) n.value = true;
  if (chart.moves) {
    for (const n of nodes.values()) {
      if (n.value || n.shape !== 'screen') continue;
      const out = chart.moves.list.filter((m) => m.from === n.sid);
      if (out.length && !chart.moves.partial.from.has(n.sid) && out.every((m) => m.person === false)) n.shape = 'wait';
    }
  }
  const m = measureMap({ nodes, edges });
  const p = m.measures;
  const unreachable = m.unreachable.filter((l) => l !== END);
  const at = new Map(m.path.map((label, i) => [label, i]));
  let loops = null;
  if (chart.moves && m.value_reachable) {
    loops = 0;
    const seen = new Set(); // two arrows between the same states are one way back
    for (const [a, b] of edges) {
      const [from, to] = [nodes.get(a), nodes.get(b)];
      const back = a !== b && !from.value && at.get(to.label) <= at.get(from.label); // a === b is the same screen still
      if (!back || seen.has(`${a} ${b}`)) continue;
      seen.add(`${a} ${b}`);
      const causes = chart.moves.list.filter((x) => x.from === from.sid && x.to === to.sid).map((x) => x.person);
      if (causes.includes(false)) { if (loops !== null) loops++; } else if (!causes.includes(true)) loops = null;
    }
  }
  return {
    ...m,
    path: m.path.filter((l) => l !== START),
    unreachable,
    measures: {
      states_to_value: m.value_reachable ? p.screens_to_value + p.waits : null,
      ...p,
      screens_to_value: chart.moves ? p.screens_to_value : null,
      // a state chart does not say which screens ask a question
      decisions_to_value: null,
      waits: chart.moves ? p.waits : null,
      loops,
      unreachable: unreachable.length,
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
  // an exit ends with the state it goes to in another flow: "--> [*] : Leave, leave.confirm"
  const exitTo = (label) => label.split(/[\s,]+/).find((w) => known.has(w) && !drawn.has(w))
    || label.match(/(?:^|,\s*)([a-z][a-z0-9]*\.[a-z][a-z0-9_]*)$/)?.[1] || null;
  const edges = stateEdges(chart).map(([a, to, l]) => ({
    from: a === START ? START : sid(a), to: to === END ? exitTo(l) : sid(to), exit: to === END,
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
    // Entries are compared when the table has any. The first one drawn may go
    // without a row, unless the table writes its own start rows.
    let entries = Infinity;
    const firstEntry = edges.findIndex((e) => e.from === START);
    for (const m of chart.moves.list) {
      if (m.person === null) add('no cause', `${key(m.from, m.to)} does not say who causes it`);
      const from = drawn.has(m.from) ? m.from : START; // arriving from another flow is an entry
      if (m.from === START) entries = -1; else if (from === START) entries = Math.min(entries, firstEntry);
      inTable.add(key(from, m.to));
      const nowhere = m.from !== START && !known.has(m.from);
      if (nowhere) add('unknown state', `${m.from} leads to ${m.to}, and no flow file has ${m.from}`);
      if (!drawn.has(m.to) && !known.has(m.to)) add('unknown state', `${m.from} goes to ${m.to}, which no flow file has`);
      else if (nowhere) continue;
      else if (from === START && !drawn.has(m.to)) add('not drawn', `${key(m.from, m.to)} is in the transitions table, and neither end is drawn`);
      else if (!inChart.has(key(from, m.to)) && (drawn.has(m.to) || !vagueExit.has(from))) add('not drawn', `${key(m.from, m.to)} is in the transitions table but not drawn`);
    }
    for (const [i, e] of edges.entries()) {
      if ((e.from === START && i <= entries) || !e.to || !e.from || chart.moves.partial.from.has(e.from) || chart.moves.partial.to.has(e.to)) continue;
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
      const here = new Set(); // a state that stays has a row before and a row after
      for (const s of c.states || []) {
        known.add(s.id);
        const again = here.has(s.id) || (rowIn.has(s.id) && rowIn.get(s.id) !== f.id);
        here.add(s.id);
        if (again) shared.push({ flow: f.id, kind: 'two rows', text: `${s.id} has a row in ${rowIn.get(s.id)} and in ${f.id}` });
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
    for (const text of f.match_errors || []) problems.push({ kind: 'match', text });
    const matched = new Set();
    for (const m of f.matches || []) {
      if (!known.has(m.id)) problems.push({ kind: 'match', text: `a match names ${m.id}, which no flow file has` });
      if (matched.has(m.id)) problems.push({ kind: 'match', text: `${m.id} has two matches; a state has one` });
      matched.add(m.id);
    }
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

export const gateResults = (flow, chart) => ({ ...mapResult(chart, flow), chart: chart.role });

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
      if (c.unreachable.length) out.push(`         nothing leads to: ${c.unreachable.join(', ')}`);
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
  const paths = []; const value = []; let outDir = null; let only = null; let json = false; let check = false;
  for (let i = 0; i < argv.length; i++) {
    const next = () => { if (argv[i + 1] === undefined) throw new MapError(`${argv[i]} needs a value`); return argv[++i]; };
    if (argv[i] === '--value') { const v = next(); if (!STATE_ID.test(v)) throw new MapError(`not a state id: ${v}`); value.push(v); }
    else if (argv[i] === '--out') outDir = next();
    else if (argv[i] === '--flow') only = next();
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--check') check = true;
    else if (argv[i].startsWith('--')) throw new MapError(`unknown option ${argv[i]}`);
    else paths.push(argv[i]);
  }
  if (!paths.length) throw new MapError('usage: flowfile.mjs <file.md | folder>... [--value <state id>] [--flow <id>] [--out <folder>] [--json] [--check]');
  const flows = readFlowFiles(paths);
  const scored = scoreFlows(flows, { value }).filter((f) => !only || f.id === only);
  if (!scored.length) throw new MapError(`no flow is called ${only}`);
  if (outDir) {
    for (const f of scored) for (const c of f.charts) {
      const dir = path.join(outDir, `${f.id}-${c.role}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(gateResults(f, c), null, 2) + '\n');
    }
  }
  process.stdout.write(json ? JSON.stringify(scored, null, 2) + '\n' : report(scored));
  if (check && scored.some((f) => f.problems.length)) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (e instanceof MapError) { process.stderr.write(`flowfile: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
