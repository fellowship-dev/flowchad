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
const PERSON = new Set(['click', 'fill', 'escape', 'outside', 'return']);
export const byPerson = (step) => PERSON.has(step.do);

// What can happen next: whatever a person can use, and whatever the server or
// time can do. `fills` are the texts tried in fields; `skip` leaves controls out.
export function nextSteps(config, { fills = [], skip = [], comeBack = true } = {}) {
  if (!config.on) return []; // the flow ended
  const left = config.controls.filter((c) => !skip.includes(c.key));
  const has = new Set(left.map((c) => c.key));
  return [
    ...config.waiting.flatMap((call) => [{ do: 'answer', call }, { do: 'fail', call }]),
    ...(config.time ? [{ do: 'time' }] : []),
    ...left.filter((c) => !c.typed || c.popup || c.role === 'combobox').map((c) => ({ do: 'click', control: c.key })),
    ...fills.filter((f) => Object.keys(f.values).every((k) => has.has(k))).map((f) => ({ do: 'fill', name: f.name, values: f.values })),
    ...(config.open ? [{ do: 'escape' }, { do: 'outside' }] : []),
    ...(comeBack ? [{ do: 'return' }] : []),
  ];
}

// Tries every next step of every configuration, until none is left. `open(scenario,
// worker)` gives the first configuration on a fresh page, `step(step, worker)` the
// one after a step, or { error, kind }. A worker goes on from where its page is as
// long as that is shorter than starting over, so most steps are walked many times
// over; each time must lead to the same place, and where it does not is told.
const FRESH = 12; // what starting over costs, in steps
export async function explore({ open, step: take, scenario, start = [], options = {}, limit = Infinity, until = Infinity, workers = 1, old = () => false, graph = { nodes: new Map(), edges: new Map(), starts: [], troubles: [] }, log = () => {} }) {
  const at = (node, step) => `${node.key}${stepKey(step)}`;
  const here = new Map(); // key -> node of this search, with the steps nobody took yet
  const before = graph.troubles.length; let tried = 0; let repeated = 0; let cut = null; let working = 0; let told = 0;
  const meet = (config) => {
    if (!graph.nodes.has(config.key)) graph.nodes.set(config.key, { key: config.key, config, out: new Map() });
    for (const queue = [graph.nodes.get(config.key)]; queue.length;) {
      const node = queue.pop(); if (here.has(node.key)) continue;
      here.set(node.key, node);
      const steps = nextSteps(node.config, options);
      node.left = steps.filter((s) => !graph.edges.has(at(node, s)));
      for (const s of steps) { const e = graph.edges.get(at(node, s)); if (e?.to) queue.push(graph.nodes.get(e.to)); } // known from an earlier search
    }
    return graph.nodes.get(config.key);
  };
  const trouble = (found, node, step) => graph.troubles.push({ kind: found.kind || 'cannot be done', text: found.error, key: node?.key, step });
  const arrive = async (w) => {
    let config = await open(scenario, w);
    for (const s of start) if (!config.error) config = await take(s, w);
    return config;
  };
  const first = await arrive(0);
  if (first.error) throw new Error(`the page did not start: ${first.error}`);
  const root = meet(first); graph.starts.push({ key: root.key, scenario, steps: start, fresh: start.length === 0 });

  // the nearest configuration with a step left, from one or the other end
  const nearest = (from, most) => {
    const back = new Map([[from.key, null]]); let edge = [from];
    for (let d = 0; edge.length && d <= most; d++) {
      const next = [];
      for (const node of edge) {
        if (node.left?.length) { const path = []; for (let k = node.key; back.get(k); k = back.get(k).from) path.unshift(back.get(k)); return { node, path }; }
        for (const e of node.out.values()) if (e.to !== node.key && !e.unsure && !back.has(e.to) && here.has(e.to)) { back.set(e.to, e); next.push(graph.nodes.get(e.to)); }
      }
      edge = next;
    }
    return null;
  };
  async function work(w) {
    let node = w ? null : root; // where this worker's page is
    while (!cut) {
      if (tried >= limit) { cut = `${limit} steps tried`; break; }
      if (Date.now() > until) { cut = 'out of time'; break; }
      const afresh = nearest(root, Infinity); const near = node && node.config.on && !old(w) ? nearest(node, FRESH + (afresh?.path.length ?? 0)) : null;
      const go = near || afresh;
      if (graph.troubles.length > 200) { cut = 'too much went wrong'; break; }
      if (!go) { if (!working) break; await new Promise((r) => setTimeout(r, 20)); continue; } // another worker may still find something
      const step = go.node.left.shift(); working++;
      if (!near) { const c = await arrive(w); if (c.error) { trouble(c); node = null; } else node = meet(c); if (node && node !== root) { trouble({ kind: 'not the same twice', error: 'the page did not start the same way' }, root); node = null; } }
      for (const e of go.path) {
        if (!node) break;
        const found = await take(e.step, w); repeated++;
        if (!found.error && found.key === e.to) { node = graph.nodes.get(e.to); continue; }
        e.unsure = true; // do not count on this way again
        trouble(found.error ? found : { kind: 'same screen, another behaviour', error: `the same step from the same screen led elsewhere: ${difference(graph.nodes.get(e.to).config, found)}` }, graph.nodes.get(e.from), e.step);
        node = found.error ? null : meet(found); break;
      }
      if (node !== go.node) { go.node.left.unshift(step); working--; continue; }
      const found = await take(step, w); tried++;
      const edge = { from: node.key, step, to: null };
      if (found.error) { trouble(found, node, step); node = null; } else {
        edge.to = found.key; edge.outcome = found.outcomes[step.call]; if (found.lost) edge.lost = found.lost; const to = meet(found);
        node.out.set(stepKey(step), edge); node = to;
      }
      graph.edges.set(`${edge.from}${stepKey(step)}`, edge); working--;
      if (tried >= told + 250) { told = tried; log(`${scenario}: ${here.size} configurations, ${tried} steps tried, ${[...here.values()].reduce((n, x) => n + x.left.length, 0)} left`); }
    }
  }
  await Promise.all(Array.from({ length: workers }, (_, w) => work(w)));
  const unreached = [...here.values()].filter((n) => n.left.length).length;
  if (!cut && unreached) cut = `${unreached} configurations could not be come back to`;
  // A configuration is judged only when everything on it was tried: a control that
  // was left out may be the way on.
  const untried = (n) => n.config.controls.map((c) => c.key).filter((key) => options.skip?.includes(key) && !graph.edges.has(at(n, { do: 'click', control: key })));
  // A step that went wrong leaves a place nobody looked into.
  const wrong = graph.troubles.length - before; if (!cut && wrong) cut = `${wrong} steps went wrong`;
  const broken = new Set([...graph.edges.values()].filter((e) => !e.to).map((e) => e.from));
  for (const n of here.values()) { n.untried = untried(n); n.done = !n.left.length && !n.untried.length && !broken.has(n.key); }
  shortest(graph);
  log(`${scenario}: ${here.size} configurations, ${tried} steps tried${cut ? `, stopped: ${cut}` : ', none left'}`);
  return { graph, scenario, configurations: here.size, tried, repeated, exhausted: !cut, cut };
}

// Where two configurations part, for whoever has to find out why.
export function difference(a, b) {
  const [x, y] = [a, b].map((c) => (c.screen || '').split('\n')); const i = x.findIndex((t, n) => t !== y[n]);
  if (i >= 0 || x.length !== y.length) { const n = i < 0 ? x.length : i; return `"${x[n] ?? 'nothing more'}" one time and "${y[n] ?? 'nothing more'}" another`; }
  const part = ['waiting', 'time', 'focus', 'hidden', 'outcomes', 'states'].find((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  return part ? `${part}: ${JSON.stringify(a[part])} one time and ${JSON.stringify(b[part])} another` : 'the screen is the same, what lies behind it is not';
}

// Gives every configuration its shortest way from a start, earlier starts first.
function shortest(graph) {
  for (const n of graph.nodes.values()) n.steps = undefined;
  for (const s of graph.starts) {
    const root = graph.nodes.get(s.key); if (root.steps) continue;
    Object.assign(root, { scenario: s.scenario, steps: s.steps });
    for (let edge = [root]; edge.length;) {
      const next = [];
      for (const n of edge) for (const e of n.out.values()) { const to = graph.nodes.get(e.to); if (!to.steps) { Object.assign(to, { scenario: n.scenario, steps: [...n.steps, e.step] }); next.push(to); } }
      edge = next;
    }
  }
  // Come upon once, where a known step led elsewhere: told as a trouble, not judged.
  for (const [k, n] of graph.nodes) if (!n.steps) { graph.nodes.delete(k); for (const [id, e] of graph.edges) if (e.from === k || e.to === k) graph.edges.delete(id); }
}
// A trouble happened at a place: say the way there.
export const placed = (graph) => graph.troubles.map(({ key, step, ...t }) => { const n = graph.nodes.get(key); return { ...t, scenario: n?.scenario, steps: n?.steps && [...n.steps, ...(step ? [step] : [])] }; });

// ---------- what the search found ----------

const changeOf = (graph) => [...graph.edges.values()].filter((e) => e.to && e.to !== e.from).map((e) => ({ ...e, a: graph.nodes.get(e.from).config, b: graph.nodes.get(e.to).config }));

// Going to another tab and back may load the page again, but the page offers no
// such thing: a moment that only this leads out of is a dead end all the same.
const offered = (graph) => changeOf(graph).filter((e) => e.step.do !== 'return');
export const onlyReturn = (graph, node) => changeOf(graph).some((e) => e.from === node.key && e.step.do === 'return');

// Configurations that nothing leads out of, though the flow has not ended.
export function deadEnds(graph) {
  const left = new Set(offered(graph).map((e) => e.from));
  return [...graph.nodes.values()].filter((n) => n.done && n.config.on && !left.has(n.key));
}

// Groups of configurations that lead only to each other, with no end among them.
// A group with a configuration that was not looked into is not judged.
export function closedLoops(graph) {
  const out = new Map([...graph.nodes.keys()].map((k) => [k, []]));
  for (const e of offered(graph)) out.get(e.from).push(e.to);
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

// Presses that were lost, by the state it happened in: whatever moves there moves
// every control with it, so several controls are one fault.
export function lostPresses(graph) {
  const found = new Map();
  for (const e of graph.edges.values()) {
    if (!e.lost || !e.to) continue;
    const a = graph.nodes.get(e.from); const ids = Object.values(a.config.states).flat(); const region = Object.keys(a.config.states).find((r) => a.config.states[r].join() !== graph.nodes.get(e.to).config.states[r].join());
    const state = a.config.states[region]?.join() || ids.join(', '); const steps = [...a.steps, e.step]; const way = { control: e.lost, scenario: a.scenario, steps, key: e.to };
    if (!found.has(state)) found.set(state, { state, ways: [] });
    const { ways } = found.get(state); const i = ways.findIndex((w) => w.control === e.lost);
    if (i < 0) ways.push(way); else if (steps.length < ways[i].steps.length) ways[i] = way;
  }
  return [...found.values()];
}

// A call failed and no word on the page says so. First, for each call, the words
// that a failure brings: not there while waiting, not there after a good answer,
// and never there when nothing has failed. Then every failure after which none of
// those words is on screen.
export function silentFailures(graph) {
  const failed = []; const said = new Map();
  // Words that can be read without any failure: on whatever is reached without one.
  const well = new Set(graph.starts.filter((s) => !graph.nodes.get(s.key).config.failed).map((s) => s.key));
  for (const k of well) for (const e of graph.nodes.get(k).out.values()) if (e.outcome !== 'failed') well.add(e.to);
  const usual = new Set([...well].flatMap((k) => graph.nodes.get(k).config.texts));
  for (const e of graph.edges.values()) {
    if (!e.to || !(e.step.do === 'fail' || e.step.do === 'answer')) continue;
    const b = graph.nodes.get(e.to); const call = e.step.call;
    if (e.outcome !== 'failed' || !graph.nodes.get(e.to).config.on) continue; // once the flow ended, another page has to say it
    const a = graph.nodes.get(e.from); const answered = graph.edges.get(`${e.from}${stepKey({ do: 'answer', call })}`);
    const good = answered?.outcome === 'answered' ? graph.nodes.get(answered.to).config : null;
    const known = new Set([...usual, ...a.config.texts, ...(good ? good.texts : [])]);
    if (!said.has(call)) said.set(call, new Set());
    for (const t of b.config.texts) if (!known.has(t)) said.get(call).add(t);
    failed.push({ call, a, b, good });
  }
  return failed.filter(({ call, b }) => !b.config.texts.some((t) => said.get(call).has(t))).map(({ call, a, b, good }) => ({
    call, node: b,
    // the part of the page that the failure moved, if it moved one
    state: Object.keys(b.config.states).map((r) => [a.config.states[r]?.join(), b.config.states[r].join()]).find(([was, is]) => was !== is)?.[1] || null,
    looks: b.config.screen === a.config.screen ? 'as if it were still waiting' : good && b.config.screen === good.screen ? 'as if it had worked' : 'as if nothing had gone wrong',
  }));
}

// ---------- against the drawing ----------

// `flows` as flowfile.mjs reads them, one per region; a region's name is the
// first part of its states' ids. These words on an arrow stand for the step `return`.
const BACK = /^(or )?back from another tab$/i;
const parts = (label) => label.split(',').map((x) => x.trim()).filter(Boolean);
const others = (label) => parts(label).filter((x) => !BACK.test(x)).join(', ');
// What caused a step, and what a part of a label says did. A part that is neither
// a control's name nor one of these words is for people: null, and nothing holds it.
const nameOf = (control) => control.replace(/^\w+:/, '').replace(/ #\d+$/, '').toLowerCase();
const causeOf = (step) => (step.do === 'click' ? `click ${nameOf(step.control)}` : step.do);
const causeDrawn = (part, names) => (BACK.test(part) ? 'return' : /^(escape|outside)$/i.test(part) ? part.toLowerCase() : names.has(part.toLowerCase()) ? `click ${part.toLowerCase()}` : null);

export function compareWithFlows(graph, flows) {
  const nodes = [...graph.nodes.values()]; const changes = changeOf(graph); const out = [];
  const add = (kind, text, node, more = {}) => out.push({ kind, text, scenario: node?.scenario, steps: node?.steps, ...more });
  const visits = new Map(); // state -> the first configuration in it
  const names = new Set(nodes.flatMap((n) => n.config.controls.filter((c) => !c.typed || c.popup || c.role === 'combobox').map((c) => nameOf(c.key))).filter(Boolean)); const loose = new Set(); const untried = new Set();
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
      const k = `${sid(a)} → ${exit || sid(b)}`; const twin = drawn.get(k); // two arrows between the same states are one, with the causes of both
      const says = [...(twin ? parts(twin.label) : []), ...parts(label).filter((x) => x !== exit)].join(', ');
      drawn.set(k, { from: sid(a), to: exit || sid(b), ends: b === END, rest: b === END && !label && (twin?.rest ?? true), seen: false, label: says, by: new Set() });
    }
    const states = [...chart.nodes.values()].filter((n) => n.sid).map((n) => n.sid);
    for (const id of states) if (!visits.has(id)) out.push({ kind: 'never reached', text: `${id} is drawn, and the search never came to it` });
    const at = (config) => config.states[region]?.[0] ?? (config.on ? null : END);
    const everywhere = (config) => Object.values(config.states).flat();
    for (const s of graph.starts.filter((x) => x.fresh)) {
      const arrow = drawn.get(`${START} → ${at(graph.nodes.get(s.key).config)}`);
      if (arrow) arrow.seen = true; else add('arrow not drawn', `the page starts in ${at(graph.nodes.get(s.key).config)}`, graph.nodes.get(s.key));
    }
    const take = (arrow, step) => { arrow.seen = true; arrow.by.add(causeOf(step)); };
    const missing = new Map(); const moved = new Set(); const returns = new Set();
    for (const e of changes) {
      const [from, to] = [at(e.a), at(e.b)];
      if (!from || !to) continue; // already said: not drawn
      for (const arrow of drawn.values()) if (arrow.from === from && everywhere(e.b).includes(arrow.to) && !everywhere(e.a).includes(arrow.to)) take(arrow, e.step);
      if (from === to) { const own = drawn.get(`${from} → ${to}`); if (own) take(own, e.step); continue; } // another moment of the same state
      const arrow = drawn.get(`${from} → ${to}`);
      if (to === END) { e.leaves = true; if (arrow && !arrow.rest) { take(arrow, e.step); graph.edges.get(`${e.from}${stepKey(e.step)}`).drawn = true; } continue; }
      (e.step.do === 'return' ? returns : moved).add(from);
      if (!arrow) { const k = `${from} → ${to}`; if (!missing.has(k)) missing.set(k, e); continue; }
      take(arrow, e.step); arrow[e.step.do === 'return' ? 'back' : byPerson(e.step) ? 'person' : 'other'] ||= e;
    }
    for (const [k, e] of missing) add('arrow not drawn', k, { scenario: graph.nodes.get(e.from).scenario, steps: [...graph.nodes.get(e.from).steps, e.step] });
    // Nothing can be said of a cause that this search left out everywhere in that
    // state. One that was tried in any moment of it, and did nothing there, is judged.
    const untold = (id, cause) => {
      const inIt = nodes.filter((n) => at(n.config) === id);
      if (inIt.some((n) => [...n.out.values()].some((e) => causeOf(e.step) === cause))) return false;
      return cause === 'return' || inIt.some((n) => n.untried?.some((c) => causeOf({ do: 'click', control: c }) === cause));
    };
    for (const [k, arrow] of drawn) {
      if (!arrow.seen && !arrow.rest) out.push({ kind: 'arrow never taken', text: `${k} is drawn, and the search never took it` });
      // Each cause that can be told is held to its own step: coming back to the tab, or an
      // answer to another call, may load again what a dead button should have.
      const onlyBack = arrow.by.size === 1 && arrow.by.has('return'); const unseen = []; const skipped = [];
      for (const part of arrow.from === START ? [] : parts(arrow.label)) {
        const cause = causeDrawn(part, names);
        if (!cause) loose.add(part);
        else if (arrow.seen && !arrow.by.has(cause)) (untold(arrow.from, cause) ? skipped : unseen).push(part);
      }
      for (const part of skipped) untried.add(`"${part}" on ${k}`);
      const told = parts(others(arrow.label)).filter((part) => !skipped.includes(part)).join(', ');
      if (onlyBack && told) out.push({ kind: 'cause never seen', text: `${k}: the drawing says "${told}", and only going to another tab and back did it` });
      else for (const part of unseen) out.push({ kind: 'cause never seen', text: `${k}: the drawing says "${part}", and the search never saw that do it` });
      const row = chart.moves?.list.filter((m) => m.from === arrow.from && m.to === arrow.to) || [];
      // coming back is the person's doing only where the drawing names nothing else of theirs
      const person = arrow.person || (others(arrow.label) ? null : arrow.back);
      const wrong = row.length && ((person || arrow.back) && !row.some((m) => m.person) ? person || arrow.back : !person && arrow.other && row.every((m) => m.person) ? arrow.other : null);
      if (wrong) add('wrong cause', `${k}: the table says ${row.some((m) => m.person) ? 'the person' : 'not the person'}, the search saw ${wrong.step.do}`, graph.nodes.get(wrong.to));
    }
    arrows.push(...[...drawn.values()].filter((a) => !a.rest));
    const rests = new Set([...drawn.values()].filter((a) => a.ends).map((a) => a.from));
    const searched = (id) => nodes.every((n) => !n.left?.length || !Object.values(n.config.states).flat().includes(id)); // else the way on may be what was still to try
    for (const id of states) {
      if (!visits.has(id) || !visits.get(id).config.on || !searched(id) || moved.has(id) || rests.has(id)) continue;
      const inIt = nodes.filter((n) => Object.values(n.config.states).flat().includes(id));
      if (inIt.every((n) => n.done === false)) continue; // a control that was left out everywhere may be the way on
      const came = inIt.filter((n) => n.out.has(stepKey({ do: 'return' }))).length; const skipped = [...new Set(inIt.flatMap((n) => n.untried || []))];
      const only = (returns.has(id) ? 'leaving it, reloading it or going to another tab and back does' : 'leaving or reloading it does')
        + (returns.has(id) || came === inIt.length ? '' : `. Going to another tab and back was ${came ? 'tried in only some of its moments' : 'not tried'}`)
        + (skipped.length ? `. Left out in some of its moments: ${skipped.map((c) => `"${c.replace(/^\w+:/, '') || c.slice(0, -1)}"`).join(', ')}` : '');
      stuck.push({ kind: 'no way on', text: `${id}: nothing on the page moves it on; only ${only}`, state: id, scenario: visits.get(id).scenario, steps: visits.get(id).steps, key: visits.get(id).key });
    }
  }
  // the page was left from a place where no flow says it can be
  const left = changes.find((e) => e.leaves && !graph.edges.get(`${e.from}${stepKey(e.step)}`).drawn && !Object.values(e.b.states).flat().length);
  if (left) add('arrow not drawn', `the page is left by "${left.step.control || left.step.do}"`, graph.nodes.get(left.to));
  const known = new Set(flows.flatMap((f) => [...proposal(f.charts).nodes.values()].map((n) => n.sid)));
  for (const id of visits.keys()) if (!known.has(id)) add('not drawn', `${id} is found on the page, and no flow file has it`, visits.get(id));
  return { disagreements: out, stuck, reached: new Map([...visits].filter(([id]) => known.has(id))), drawn: known.size - (known.has(null) ? 1 : 0), arrows: { drawn: arrows.length, taken: arrows.filter((a) => a.seen).length }, loose: [...loose], untried: [...untried] };
}

// ---------- in words ----------

const CALLS = { answer: 'the server answers', fail: 'the server fails at' };
export function sayStep(step, calls = {}) {
  if (CALLS[step.do]) return `${CALLS[step.do]} "${calls[step.call] || step.call}"`;
  if (step.do === 'time') return 'a few seconds pass';
  if (step.do === 'return') return 'go to another tab and come back';
  if (step.do === 'fill') return `fill in ${step.name}`;
  if (step.do === 'escape') return 'press Escape';
  if (step.do === 'outside') return 'click outside';
  return `click ${step.control.replace(/^(\w+):(.*?)( #\d+)?$/, (_, role, name, n) => `"${name}"${n || ''}${role === 'button' ? '' : ` (${role})`}`)}`;
}
export const sayPath = (steps, calls) => (steps?.length ? steps.map((s) => sayStep(s, calls)).join(' → ') : 'on opening the page');

// ---------- is a configuration really one? ----------

// Two ways to the same configuration should behave the same from there on. The
// search takes that on trust when it stops at something already seen; here it is
// tried on fresh pages: arrive by the other way, take each next step, and compare.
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
  const differ = []; let next = 0; let tried = 0; const open = new Map(picked.map((o) => [o, 0])); for (const { o } of tasks) open.set(o, open.get(o) + 1);
  await Promise.all(Array.from({ length: workers }, async (_, w) => {
    while (next < tasks.length && Date.now() < until) {
      const { o, e } = tasks[next++]; tried++;
      const found = await visit(o.scenario, [...o.steps, e.step], w, o.to.key);
      open.set(o, open.get(o) - 1);
      if (found.error || found.key !== e.to) differ.push({ kind: 'same screen, another behaviour', text: found.error || `the next step leads somewhere else: ${difference(graph.nodes.get(e.to).config, found)}`, scenario: o.scenario, steps: [...o.steps, e.step], instead: [...o.to.steps, e.step] });
    }
  }));
  return { ways: others.length, picked: picked.length, sampled: [...open.values()].filter((n) => !n).length, tried, differ };
}

// The plainest way to show a state: little going on around it, then few steps.
export function plainest(graph, plain = () => true) {
  const best = new Map();
  for (const n of graph.nodes.values()) {
    const cost = (plain(n) ? 0 : 1000) + n.config.waiting.length * 10 + n.steps.filter((s) => s.do === 'fail' || s.do === 'return').length * 3 + n.steps.length;
    for (const id of Object.values(n.config.states).filter((ids) => ids.length === 1).flat()) if (!best.has(id) || cost < best.get(id).cost) best.set(id, { cost, node: n });
  }
  return new Map([...best].map(([id, { node }]) => [id, node]));
}
