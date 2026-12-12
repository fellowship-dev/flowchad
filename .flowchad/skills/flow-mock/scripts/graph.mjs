// graph.mjs — explore a page by its configurations, and hold what was found
// against the flow files. Knows nothing of browsers: explore.mjs brings the page.
//
// A configuration is everything known to tell one moment of the page from
// another: what is on screen, what the server was asked and last said, its data.
// A state is a name the flow file gives to some of them. The search works on
// configurations, so a state that behaves in two ways is not taken for one.
// Node built-ins only.

import { END, START, proposal, stateEdges } from '../../flow-walk/scripts/flowfile.mjs';

export const stepKey = (step) => JSON.stringify(step);
const PERSON = new Set(['click', 'fill', 'escape', 'outside']);
export const byPerson = (step) => PERSON.has(step.do);

// What can happen next: whatever a person can use, and whatever the server or
// time can do. `fills` are the texts tried in fields; `skip` leaves controls out.
export function nextSteps(config, { fills = [], skip = [] } = {}) {
  if (!config.on) return []; // the flow ended
  const left = config.controls.filter((c) => !skip.includes(c.key));
  const has = new Set(left.map((c) => c.key));
  return [
    ...config.waiting.flatMap((call) => [{ do: 'answer', call }, { do: 'fail', call }]),
    ...(config.time ? [{ do: 'time' }] : []),
    ...left.filter((c) => !c.typed || c.popup || c.role === 'combobox').map((c) => ({ do: 'click', control: c.key })),
    ...fills.filter((f) => Object.keys(f.values).every((k) => has.has(k))).map((f) => ({ do: 'fill', name: f.name, values: f.values })),
    ...(config.open ? [{ do: 'escape' }, { do: 'outside' }] : []),
  ];
}

// Breadth first, so the first path to anything is a shortest one. `visit(start,
// steps)` gives the configuration after those steps on a fresh page, or { error }.
// `graph` may be one already explored: the same step is never tried twice.
export async function explore({ visit, scenario, start = [], options = {}, limit = Infinity, until = Infinity, workers = 1, graph = { nodes: new Map(), edges: new Map(), starts: [], troubles: [] }, log = () => {} }) {
  const seen = new Set(); let tried = 0; let cut = null;
  const meet = (config, at) => { if (!graph.nodes.has(config.key)) graph.nodes.set(config.key, { key: config.key, config, ...at, tried: new Set() }); return graph.nodes.get(config.key); };
  const all = async (tasks, fn) => {
    const out = new Array(tasks.length); let next = 0;
    await Promise.all(Array.from({ length: workers }, async (_, w) => { while (next < tasks.length) { const i = next++; out[i] = await fn(tasks[i], w); } }));
    return out;
  };
  const first = await visit(scenario, start, 0);
  if (first.error) throw new Error(`the page did not start: ${first.error}`);
  const root = meet(first, { scenario, steps: start });
  graph.starts.push({ key: root.key, fresh: start.length === 0 });
  seen.add(root.key);
  let level = [root];
  for (let depth = 0; level.length && !cut; depth++) {
    const tasks = level.flatMap((node) => nextSteps(node.config, options).map((step) => ({ node, step })));
    const fresh = tasks.filter(({ node, step }) => !graph.edges.has(`${node.key}${stepKey(step)}`));
    const results = await all(fresh, async ({ node, step }, w) => {
      if (tried >= limit) { cut ||= `${limit} steps tried`; return null; }
      if (Date.now() > until) { cut ||= 'out of time'; return null; }
      tried++;
      return visit(node.scenario, [...node.steps, step], w, node.key);
    });
    fresh.forEach(({ node, step }, i) => {
      const found = results[i];
      if (!found) return;
      if (found.error) { graph.troubles.push({ kind: found.kind || 'cannot be done', text: found.error, scenario: node.scenario, steps: [...node.steps, step] }); graph.edges.set(`${node.key}${stepKey(step)}`, { from: node.key, step, to: null }); return; }
      const to = meet(found, { scenario: node.scenario, steps: [...node.steps, step] });
      graph.edges.set(`${node.key}${stepKey(step)}`, { from: node.key, step, to: to.key });
    });
    const next = [];
    for (const { node, step } of tasks) {
      const edge = graph.edges.get(`${node.key}${stepKey(step)}`);
      if (edge?.to && !seen.has(edge.to)) { seen.add(edge.to); next.push(graph.nodes.get(edge.to)); }
    }
    for (const node of level) node.done = node.done || nextSteps(node.config, options).every((s) => graph.edges.has(`${node.key}${stepKey(s)}`));
    log(`${scenario}: ${depth + 1} steps deep, ${seen.size} configurations, ${tried} tried, ${next.length} to look into`);
    level = next;
  }
  return { graph, scenario, configurations: seen.size, tried, exhausted: !cut, cut };
}

// ---------- what the search found ----------

const changeOf = (graph) => [...graph.edges.values()].filter((e) => e.to && e.to !== e.from).map((e) => ({ ...e, a: graph.nodes.get(e.from).config, b: graph.nodes.get(e.to).config }));

// Configurations that nothing leads out of, though the flow has not ended.
export function deadEnds(graph) {
  const left = new Set(changeOf(graph).map((e) => e.from));
  return [...graph.nodes.values()].filter((n) => n.done && n.config.on && !left.has(n.key));
}

// Groups of configurations that lead only to each other, with no end among them.
// A group with a configuration that was not looked into is not judged.
export function closedLoops(graph) {
  const out = new Map([...graph.nodes.keys()].map((k) => [k, []]));
  for (const e of changeOf(graph)) out.get(e.from).push(e.to);
  // Tarjan's strongly connected components, without recursion
  const index = new Map(); const low = new Map(); const stack = []; const on = new Set(); const groups = [];
  for (const root of out.keys()) {
    if (index.has(root)) continue;
    const work = [[root, 0]];
    while (work.length) {
      const top = work.at(-1); const [v] = top;
      if (top[1] === 0) { index.set(v, index.size); low.set(v, index.get(v)); stack.push(v); on.add(v); }
      const w = out.get(v)[top[1]++];
      if (w !== undefined) {
        if (!index.has(w)) work.push([w, 0]); else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
        continue;
      }
      work.pop();
      if (work.length) { const [u] = work.at(-1); low.set(u, Math.min(low.get(u), low.get(v))); }
      if (low.get(v) === index.get(v)) { const g = []; let x; do { x = stack.pop(); on.delete(x); g.push(x); } while (x !== v); groups.push(g); }
    }
  }
  return groups.filter((g) => {
    const inside = new Set(g);
    return g.length > 1 && g.every((k) => { const n = graph.nodes.get(k); return n.done && n.config.on && out.get(k).every((w) => inside.has(w)); });
  }).map((g) => g.map((k) => graph.nodes.get(k)).sort((a, b) => a.steps.length - b.steps.length));
}

// A call failed and no word on the page says so. First, for each call, the words
// that a failure brings: not there while waiting, not there after a good answer,
// and never there when nothing has failed. Then every failure after which none of
// those words is on screen.
export function silentFailures(graph) {
  const failed = []; const said = new Map();
  const usual = new Set([...graph.nodes.values()].filter((n) => !Object.values(n.config.outcomes).includes('failed')).flatMap((n) => n.config.texts));
  for (const e of graph.edges.values()) {
    if (!e.to || !(e.step.do === 'fail' || e.step.do === 'answer')) continue;
    const b = graph.nodes.get(e.to); const call = e.step.call;
    if (b.config.outcomes[call] !== 'failed') continue;
    const a = graph.nodes.get(e.from); const good = graph.nodes.get(graph.edges.get(`${e.from}${stepKey({ do: 'answer', call })}`)?.to)?.config;
    const known = new Set([...usual, ...a.config.texts, ...(good && good.outcomes[call] === 'answered' ? good.texts : [])]);
    if (!said.has(call)) said.set(call, new Set());
    for (const t of b.config.texts) if (!known.has(t)) said.get(call).add(t);
    failed.push({ call, a, b, good });
  }
  return failed.filter(({ call, b }) => !b.config.texts.some((t) => said.get(call).has(t))).map(({ call, a, b, good }) => ({
    call, node: b,
    // the part of the page that the failure moved
    state: Object.keys(b.config.states).map((r) => [a.config.states[r]?.join(), b.config.states[r].join()]).find(([was, is]) => was !== is)?.[1] || null,
    looks: b.config.screen === a.config.screen ? 'as if it were still waiting' : good && b.config.screen === good.screen ? 'as if it had worked' : 'as if nothing had gone wrong',
  }));
}

// ---------- against the drawing ----------

// `flows` as flowfile.mjs reads them, one per region; a region's name is the
// first part of its states' ids.
export function compareWithFlows(graph, flows) {
  const nodes = [...graph.nodes.values()]; const changes = changeOf(graph); const out = [];
  const add = (kind, text, node, more = {}) => out.push({ kind, text, scenario: node?.scenario, steps: node?.steps, ...more });
  const visits = new Map(); // state -> the first configuration in it
  const problems = new Map();
  for (const n of nodes) {
    for (const [region, ids] of Object.entries(n.config.states)) {
      for (const id of ids) if (!visits.has(id)) visits.set(id, n);
      if (ids.length === 1 || (!n.config.on && !ids.length)) continue;
      const key = `${region} ${ids.join()}`;
      if (!problems.has(key)) problems.set(key, { region, ids, node: n, count: 0 });
      problems.get(key).count++;
    }
  }
  for (const { region, ids, node, count } of problems.values()) {
    if (ids.length) add('two states at once', `${region}: ${ids.join(' and ')} both claim the page`, node, { count });
    else add('not drawn', `${region}: no state of the flow describes this`, node, { count });
  }
  const arrows = []; const stuck = [];
  for (const f of flows) {
    const chart = proposal(f.charts); const region = [...chart.nodes.values()].find((n) => n.sid)?.sid.split('.')[0];
    const sid = (id) => (id === START || id === END ? id : chart.nodes.get(id).sid);
    const drawn = new Map();
    for (const [a, b, label] of stateEdges(chart)) {
      const exit = b === END ? label.match(/(?:^|,\s*)([a-z][a-z0-9]*\.[a-z][a-z0-9_]*)$/)?.[1] : null;
      drawn.set(`${sid(a)} → ${exit || sid(b)}`, { from: sid(a), to: exit || sid(b), rest: b === END && !label, seen: false });
    }
    const states = [...chart.nodes.values()].filter((n) => n.sid).map((n) => n.sid);
    for (const id of states) if (!visits.has(id)) out.push({ kind: 'never reached', text: `${id} is drawn, and the search never came to it` });
    const at = (config) => config.states[region]?.[0] ?? (config.on ? null : END);
    const everywhere = (config) => Object.values(config.states).flat();
    for (const s of graph.starts.filter((x) => x.fresh)) {
      const arrow = drawn.get(`${START} → ${at(graph.nodes.get(s.key).config)}`);
      if (arrow) arrow.seen = true; else add('arrow not drawn', `the page starts in ${at(graph.nodes.get(s.key).config)}`, graph.nodes.get(s.key));
    }
    const missing = new Map(); const moved = new Set();
    for (const e of changes) {
      const [from, to] = [at(e.a), at(e.b)];
      if (!from || !to) continue; // already said: not drawn
      for (const arrow of drawn.values()) if (arrow.from === from && everywhere(e.b).includes(arrow.to) && !everywhere(e.a).includes(arrow.to)) arrow.seen = true;
      if (from === to) continue;
      const arrow = drawn.get(`${from} → ${to}`);
      if (to === END) { e.leaves = true; if (arrow && !arrow.rest) { arrow.seen = true; graph.edges.get(`${e.from}${stepKey(e.step)}`).drawn = true; } continue; }
      moved.add(from);
      if (!arrow) { const k = `${from} → ${to}`; if (!missing.has(k)) missing.set(k, e); continue; }
      arrow.seen = true; arrow[byPerson(e.step) ? 'person' : 'other'] ||= e;
    }
    for (const [k, e] of missing) add('arrow not drawn', k, { scenario: graph.nodes.get(e.from).scenario, steps: [...graph.nodes.get(e.from).steps, e.step] });
    for (const [k, arrow] of drawn) {
      if (!arrow.seen && !arrow.rest && arrow.from !== arrow.to) out.push({ kind: 'arrow never taken', text: `${k} is drawn, and the search never took it` });
      const row = chart.moves?.list.filter((m) => m.from === arrow.from && m.to === arrow.to) || [];
      const wrong = row.length && (arrow.person && !row.some((m) => m.person) ? arrow.person : !arrow.person && arrow.other && row.every((m) => m.person) ? arrow.other : null);
      if (wrong) add('wrong cause', `${k}: the table says ${row.some((m) => m.person) ? 'the person' : 'not the person'}, the search saw ${wrong.step.do}`, graph.nodes.get(wrong.to));
    }
    arrows.push(...[...drawn.values()].filter((a) => !a.rest));
    const rests = new Set([...drawn.values()].filter((a) => a.rest || a.to === END).map((a) => a.from));
    for (const id of states) if (visits.has(id) && visits.get(id).config.on && !moved.has(id) && !rests.has(id)) stuck.push({ kind: 'no way on', text: `${id}: nothing on the page moves it on; only leaving or reloading does`, state: id, scenario: visits.get(id).scenario, steps: visits.get(id).steps });
  }
  // the page was left from a place where no flow says it can be
  const left = changes.find((e) => e.leaves && !graph.edges.get(`${e.from}${stepKey(e.step)}`).drawn && !Object.values(e.b.states).flat().length);
  if (left) add('arrow not drawn', `the page is left by "${left.step.control || left.step.do}"`, graph.nodes.get(left.to));
  const known = new Set(flows.flatMap((f) => [...proposal(f.charts).nodes.values()].map((n) => n.sid)));
  for (const id of visits.keys()) if (!known.has(id)) add('not drawn', `${id} is found on the page, and no flow file has it`, visits.get(id));
  return { disagreements: out, stuck, reached: new Map([...visits].filter(([id]) => known.has(id))), drawn: known.size - (known.has(null) ? 1 : 0), arrows: { drawn: arrows.length, taken: arrows.filter((a) => a.seen).length } };
}

// ---------- in words ----------

const CALLS = { answer: 'the server answers', fail: 'the server fails at' };
export function sayStep(step, calls = {}) {
  if (CALLS[step.do]) return `${CALLS[step.do]} "${calls[step.call] || step.call}"`;
  if (step.do === 'time') return 'a few seconds pass';
  if (step.do === 'fill') return `fill in ${step.name}`;
  if (step.do === 'escape') return 'press Escape';
  if (step.do === 'outside') return 'click outside';
  return `click ${step.control.replace(/^(\w+):(.*?)( #\d+)?$/, (_, role, name, n) => `"${name}"${n || ''}${role === 'button' ? '' : ` (${role})`}`)}`;
}
export const sayPath = (steps, calls) => (steps?.length ? steps.map((s) => sayStep(s, calls)).join(' → ') : 'on opening the page');

// ---------- is a configuration really one? ----------

// Two ways to the same configuration should behave the same from there on. The
// search takes that on trust when it stops at something already seen; here it is
// tried: arrive by the other way, take each next step, and compare.
export async function checkMerges({ graph, visit, sample = 50, workers = 1, until = Infinity }) {
  const others = [...graph.edges.values()].filter((e) => e.to && e.to !== e.from).map((e) => {
    const from = graph.nodes.get(e.from); const to = graph.nodes.get(e.to); const steps = [...from.steps, e.step];
    return { from, to, steps, scenario: from.scenario };
  }).filter((o) => o.to.config.on && JSON.stringify([o.scenario, o.steps]) !== JSON.stringify([o.to.scenario, o.to.steps]));
  const every = Math.max(1, others.length / sample);
  const picked = Array.from({ length: Math.min(sample, others.length) }, (_, i) => others[Math.floor(i * every)]);
  const onward = new Map();
  for (const e of graph.edges.values()) if (e.to) (onward.get(e.from) || onward.set(e.from, []).get(e.from)).push(e);
  const tasks = picked.flatMap((o) => (onward.get(o.to.key) || []).map((e) => ({ o, e })));
  const differ = []; let next = 0; let tried = 0;
  await Promise.all(Array.from({ length: workers }, async (_, w) => {
    while (next < tasks.length && Date.now() < until) {
      const { o, e } = tasks[next++]; tried++;
      const found = await visit(o.scenario, [...o.steps, e.step], w, o.to.key);
      if (found.error || found.key !== e.to) differ.push({ kind: 'same screen, another behaviour', text: found.error || 'the next step leads somewhere else', scenario: o.scenario, steps: [...o.steps, e.step], instead: [...o.to.steps, e.step] });
    }
  }));
  return { ways: others.length, sampled: picked.length, tried, differ };
}

// The plainest way to show a state: little going on around it, then few steps.
export function plainest(graph, plain = () => true) {
  const best = new Map();
  for (const n of graph.nodes.values()) {
    const cost = (plain(n) ? 0 : 1000) + n.config.waiting.length * 10 + n.steps.filter((s) => s.do === 'fail').length * 3 + n.steps.length;
    for (const id of Object.values(n.config.states).filter((ids) => ids.length === 1).flat()) if (!best.has(id) || cost < best.get(id).cost) best.set(id, { cost, node: n });
  }
  return new Map([...best].map(([id, { node }]) => [id, node]));
}
