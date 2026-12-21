#!/usr/bin/env node
// usage.mjs — a flow against what people did: conversion on each edge of its
// state chart, the state where most people stop, and the moves people made
// that the chart does not have. Reads a provider's export from a file; it
// never calls the provider. Node built-ins only.
//
//   node usage.mjs <flow> --export <file> [--provider posthog|mixpanel]
//                  [--flows <folder>] [--config <file>] [--chart before|after|now]
//                  [--out <folder>] [--json]
//
//   <flow>      the flow file's name, without .md
//   --provider  else analytics.provider in .flowchad/config.yml
//   --flows     else flow_files in .flowchad/config.yml
//   --chart     else the proposal (After, or the only chart)
//   --out       where the snapshot goes; default .flowchad/usage
//
// Writes <out>/<date>-<flow>.json and .md: counts only, no person ids, paths,
// emails or addresses, and refuses to write when one would slip in.
// Exit: 0 written, 2 bad input. The format: references/usage.md.

import fs from 'node:fs';
import path from 'node:path';
import { MapError, isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { readFlowFiles, stateEdges, proposal, conventionEvent, START, END } from '../../flow-walk/scripts/flowfile.mjs';
import { parseConfig } from '../../flow-gate/scripts/gate.mjs';
import { readExport, ExportError } from './providers.mjs';

export class UsageError extends Error {}

const FRUSTRATION = new Set(['rage', 'dead', 'error']);
const escapeRe = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
// A page pattern: * is one path segment, ** any number; a trailing slash is optional.
export const pagePattern = (pattern) => new RegExp(`^${pattern.replace(/\/+$/, '').split(/(\*\*|\*)/)
  .map((p) => (p === '**' ? '.*' : p === '*' ? '[^/]*' : escapeRe(p))).join('')}/?$`);

// Which state an event shows: its declared match, else an event named <state>.<verb>.
// More than one state: the first in the chart, and the event is counted as ambiguous.
export function matcher(flow, chart) {
  const sids = [...chart.nodes.values()].filter((n) => n.shape === 'screen' && n.sid).map((n) => n.sid);
  const declared = new Map((flow.matches || []).map((m) => [m.id, m]));
  const test = (sid, e) => {
    const m = declared.get(sid);
    if (m?.kind === 'event' && e.name === m.value) return true;
    if (m?.kind === 'page' && e.kind === 'page' && e.path !== null && pagePattern(m.value).test(e.path)) return true;
    if (m?.kind === 'click' && e.kind === 'click') {
      if (m.value.startsWith('#')) return e.id === m.value.slice(1);
      return typeof e.text === 'string' && e.text.trim().toLowerCase() === m.value.trim().toLowerCase();
    }
    return e.kind === 'event' && conventionEvent(sid, e.name);
  };
  return (e) => {
    const hits = sids.filter((sid) => test(sid, e));
    return { state: hits[0] || null, ambiguous: hits.length > 1 };
  };
}

const ratio = (n, d) => (d ? Math.round((n / d) * 1000) / 1000 : null);

export function usage(flow, chart, events, { provider = null } = {}) {
  const match = matcher(flow, chart);
  const people = new Map();
  let matched = 0; let ambiguous = 0;
  for (const e of events) {
    if (!people.has(e.person)) people.set(e.person, { walk: false, seq: [], frustration: [] });
    const p = people.get(e.person);
    if (e.walk) p.walk = true;
    if (FRUSTRATION.has(e.kind)) { if (p.seq.length) p.frustration.push([p.seq.at(-1), e.kind]); continue; }
    const { state, ambiguous: two } = match(e);
    if (!state) continue;
    matched++; if (two) ambiguous++;
    if (p.seq.at(-1) !== state) p.seq.push(state);
  }
  const walks = [...people.values()].filter((p) => p.walk && p.seq.length).length;
  const counted = [...people.values()].filter((p) => !p.walk && p.seq.length);

  const sid = (id) => (id === START || id === END ? id : chart.nodes.get(id).sid);
  const declared = new Map();
  for (const [a, b, label] of stateEdges(chart)) {
    const key = `${sid(a)} ${sid(b)}`;
    if (!declared.has(key)) declared.set(key, { from: sid(a), to: sid(b), label: [] });
    if (label) declared.get(key).label.push(label);
  }
  const valueIds = new Set([...chart.nodes.values()].filter((n) => n.value || flow.value_ids.includes(n.sid)).map((n) => n.sid));
  const ends = new Set([...valueIds, ...[...declared.values()].filter((d) => d.to === END).map((d) => d.from)]);

  const reached = new Map(); const stopped = new Map(); const took = new Map(); const frustration = new Map();
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const p of counted) {
    for (const s of new Set(p.seq)) add(reached, s);
    add(stopped, p.seq.at(-1));
    const moves = new Set([`${START} ${p.seq[0]}`, `${p.seq.at(-1)} ${END}`]);
    for (let i = 1; i < p.seq.length; i++) moves.add(`${p.seq[i - 1]} ${p.seq[i]}`);
    for (const m of moves) add(took, m);
    for (const [s, kind] of p.frustration) {
      if (!frustration.has(s)) frustration.set(s, { rage: 0, dead: 0, error: 0 });
      frustration.get(s)[kind]++;
    }
  }
  const total = counted.length;
  const from = (s) => (s === START ? total : reached.get(s) || 0);

  const edges = [...declared.values()].map((d) => {
    const n = took.get(`${d.from} ${d.to}`) || 0;
    return { from: d.from, to: d.to, label: d.label.join('; '), people: n, rate: ratio(n, from(d.from)) };
  });
  const undeclared = [...took].filter(([k]) => !declared.has(k) && !k.endsWith(` ${END}`))
    .map(([k, n]) => { const [a, b] = k.split(' '); return { from: a, to: b, people: n, rate: ratio(n, from(a)) }; })
    .sort((x, y) => y.people - x.people || x.from.localeCompare(y.from) || x.to.localeCompare(y.to));

  const sids = [...chart.nodes.values()].filter((n) => n.shape === 'screen' && n.sid).map((n) => n.sid);
  const states = sids.map((s) => ({
    id: s, reached: reached.get(s) || 0,
    stopped: ends.has(s) ? 0 : stopped.get(s) || 0,
    ended: ends.has(s) ? stopped.get(s) || 0 : 0,
    frustration: frustration.get(s) || { rage: 0, dead: 0, error: 0 },
  }));
  const worst = states.filter((s) => s.stopped > 0)
    .map((s) => ({ id: s.id, stopped: s.stopped, rate: ratio(s.stopped, s.reached) }))
    .sort((a, b) => b.stopped - a.stopped || b.rate - a.rate)[0] || null;
  const valued = counted.filter((p) => p.seq.some((s) => valueIds.has(s))).length;
  const days = events.map((e) => new Date(e.time).toISOString().slice(0, 10));

  return {
    flow: flow.id, chart: chart.role, provider,
    window: days.length ? { from: days.reduce((a, b) => (a < b ? a : b)), to: days.reduce((a, b) => (a > b ? a : b)) } : null,
    events_read: events.length, events_matched: matched, events_ambiguous: ambiguous,
    people: total, walks_left_out: walks,
    value: { states: [...valueIds], people: valued, rate: ratio(valued, total) },
    worst, edges, undeclared, states,
    // states no event matched: declare a match, or have the app send <state>.<verb>
    unmatched: states.filter((s) => !s.reached).map((s) => s.id),
  };
}

const pct = (r) => (r === null ? '?' : `${Math.round(r * 100)}%`);

// The chart again, choices looked through, conversion on each edge and the worst state marked.
export function usageChart(chart, snapshot) {
  const ids = new Map([...chart.nodes.values()].filter((n) => n.shape === 'screen' && n.sid).map((n) => [n.sid, n.id]));
  const at = (s) => (s === START || s === END ? '[*]' : ids.get(s));
  const out = ['stateDiagram-v2'];
  for (const n of chart.nodes.values()) {
    if (n.shape !== 'screen') continue;
    const words = [n.label, n.text].filter(Boolean).join('<br/>').replace(/"/g, "'");
    out.push(`    state "${words}" as ${n.id}`);
  }
  for (const e of snapshot.edges) {
    if (!at(e.from) || !at(e.to)) continue;
    const count = `${pct(e.rate)} (${e.people})`;
    out.push(`    ${at(e.from)} --> ${at(e.to)} : ${e.label ? `${e.label.replace(/:/g, ' ')} · ` : ''}${count}`);
  }
  out.push('    classDef worst fill:#fde2e1,stroke:#b42318,stroke-width:2px');
  out.push('    classDef value fill:#dcfae6,stroke:#067647');
  for (const s of snapshot.value.states) if (ids.has(s) && s !== snapshot.worst?.id) out.push(`    class ${ids.get(s)} value`);
  if (snapshot.worst && ids.has(snapshot.worst.id)) out.push(`    class ${ids.get(snapshot.worst.id)} worst`);
  return out.join('\n');
}

export function renderMarkdown(flow, chart, s) {
  const lines = [
    `# ${flow.name}: usage`, '',
    `${s.provider || 'export'}, ${s.window ? `${s.window.from} to ${s.window.to}` : 'no events'} · ${s.people} people in the flow · ${s.walks_left_out} Flowchad walks left out · value reached by ${s.value.people} (${pct(s.value.rate)})`, '',
    s.worst ? `Worst state: \`${s.worst.id}\`, ${s.worst.stopped} people stopped there (${pct(s.worst.rate)} of those who reached it).` : 'Worst state: none; nobody stopped before an end.', '',
    '```mermaid', usageChart(chart, s), '```', '',
    '| From | To | People | Of those at From |', '| --- | --- | --- | --- |',
    ...s.edges.map((e) => `| \`${e.from}\` | \`${e.to}\` | ${e.people} | ${pct(e.rate)} |`), '',
  ];
  lines.push('## Moves the flow does not declare', '');
  if (s.undeclared.length) {
    lines.push('| From | To | People |', '| --- | --- | --- |', ...s.undeclared.map((e) => `| \`${e.from}\` | \`${e.to}\` | ${e.people} |`));
  } else lines.push('None.');
  lines.push('', '## States', '', '| State | Reached | Stopped | Rage | Dead | Errors |', '| --- | --- | --- | --- | --- | --- |',
    ...s.states.map((x) => `| \`${x.id}\` | ${x.reached} | ${x.stopped} | ${x.frustration.rage} | ${x.frustration.dead} | ${x.frustration.error} |`));
  if (s.unmatched.length) lines.push('', `No event matched: ${s.unmatched.map((x) => `\`${x}\``).join(', ')}. Declare a match or send \`<state>.<verb>\`.`);
  return lines.join('\n') + '\n';
}

const EMAIL = /[^\s@"'`|]+@[^\s@"'`|]+\.[a-z]{2,}/i;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
// Throws when a person id from the export, an email or an IP address is in the text.
// Ids shorter than six characters are not looked for: they would match counts.
export function assertNoPersonalData(text, events) {
  for (const id of new Set(events.map((e) => e.person))) {
    if (id.length >= 6 && text.includes(id)) throw new UsageError('refused to write: a person id from the export is in the snapshot');
  }
  if (EMAIL.test(text)) throw new UsageError('refused to write: an email address is in the snapshot');
  if (IPV4.test(text)) throw new UsageError('refused to write: an IP address is in the snapshot');
}

function main(argv) {
  const a = { out: '.flowchad/usage', config: '.flowchad/config.yml' }; const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const next = () => { if (argv[i + 1] === undefined) throw new UsageError(`${argv[i]} needs a value`); return argv[++i]; };
    const k = argv[i];
    if (['--export', '--provider', '--flows', '--config', '--chart', '--out'].includes(k)) a[k.slice(2)] = next();
    else if (k === '--json') a.json = true;
    else if (k.startsWith('--')) throw new UsageError(`unknown option ${k}`);
    else rest.push(k);
  }
  if (rest.length !== 1 || !a.export) throw new UsageError('usage: usage.mjs <flow> --export <file> [--provider posthog|mixpanel] [--flows <folder>] [--config <file>] [--chart before|after|now] [--out <folder>] [--json]');
  const cfg = fs.existsSync(a.config) ? parseConfig(fs.readFileSync(a.config, 'utf8')) : {};
  const provider = a.provider || cfg.analytics?.provider;
  if (!provider || provider === 'none') throw new UsageError('no provider: pass --provider, or set analytics.provider in .flowchad/config.yml');
  const flows = a.flows || cfg.flow_files;
  if (!flows) throw new UsageError('no flow files: pass --flows, or set flow_files in .flowchad/config.yml');
  const flow = readFlowFiles([flows].flat()).find((f) => f.id === rest[0]);
  if (!flow) throw new UsageError(`no flow file called ${rest[0]} in ${flows}`);
  const chart = a.chart ? flow.charts.find((c) => c.role === a.chart) : proposal(flow.charts);
  if (!chart) throw new UsageError(`${flow.id} has no ${a.chart} chart`);
  if (!fs.existsSync(a.export)) throw new UsageError(`not found: ${a.export}`);
  const events = readExport(provider, fs.readFileSync(a.export, 'utf8'));
  const snapshot = usage(flow, chart, events, { provider });
  const json = JSON.stringify(snapshot, null, 2) + '\n';
  const md = renderMarkdown(flow, chart, snapshot);
  assertNoPersonalData(json + md, events);
  fs.mkdirSync(a.out, { recursive: true });
  const base = path.join(a.out, `${new Date().toISOString().slice(0, 10)}-${flow.id}`);
  fs.writeFileSync(`${base}.json`, json);
  fs.writeFileSync(`${base}.md`, md);
  process.stdout.write(a.json ? json : `${md}\nWrote ${base}.json and ${base}.md\n`);
  return 0;
}

if (isCommand(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    if (e instanceof UsageError || e instanceof ExportError || e instanceof MapError) { process.stderr.write(`flow-usage: ${e.message}\n`); process.exitCode = 2; } else throw e;
  }
}
