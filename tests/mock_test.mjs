// mock_test.mjs — flow-mock without a browser: the server boundary, and the
// search and its verdicts on a small made-up page, with a fault planted for each.
// Node built-ins only: node tests/mock_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BoundaryError, edit, stubRoute, stubServerFunctions } from '../.flowchad/skills/flow-mock/scripts/boundary.mjs';
import { checkMerges, closedLoops, compareWithFlows, deadEnds, difference, explore, lostPresses, nextSteps, plainest, sayPath, silentFailures } from '../.flowchad/skills/flow-mock/scripts/graph.mjs';
import { parseFlowFile } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
import { agrees, check, inWords } from '../.flowchad/skills/flow-mock/scripts/explore.mjs';
import { noticeOf, notices, packageOf, styledBy } from '../.flowchad/skills/flow-mock/scripts/notices.mjs';
import { keyOf } from '../.flowchad/skills/flow-mock/runtime/mock.js';
import { unseen } from '../.flowchad/skills/flow-mock/runtime/react-query.js';
import { memoryWindow } from '../.flowchad/skills/flow-mock/runtime/address.js';
import { askedWith, refuse, routed } from '../.flowchad/skills/flow-mock/runtime/http.js';
import { pageData } from '../.flowchad/skills/flow-mock/scripts/page.mjs';

let failures = 0;
const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

// ---------- the boundary ----------

await test('each server function becomes a call by its own name, and types go', () => {
  const out = stubServerFunctions('import { env } from "cloudflare:workers";\nexport type Row = { id: string };\nexport const getA = createServerFn({ method: "GET" }).handler(() => env.X);\nexport const setB = createServerFn({\n  method: "POST",\n});\n');
  assert.match(out, /export const getA = \(input\) => globalThis\.flowMock\.call\("getA", input\?\.data\)/);
  assert.match(out, /setB/); assert.doesNotMatch(out, /cloudflare|Row/);
});
await test('an export nobody can classify stops the build', () => {
  for (const odd of ['export const LIMIT = 5;', 'export default x;', 'export { a } from "./b";', 'export function f() {}', 'export async function f() {}', 'export * from "./c";']) assert.throws(() => stubServerFunctions(`export const a = createServerFn();\n${odd}`, 'f.ts'), (e) => e instanceof BoundaryError && e.message.startsWith('f.ts:2'), odd);
  assert.throws(() => stubServerFunctions('const a = 1;'), BoundaryError);
});
await test('a request-only route keeps its address and nothing else', () => {
  assert.match(stubRoute('import x from "@/server/y";\nexport const Route = createFileRoute("/api/auth/$")({ server: {} });'), /createFileRoute\("\/api\/auth\/\$"\)\(\{\}\)/);
  assert.throws(() => stubRoute('export const Route = create("/x")({});'), BoundaryError);
});
await test('an edit is made where its text is, once, and nowhere else', () => {
  assert.equal(edit('a b c', [{ find: 'b', replace: '$&' }], 'f'), 'a $& c');
  for (const text of ['a c', 'b b']) assert.throws(() => edit(text, [{ find: 'b', replace: 'x' }], 'f'), BoundaryError);
});

// ---------- an app that asks with fetch() ----------

await test('a request is a call by name, with its parts, and the first route that fits', () => {
  const routes = { 'GET /api/teams/mine': 'mine', 'GET /api/teams/:id': 'team', 'DELETE /api/teams/:id': 'drop' };
  assert.deepEqual(routed(routes, 'GET', '/api/teams/mine'), { name: 'mine', params: {} });
  assert.deepEqual(routed(routes, 'DELETE', '/api/teams/a%20b'), { name: 'drop', params: { id: 'a b' } });
  for (const [m, p] of [['POST', '/api/teams/1'], ['GET', '/api/teams'], ['GET', '/api/teams/1/x']]) assert.equal(routed(routes, m, p), null);
});
await test('what the server says, its refusal and its failure arrive as the app would get them', async () => {
  const asked = []; const gaps = []; let on = true;
  const say = { read: () => ({ a: 1 }), none: () => undefined, no: () => { throw refuse(409, { error: 'taken' }); }, broken: () => { throw new Error('INTERNAL_ERROR'); } };
  const get = askedWith({ 'GET /read/:id': 'read', 'POST /none': 'none', 'GET /no': 'no', 'GET /broken': 'broken' })({ call: async (name, data) => { asked.push([name, data]); return say[name](); }, onPage: () => on, complain: (t) => gaps.push(t) });
  assert.deepEqual(await (await get('/read/7?q=x')).json(), { a: 1 });
  assert.equal((await get('/none', { method: 'post', body: '{"b":2}' })).status, 204);
  assert.deepEqual(asked, [['read', { params: { id: '7' }, query: { q: 'x' } }], ['none', { body: { b: 2 } }]]);
  const no = await get('/no'); assert.equal(no.status, 409); assert.deepEqual(await no.json(), { error: 'taken' });
  const broken = await get('/broken'); assert.equal(broken.status, 500); await assert.rejects(broken.json());
  await assert.rejects(get('/other'), TypeError); assert.deepEqual(gaps, ['The page asked for GET /other, which nothing answers']);
  on = false; assert.equal(await Promise.race([get('/other'), new Promise((r) => setTimeout(r, 20, 'waits'))]), 'waits');
});
await test('what the app sent arrives however it was sent, and what cannot be read is said', async () => {
  const got = []; const gaps = []; const make = (call) => askedWith({ 'POST /save': 'save', 'GET /find': 'find', 'GET https://api.example/save': 'far' })({ call, onPage: () => true, complain: (t) => gaps.push(t) });
  const get = make(async (name, data) => { got.push([name, data]); return 1; }); const body = async (b, ...more) => { await get('/save', { method: 'POST', body: b, ...more }); return got.pop()[1].body; };
  const to = 'https://app.invalid/save'; const form = new FormData(); form.append('to', 'a'); form.append('to', 'b'); form.append('file', new File(['xy'], 'a.txt', { type: 'text/plain' }));
  const read = { to: ['a', 'b'], file: { name: 'a.txt', type: 'text/plain', size: 2 } };
  assert.equal(await body('plain words'), 'plain words'); assert.deepEqual(await body(form), read); assert.deepEqual(await body(new URLSearchParams('a=1&b=2')), { a: '1', b: '2' });
  for (const [b, as] of [['{"b":2}', { b: 2 }], [form, read], [new URLSearchParams('a=1'), { a: '1' }]]) { await get(new Request(to, { method: 'POST', body: b })); assert.deepEqual(got.pop(), ['save', { body: as }]); }
  await get('/find?tag=x&tag=y&q=z'); assert.deepEqual(got.pop(), ['find', { query: { tag: ['x', 'y'], q: 'z' } }]);
  await get('https://api.example/save'); assert.equal(got.pop()[0], 'far');
  const had = globalThis.flowWindow; globalThis.flowWindow = { location: { href: 'https://me.example/#/a' } }; await get('https://me.example/find'); assert.equal(got.pop()[0], 'find'); globalThis.flowWindow = had;
  await assert.rejects(get('https://api.example/find'), TypeError); await assert.rejects(body(new Blob(['x'])), TypeError); assert.equal(got.length, 0);
  assert.deepEqual(gaps, ['The page asked for GET https://api.example/find, which nothing answers', 'The page sent POST /save with a body of the kind Blob, which this mockup does not read']);
});
await test('a request that the app gives up on ends for the app', async () => {
  let asked = 0; let answer; const get = askedWith({ 'GET /find': 'find' })({ call: () => { asked++; return new Promise((done) => { answer = done; }); }, onPage: () => true, complain: assert.fail });
  const named = (e) => e.name === 'AbortError'; await assert.rejects(get('/find', { signal: AbortSignal.abort() }), named); assert.equal(asked, 0);
  const stop = new AbortController(); const going = get('/find', { signal: stop.signal }); setTimeout(() => stop.abort(), 5); await assert.rejects(going, named); assert.equal(asked, 1); answer(1);
  for (const input of ['/find', new Request('https://app.invalid/find')]) { const now = new AbortController(); const soon = input.url ? get(new Request(input, { signal: now.signal })) : get(input, { signal: now.signal }); now.abort(); await assert.rejects(soon, named); } assert.equal(asked, 1);
  const late = new AbortController(); const done = get('/find', { signal: late.signal }); setTimeout(() => answer(1), 5); assert.equal((await done).status, 200); late.abort();
});
await test('a style sheet is followed into the packages that its packages pull in', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'styles-'))); const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  put('app.css', '@import "@me/ui/styles.css";\n@source "./";'); put('node_modules/@me/ui/package.json', '{"exports":{"./styles.css":"./dist/all.css"}}');
  put('node_modules/@me/ui/dist/all.css', '@import "./base.css";\n@import "a-font";'); put('node_modules/@me/ui/dist/base.css', '@import "./all.css";\n@plugin "a-plugin";');
  put('node_modules/a-font/package.json', '{"main":"index.css"}'); put('node_modules/a-font/index.css', '@font-face {}'); put('node_modules/a-plugin/package.json', '{"main":"index.js"}');
  assert.deepEqual([...styledBy(path.join(dir, 'app.css'))].map((d) => path.relative(path.join(dir, 'node_modules'), d)).sort(), ['@me/ui', 'a-font', 'a-plugin']);
  fs.rmSync(dir, { recursive: true });
});

// ---------- a page in a few lines ----------

// A list that loads, fails, is tried again, and opens an item. `fault` breaks it.
function page(fault) {
  const fresh = () => ({ list: 'loading', waiting: ['load'], outcome: {}, on: true, trap: 0 });
  const apply = (s, step) => {
    if (step.do === 'answer') { s.waiting = []; s.outcome.load = 'answered'; s.list = 'shown'; }
    if (step.do === 'fail') { s.waiting = []; s.outcome.load = 'failed'; s.ever = true; s.list = fault === 'loop' ? 'trap' : 'failed'; }
    if (step.control === 'button:Try again') { s.list = 'retrying'; s.waiting = ['load']; }
    if (step.control === 'button:Continue') s.trap = 1 - s.trap;
    if (step.control === 'link:An item') s.on = false;
  };
  const texts = (s) => ({ loading: ['Wait'], shown: ['An item'], failed: fault === 'silent' ? ['Wait'] : fault === 'dead end' ? ['Broken'] : ['Broken', 'Try again'], retrying: ['Broken', 'Trying'], trap: [`Trap ${s.trap}`, 'Continue'] })[s.list];
  const controls = (s) => ({ shown: ['link:An item'], failed: fault === 'dead end' ? [] : ['button:Try again'], trap: ['button:Continue'] })[s.list] || [];
  const show = (s) => {
    const states = !s.on ? { list: [] } : fault === 'undrawn' && s.list === 'retrying' ? { list: [] } : fault === 'twice' && s.list === 'shown' ? { list: ['list.shown', 'list.failed'] } : { list: [`list.${s.list}`] };
    const c = { on: s.on, states, screen: texts(s).join('\n'), texts: texts(s), waiting: s.waiting, time: false, outcomes: s.outcome, controls: controls(s).map((key) => ({ key, role: key.split(':')[0], popup: false, typed: false })), open: false };
    return structuredClone({ ...c, outcomes: s.outcome, failed: !!s.ever, key: JSON.stringify([s.list, s.waiting, s.on, s.trap]) });
  };
  let now; const open = async () => show(now = fresh()); const step = async (x) => { apply(now, x); return show(now); };
  return { open, step, visit: async (_, steps) => { let c = await open(); for (const x of steps) c = await step(x); return c; } };
}
const FLOW = (more = '', rows = '', moves = '') => parseFlowFile(`# List
- **Value moment:** Shown (\`list.shown\`).
\`\`\`mermaid
stateDiagram-v2
    state "list.loading<br/>Loading" as loading
    state "list.shown<br/>Shown" as shown
    state "list.failed<br/>Failed" as failed
    state "list.retrying<br/>Again" as retrying
    [*] --> loading
    loading --> shown : answers
    loading --> failed : fails
    failed --> retrying : Try again
    retrying --> shown : answers
    retrying --> failed : fails
    shown --> [*] : open an item
${more}\`\`\`
## States
| ID | Shows | Code |
| --- | --- | --- |
| \`list.loading\` | a | b |
${rows}
## Transitions
| From | To | Caused by |
| --- | --- | --- |
| \`list.loading\` | \`list.shown\` / \`list.failed\` | server: answers / fails |
| \`list.failed\` | \`list.retrying\` | you: Try again |
| \`list.retrying\` | \`list.shown\` / \`list.failed\` | server: answers / fails |
${moves}`, 'list');
const look = async (fault, flow = FLOW(), more = {}) => { const p = page(fault); const r = await explore({ ...p, scenario: 'one', ...more }); return { ...r, visit: p.visit, ...compareWithFlows(r.graph, [flow]) }; };
const said = (items) => items.map((x) => `${x.kind}: ${x.text}`);

await test('a page that is as drawn raises nothing, and the search ends by itself', async () => {
  const r = await look();
  assert.ok(r.exhausted); assert.deepEqual(said(r.disagreements), []); assert.deepEqual(said(r.stuck), []);
  assert.deepEqual([deadEnds(r.graph), closedLoops(r.graph), silentFailures(r.graph)], [[], [], []]);
  assert.equal(r.reached.size, 4); assert.deepEqual(r.arrows, { drawn: 7, taken: 7 });
  assert.equal(sayPath(r.reached.get('list.retrying').steps, { load: 'load the list' }), 'the server fails at "load the list" → click "Try again"');
});
await test('a state and an arrow that are drawn and never found', async () => {
  const r = await look(null, FLOW('    state "list.offline<br/>No" as offline\n    loading --> offline : gone\n    offline --> loading : back\n'));
  assert.deepEqual(said(r.disagreements), ['never reached: list.offline is drawn, and the search never came to it', 'arrow never taken: list.loading → list.offline is drawn, and the search never took it', 'arrow never taken: list.offline → list.loading is drawn, and the search never took it']);
});
await test('a moment nobody drew, with the way to it', async () => {
  const r = await look('undrawn'); const x = r.disagreements.find((d) => d.kind === 'not drawn');
  assert.match(x.text, /^list: no state/); assert.deepEqual(x.steps.map((s) => s.do), ['fail', 'click']);
});
await test('two states that claim the same moment', async () => {
  assert.ok((await look('twice')).disagreements.some((d) => d.kind === 'two states at once' && /list\.shown and list\.failed/.test(d.text)));
});
await test('an arrow the page takes and nobody drew, and a cause the table has wrong', async () => {
  const cut = FLOW(); const chart = cut.charts[0]; chart.edges = chart.edges.filter(([a, b]) => !(a === 'retrying' && b === 'failed'));
  assert.ok(said((await look(null, cut)).disagreements).includes('arrow not drawn: list.retrying → list.failed'));
  const wrong = FLOW(); for (const m of wrong.charts[0].moves.list) if (m.from === 'list.failed') m.person = false;
  assert.deepEqual((await look(null, wrong)).disagreements.map((d) => d.kind), ['wrong cause']);
});
await test('a dead end', async () => {
  const r = await look('dead end'); const [n, ...others] = deadEnds(r.graph);
  assert.equal(others.length, 0); assert.deepEqual(n.steps, [{ do: 'fail', call: 'load' }]);
  assert.deepEqual(r.stuck.map((s) => s.state), ['list.failed']);
});
await test('a closed loop, and not the loop a person can leave', async () => {
  const [g, ...others] = closedLoops((await look('loop')).graph);
  assert.equal(others.length, 0); assert.equal(g.length, 2); assert.deepEqual(g[0].steps, [{ do: 'fail', call: 'load' }]);
});
await test('a failure without a word', async () => {
  const found = silentFailures((await look('silent')).graph); // at first, and after Try again
  assert.deepEqual(found.map((s) => [s.call, s.state, s.node.steps.length]), [['load', 'list.failed', 1], ['load', 'list.failed', 1]]);
  assert.equal(found[0].looks, 'as if it were still waiting');
});
await test('presses that were lost in one state are one fault, with a way for each control', async () => {
  const p = page(); const step = async (x) => ({ ...(await p.step(x)), lost: x.control === 'button:Try again' ? 'Try again' : null });
  const [found, ...others] = lostPresses((await explore({ ...p, step, scenario: 'one' })).graph);
  assert.equal(others.length, 0); assert.deepEqual([found.state, found.ways.map((w) => [w.control, w.steps.length])], ['list.failed', [['Try again', 2]]]);
});
await test('a control that was left out may be the way on, so nothing is judged there', async () => {
  const r = await look(null, FLOW(), { options: { skip: ['button:Try again'] } });
  assert.ok(r.exhausted); assert.deepEqual(deadEnds(r.graph), []);
});
await test('where two looks at one moment part', () => {
  assert.equal(difference({ screen: 'a\nb' }, { screen: 'a' }), '"b" one time and "nothing more" another');
  assert.match(difference({ screen: 'a', time: true }, { screen: 'a', time: false }), /^time: true/);
});
await test('a search that was stopped says so, and judges nothing it did not finish', async () => {
  const r = await look('loop', FLOW(), { limit: 2 });
  assert.equal(r.exhausted, false); assert.equal(r.cut, '2 steps tried'); assert.equal(r.tried, 2);
  assert.deepEqual([deadEnds(r.graph), closedLoops(r.graph)], [[], []]);
});
await test('two ways to one moment are tried onward, and one that behaves otherwise is told', async () => {
  const r = await look(); const fine = await checkMerges({ graph: r.graph, visit: r.visit });
  assert.ok(fine.sampled > 0); assert.deepEqual(fine.differ, []);
  const moody = async (scenario, steps) => { const c = await r.visit(scenario, steps); return steps.length > 3 ? { ...c, key: 'elsewhere' } : c; };
  assert.ok((await checkMerges({ graph: r.graph, visit: moody })).differ.length);
});
await test('what can be done next: the server, time, the person, and nothing once the flow ended', () => {
  const c = { on: true, waiting: ['save'], time: true, open: true, controls: [{ key: 'textbox:Name', role: 'textbox', typed: true }, { key: 'button:Save', role: 'button' }, { key: 'button:', role: 'button' }] };
  const fills = [{ name: 'a name', values: { 'textbox:Name': 'x' } }, { name: 'a price', values: { 'textbox:Price': '1' } }];
  assert.deepEqual(nextSteps(c, { fills, skip: ['button:'] }).map((s) => s.control || s.name || s.do), ['answer', 'fail', 'time', 'button:Save', 'a name', 'escape', 'outside', 'return']);
  assert.deepEqual(nextSteps({ ...c, on: false }), []);
});
await test('the page gets every state, its plainest path, and what is wrong with it', async () => {
  const r = await look('dead end'); const paths = Object.fromEntries([...plainest(r.graph)].map(([id, n]) => [id, { scenario: n.scenario, steps: n.steps }]));
  const d = pageData([FLOW()], { title: 'T', calls: {} }, { paths, findings: r.stuck });
  const by = Object.fromEntries(d.groups[0].states.map((s) => [s.id, s]));
  assert.deepEqual(by['list.shown'].path.steps, [{ do: 'answer', call: 'load' }]); assert.equal(by['list.retrying'].path, null);
  assert.equal(by['list.failed'].hash, 'list-failed'); assert.equal(by['list.failed'].problems.length, 1); assert.ok(by['list.loading'].rest); assert.equal(by['list.shown'].name, 'Shown');
});

// ---------- what no screen shows ----------

await test('two moments that look the same and wait for different things have two keys', () => {
  const look = { on: true, screen: 'Projects', asking: ['getProjects'], time: false, reads: [], data: {}, focus: null };
  const [a, b] = [{ writes: ['spring-fair'], waits: [['restoreProject', ['projects']]] }, { writes: [], waits: [] }];
  assert.notEqual(keyOf({ ...look, hidden: a }), keyOf({ ...look, hidden: b }));
  for (const [k, v] of Object.entries({ on: false, screen: 'x', asking: [], time: true, reads: [1], data: { a: 1 }, focus: 'x' })) assert.notEqual(keyOf({ ...look, [k]: v }), keyOf(look), k);
});

// As much of React Query as decides who waits for what: a reload asked for by a
// write replaces one that is going on, and whoever waited for that one waits on.
function library() {
  let made = 0; const forgotten = [];
  class Query {
    constructor(hash) { this.queryHash = hash; this.state = { status: 'success', fetchStatus: 'idle', isInvalidated: false }; }
    fetch(replace = true) {
      if (this.now && !replace) return this.now.promise;
      made++; const old = this.now; const now = {}; now.promise = new Promise((ok, no) => Object.assign(now, { ok, no })); this.now = now; this.state.fetchStatus = 'fetching'; old?.no('replaced');
      return now.promise.catch((e) => { if (e === 'replaced') return this.now.promise; throw e; });
    }
    end(how) { const { now } = this; this.now = null; this.state.fetchStatus = 'idle'; now[how](); }
  }
  const queries = ['projects', 'archived'].map((h) => new Query(h)); const mutations = [];
  const client = { getQueryCache: () => ({ getAll: () => queries, subscribe() {} }), getMutationCache: () => ({ getAll: () => mutations }), refetchQueries: () => Promise.all(queries.map((q) => q.fetch().catch(() => {}))) };
  const mock = { made: () => made, forget: (ids) => forgotten.push(...ids), lastWrite: () => ({ name: 'restoreProject' }) };
  const restore = (id) => { const m = { state: { status: 'pending', variables: id } }; mutations.push(m); client.refetchQueries().then(() => { m.state.status = 'success'; }); };
  return { client, mock, forgotten, restore, projects: queries[0], archived: queries[1], rest: () => new Promise((r) => setTimeout(r, 5)) };
}
await test('a write is seen to wait for its reloads, and no longer than it does', async () => {
  const l = library(); const read = unseen(l.client, l.mock);
  l.restore('one'); assert.deepEqual([read().writes, read().waits], [['one'], [['restoreProject', ['archived', 'projects']]]]);
  l.projects.end('no'); await l.rest(); assert.deepEqual(read().waits, [['restoreProject', ['archived']]]);
  l.projects.fetch(); const again = read(); // Try again: the same two calls are on their way, and the write waits for one
  assert.deepEqual(again.queries.map((q) => q[2]), ['fetching', 'fetching']); assert.deepEqual(again.waits, [['restoreProject', ['archived']]]);
  l.archived.end('ok'); await l.rest(); assert.deepEqual([read().writes, read().waits], [[], []]);
});
await test('a reload that is replaced by another is still waited for', async () => {
  const l = library(); const read = unseen(l.client, l.mock); l.restore('one'); l.projects.fetch(); await l.rest();
  assert.deepEqual(read().waits, [['restoreProject', ['archived', 'projects']]]); assert.deepEqual(l.forgotten, [1]); // and the first request is let go
  l.archived.end('ok'); l.projects.end('ok'); await l.rest(); assert.deepEqual(read().waits, []);
});

// ---------- the verdict ----------

const PLAN = { title: 'T', calls: { load: 'load the list' }, bounds: ['One window.'], explorations: [{ name: 'all of it', scenario: 'one' }] };
// A whole check of the made-up page; `bend` changes its steps or visits.
const judge = async (fault, bend = (d) => d, more = {}) => { const p = page(fault); return check({ drive: bend({ ...p, restless: [], opened: () => 1, old: () => false }), workers: 1, plan: PLAN, flows: [FLOW()], ...more }); };

await test('a page that is as drawn passes, and the report says it was finished', async () => {
  const r = await judge(); assert.deepEqual([r.exhausted, r.merges.sampled, agrees(r)], [true, r.merges.picked, true]);
  const words = inWords(r, PLAN.calls); assert.doesNotMatch(words, /NOT FINISHED|NOT exhausted/); assert.match(words, /Nowhere\./);
});
await test('a search that ran out of time fails, and the report says so first', async () => {
  const r = await judge(null, (d) => d, { minutes: -10 });
  assert.equal(r.exhausted, false); assert.equal(agrees({ ...r, disagreements: [], troubles: [], merges: { ...r.merges, differ: [] } }), false);
  const lines = inWords(r, PLAN.calls).split('\n'); assert.match(lines[2], /^\*\*NOT FINISHED.*"all of it" stopped: out of time/);
  assert.ok(!lines.some((l) => /^(Nowhere|Nothing|Nothing found)\.$/.test(l)));
});
await test('a step that goes wrong leaves the search unfinished', async () => {
  const r = await judge(null, (d) => ({ ...d, step: async (s) => (s.control === 'button:Try again' ? { kind: 'cannot be done', error: 'it fell over' } : d.step(s)) }));
  assert.deepEqual([r.exhausted, agrees(r)], [false, false]); assert.match(r.runs[0].cut, /steps went wrong/);
});
await test('a sample that differs fails, and one that was cut short is not counted', async () => {
  const bend = (d) => ({ ...d, visit: async (scenario, steps) => { const c = await d.visit(scenario, steps); return steps.length > 3 ? { ...c, key: 'elsewhere' } : c; } });
  const r = await judge(null, bend); assert.ok(r.merges.differ.length); assert.equal(agrees({ ...r, troubles: [], disagreements: [] }), false);
  const g = (await look()).graph; const none = await checkMerges({ graph: g, visit: page().visit, until: 0 });
  assert.ok(none.picked > 0); assert.equal(none.sampled, 0);
  assert.equal(agrees({ exhausted: true, disagreements: [], troubles: [], merges: none }), false);
});
await test('a lost press is walked once more, and told when it was not lost again', async () => {
  const losing = (d, always) => ({ ...d, step: async (s) => ({ ...(await d.step(s)), lost: s.control === 'button:Try again' ? 'Try again' : null }), visit: async (sc, steps) => ({ ...(await d.visit(sc, steps)), lost: always && steps.at(-1)?.control === 'button:Try again' ? 'Try again' : null }) });
  const yes = await judge(null, (d) => losing(d, true)); assert.deepEqual(yes.findings.map((f) => [f.kind, f.state, f.controls]), [['lost press', 'list.failed', ['Try again']]]); assert.ok(agrees(yes));
  const no = await judge(null, (d) => losing(d, false)); assert.ok(no.troubles.some((t) => /was not lost this time/.test(t.text))); assert.ok(!agrees(no));
});
await test('a list that is cut says how long it was', async () => {
  const r = await judge(null, (d) => ({ ...d, restless: Array.from({ length: 8 }, (_, i) => i) }));
  assert.equal(r.troubles.length, 6); assert.equal(r.troubles.at(-1).text, 'and 3 more of these, 8 in all');
});
await test('coming back to the tab is tried, and is no way out that the page offers', async () => {
  const p = page('dead end'); const step = async (x) => (x.do === 'return' && (await p.step({ do: 'look' })).screen === 'Broken' ? p.step({ control: 'button:Try again' }) : p.step(x));
  const r = await explore({ ...p, step, scenario: 'one' }); const c = compareWithFlows(r.graph, [FLOW()]);
  assert.deepEqual(deadEnds(r.graph).map((n) => n.steps), [[{ do: 'fail', call: 'load' }]]);
  assert.equal(c.stuck[0].text, 'list.failed: nothing on the page moves it on; only leaving it, reloading it or going to another tab and back does');
});

await test('a dead button is not proved by coming back to the tab', async () => {
  const p = page(); const was = () => p.step({ do: 'look' });
  const step = async (x) => (x.control === 'button:Try again' ? was() : x.do === 'return' && (await was()).states.list[0] === 'list.failed' ? p.step({ control: 'button:Try again' }) : p.step(x));
  const told = async (label) => { const f = FLOW(); const r = await explore({ ...p, step, scenario: 'one' }); f.charts.forEach((c) => c.edges.forEach((e) => { if (e.label === 'Try again') e.label = label; if (e[2] === 'Try again') e[2] = label; })); return said(compareWithFlows(r.graph, [f]).disagreements); };
  for (const label of ['Try again', 'Try again, back from another tab']) assert.deepEqual(await told(label), ['cause never seen: list.failed → list.retrying: the drawing says "Try again", and only going to another tab and back did it'], label);
  assert.deepEqual(await told('back from another tab'), []);
});
await test('what was not tried is not called tried', async () => {
  const stuck = async (more) => said((await look('dead end', FLOW(), more)).stuck);
  assert.match((await stuck({ options: { comeBack: false } }))[0], /only leaving or reloading it does\. Going to another tab and back was not tried$/);
  assert.match((await stuck())[0], /only leaving or reloading it does$/);
  assert.deepEqual(said((await look(null, FLOW(), { options: { skip: ['button:Try again'] } })).stuck), []);
  const r = await judge(null); assert.ok(r.bounds.some((b) => /the mouse/.test(b)));
});

// The made-up page with a dead Try again, where coming back and `also` do its work.
const deadButton = (also) => {
  const p = page(); const asks = (c) => (also && c.states.list?.[0] === 'list.failed' ? { ...c, waiting: ['other'] } : c);
  return { ...p, scenario: 'one', open: async () => asks(await p.open()), step: async (x) => {
    const was = await p.step({ do: 'look' });
    if (was.states.list[0] !== 'list.failed') return asks(await p.step(x));
    return asks(await (x.do === 'return' || x.do === also ? p.step({ control: 'button:Try again' }) : p.step({ do: 'look' })));
  } };
};
const drawnAs = (label, more) => { const f = FLOW(more); f.charts.forEach((c) => c.edges.forEach((e) => { if (e[2] === 'Try again') e[2] = label; })); return f; };
const against = async (p, flow) => { const r = await explore({ scenario: 'one', ...p }); assert.ok(r.exhausted); return said(compareWithFlows(r.graph, [flow]).disagreements); };
const BOTH = 'Try again, back from another tab';
await test('a dead button is told though an answer does its work too', async () => {
  const dead = ['cause never seen: list.failed → list.retrying: the drawing says "Try again", and the search never saw that do it'];
  const told = await against(deadButton('answer'), drawnAs(BOTH)); assert.deepEqual(told.filter((x) => x.startsWith('cause')), dead);
  // words nothing can be held to: then the table's "you" is what the answer contradicts
  assert.ok((await against(deadButton('answer'), drawnAs('ask once more, back from another tab'))).some((x) => /^wrong cause: list\.failed → list\.retrying: the table says the person, the search saw answer/.test(x)));
});
await test('each cause on an arrow is held to its own step', async () => {
  const back = ['cause never seen: list.failed → list.retrying: the drawing says "back from another tab", and the search never saw that do it'];
  for (const label of [BOTH, 'back from another tab']) assert.deepEqual(await against(page(), drawnAs(label)), back, label);
  assert.deepEqual(await against({ ...page(), options: { comeBack: false } }, drawnAs(BOTH)), []); // not tried, so not said
  for (const turn of [false, true]) { // two arrows between the same states
    const f = FLOW('    failed --> retrying : back from another tab\n'); if (turn) f.charts.forEach((c) => c.edges.reverse());
    assert.match((await against(deadButton(), f)).join(), /"Try again", and only going to another tab and back did it/);
  }
  const r = await judge(); assert.ok(r.bounds.some((b) => /words for people.*"answers", "fails", "open an item"/.test(b)) && !r.bounds.some((b) => /"Try again"/.test(b)));
});
await test('a button left out in one moment of a state is judged by the others', async () => {
  // Try again is dead and Retry works; a second search leaves Try again out, later on
  const p = page(); let late = false; const dress = (c) => (c.states.list[0] !== 'list.failed' ? c : { ...c, key: `${c.key}${late ? ' late' : ''}`, time: !late, controls: ['button:Try again', 'button:Retry'].map((key) => ({ key, role: 'button' })) });
  const drive = { open: async () => { late = false; return dress(await p.open()); }, step: async (x) => { if (x.do === 'time') late = true; return dress(await p.step(x.control === 'button:Try again' ? { do: 'look' } : x.control === 'button:Retry' ? { control: 'button:Try again' } : x)); } };
  const skip = { options: { skip: ['button:Try again'] } }; const dead = /^cause never seen: .*"Try again", and the search never saw that do it$/;
  const judged = async (...runs) => { let graph; for (const r of runs) ({ graph } = await explore({ ...drive, scenario: 'one', graph, ...r })); return compareWithFlows(graph, [drawnAs('Try again, Retry')]); };
  const some = await judged({ limit: 5 }, skip); assert.match(said(some.disagreements)[0], dead); assert.deepEqual(some.untried, []);
  const none = await judged(skip); assert.deepEqual(said(none.disagreements), []); assert.deepEqual(none.untried, ['"Try again" on list.failed → list.retrying']);
  const back = compareWithFlows((await explore({ ...deadButton(), ...skip })).graph, [drawnAs(BOTH)]); assert.deepEqual([said(back.disagreements), back.untried.length], [[], 1]);
  const r = await judge(null, (d) => d, { plan: { ...PLAN, explorations: [{ name: 'A', scenario: 'one', comeBack: false }] }, flows: [drawnAs(BOTH)] }); assert.ok(r.bounds.some((b) => /^Drawn, and left out.*"back from another tab" on/.test(b)));
});
await test('an arrow from a state to itself is checked, and a start has no cause to hold', async () => {
  assert.deepEqual(await against(page(), FLOW('    failed --> failed : Try again\n')), ['arrow never taken: list.failed → list.failed is drawn, and the search never took it']);
  const f = FLOW(); f.charts.forEach((c) => c.edges.forEach((e) => { if (e[2] === '' || e[2] === undefined) e[2] = 'Try again'; })); assert.deepEqual(await against(page(), f), []);
});
await test('what was left out somewhere is said where it matters', async () => {
  const plan = { ...PLAN, explorations: [{ name: 'A', scenario: 'one', comeBack: false }, { name: 'B', scenario: 'one', start: [{ do: 'answer', call: 'load' }] }] };
  const words = inWords(await judge(null, (d) => d, { plan }), PLAN.calls);
  assert.match(words, /was not tried in: A\./); assert.match(words, /\| A \|.*\| going to another tab and back \|/); assert.match(words, /\| B \|.*\| nothing \|/);
  // Help is there in one moment of the state and was left out; a second later it is gone
  const p = page('dead end'); let late = false; const dress = (c) => (c.states.list[0] !== 'list.failed' ? c : late ? { ...c, key: `${c.key} late` } : { ...c, time: true, controls: [{ key: 'button:Help', role: 'button' }] });
  const r = await explore({ open: async () => { late = false; return dress(await p.open()); }, step: async (x) => { if (x.do === 'time') late = true; return dress(await p.step(x)); }, scenario: 'one', options: { skip: ['button:Help'] } });
  assert.match(said(compareWithFlows(r.graph, [FLOW()]).stuck)[0], /Left out in some of its moments: "Help"$/);
});

// ---------- an address in memory ----------

await test('an address in memory changes after the #, tells of it, goes back, and never leaves the page', async () => {
  const had = globalThis.window; const win = globalThis.window = Object.assign(new EventTarget(), { setTimeout, document: {} }); const told = []; const soon = () => new Promise((done) => setTimeout(done, 5));
  for (const type of ['popstate', 'hashchange', 'flow-mock:reload']) win.addEventListener(type, () => told.push(type));
  const { location, history } = memoryWindow('https://app.example/');
  location.hash = '#/a'; assert.deepEqual(told, ['popstate']); await soon(); assert.deepEqual(told.splice(0), ['popstate', 'hashchange']); assert.equal(location.href, 'https://app.example/#/a');
  location.hash = '#/a'; location.replace('#/b'); await soon(); assert.equal(history.length, 2); assert.deepEqual(told.splice(0), ['popstate', 'hashchange']);
  history.replaceState({ idx: 0 }, ''); history.pushState({ idx: 1 }, '', '#/c'); await soon(); assert.deepEqual([location.hash, history.state.idx, told.length], ['#/c', 1, 0]);
  history.back(); await soon(); assert.deepEqual([location.hash, history.state.idx, told.splice(0).length], ['#/b', 0, 2]); history.go(-9); await soon(); assert.equal(location.hash, '#/b');
  history.pushState(null, '', '#/d'); history.forward(); await soon(); assert.equal(location.hash, '#/d');
  for (const leave of [() => location.assign('https://else.example/'), () => { location.href = '/other'; }, () => { location.search = '?x'; }]) assert.throws(leave, /the app left for/);
  location.reload(); assert.deepEqual(told.splice(0), ['flow-mock:reload']); history.go(0); await soon(); assert.deepEqual(told.splice(0), ['flow-mock:reload']);
  // the browser's own address changed past this one; an event of ours is not that
  const hears = {}; const add = win.addEventListener; win.addEventListener = (type, fn) => { hears[type] = fn; }; memoryWindow('https://app.example/'); win.addEventListener = add;
  assert.throws(() => hears.hashchange({ isTrusted: true }), /the browser's own address/); hears.hashchange({ isTrusted: false });
  // set as a whole, and followed from a plain link
  const held = memoryWindow('https://app.example/#/a'); held.location = '#/b'; assert.equal(held.location.hash, '#/b'); assert.throws(() => { held.location = '/checkout'; }, /the app left for/); assert.equal(held.location.hash, '#/b');
  let heard; win.addEventListener('hashchange', (e) => { heard = [e.oldURL, e.newURL]; }, { once: true }); await soon(); assert.deepEqual(heard, ['https://app.example/#/a', 'https://app.example/#/b']);
  const link = (target, keys) => { win.closest = (q) => (q === 'a[href^="#"]' ? { target, getAttribute: () => '#/c' } : null); const e = Object.assign(new Event('click', { cancelable: true }), { button: 0, ...keys }); if (keys?.handled) e.preventDefault(); win.dispatchEvent(e); return e.defaultPrevented; };
  link('', { handled: true }); assert.notEqual(location.hash, '#/c');
  assert.equal(link('', { metaKey: true }), false); assert.equal(link('_blank'), false); assert.notEqual(location.hash, '#/c'); assert.equal(link(''), true); assert.equal(location.hash, '#/c'); await soon();
  if (had === undefined) delete globalThis.window; else globalThis.window = had;
});

// ---------- licences ----------

await test('every bundled package brings its licence, and one without stops the build', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'notices-'))); const put = (f, text) => { const to = path.join(root, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); return to; };
  put('LICENSE', 'The app, MIT'); const a = put('node_modules/@x/a/dist/i.js', ''); put('node_modules/@x/a/package.json', '{"name":"@x/a","version":"1.0.0","license":"MIT"}'); put('node_modules/@x/a/LICENSE.md', 'Copyright A');
  const b = put('node_modules/b/i.js', ''); put('node_modules/b/package.json', '{"name":"b","version":"2.0.0","license":"ISC"}');
  assert.equal(packageOf(`${a}?v=1`), path.join(root, 'node_modules/@x/a')); assert.equal(packageOf(path.join(root, 'src/i.js')), null);
  assert.equal(noticeOf(path.join(root, 'node_modules/@x/a')).text, 'Copyright A');
  const run = (modules, opts = {}, more = {}) => { const bundle = { 'app.js': { type: 'chunk', fileName: 'app.js', code: 'x pic.svg', modules: Object.fromEntries(modules.map((m) => [m, { renderedLength: 1 }])) }, 'assets/pic.svg': { type: 'asset', fileName: 'assets/pic.svg', source: '' }, 'assets/f.woff2': { type: 'asset', fileName: 'assets/f.woff2', source: '' }, ...more }; let out; notices({ root, app: 'App', ...opts }).generateBundle.handler.call({ getModuleIds: () => modules, info() {}, emitFile: (f) => { out = f.source; } }, {}, bundle); return { out, left: Object.keys(bundle) }; };
  const { out, left } = run([a]); assert.match(out, /The app, MIT[\s\S]*@x\/a 1\.0\.0 \(MIT\)[\s\S]*Copyright A/); assert.deepEqual(left, ['app.js', 'assets/pic.svg']); // the font nobody uses is gone
  assert.throws(() => run([a, '\0oxc/helper.js']), /oxc\/helper\.js was put in by a tool/); assert.throws(() => run([a, b]), /b 2\.0\.0 \(ISC, no author\) brings no text/); assert.match(run([a, b], { texts: { b: 'Copyright B' } }).out, /Copyright B/);
  const sheet = put('src/app.css', '@import "b/theme.css";\n@import "./own.css";\n@import url("x.css");'); assert.throws(() => run([a, sheet]), /b 2\.0\.0 .* brings no text/);
  const css = { 'a.css': { type: 'asset', fileName: 'a.css', source: 'url(f.woff2) app.js' } }; css['b.css'] = { type: 'asset', fileName: 'b.css', source: 'a.css' }; css['a.css'].source += ' b.css';
  assert.throws(() => run([a], {}, css), /the font f\.woff2 has no licence text/); assert.match(run([a], { files: { f: 'OFL' } }, css).out, /OFL/);
});

console.log(failures ? `\n${failures} mock test(s) failed` : '\nall mock tests passed');
process.exitCode = failures ? 1 : 0;
