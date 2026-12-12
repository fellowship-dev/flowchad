// mock_test.mjs — flow-mock without a browser: the server boundary, and the
// search and its verdicts on a small made-up page, with a fault planted for each.
// Node built-ins only: node tests/mock_test.mjs
import assert from 'node:assert/strict';
import { BoundaryError, edit, stubRoute, stubServerFunctions } from '../.flowchad/skills/flow-mock/scripts/boundary.mjs';
import { checkMerges, closedLoops, compareWithFlows, deadEnds, difference, explore, lostPresses, nextSteps, plainest, sayPath, silentFailures } from '../.flowchad/skills/flow-mock/scripts/graph.mjs';
import { parseFlowFile } from '../.flowchad/skills/flow-walk/scripts/flowfile.mjs';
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
await test('a press that was lost, once for each control and state', async () => {
  const p = page(); const step = async (x) => ({ ...(await p.step(x)), lost: x.control === 'button:Try again' ? 'Try again' : null });
  const [found, ...others] = lostPresses((await explore({ ...p, step, scenario: 'one' })).graph);
  assert.equal(others.length, 0); assert.deepEqual([found.control, found.state, found.steps.length], ['Try again', 'list.failed', 2]);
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
  assert.deepEqual(nextSteps(c, { fills, skip: ['button:'] }).map((s) => s.control || s.name || s.do), ['answer', 'fail', 'time', 'button:Save', 'a name', 'escape', 'outside']);
  assert.deepEqual(nextSteps({ ...c, on: false }), []);
});
await test('the page gets every state, its plainest path, and what is wrong with it', async () => {
  const r = await look('dead end'); const paths = Object.fromEntries([...plainest(r.graph)].map(([id, n]) => [id, { scenario: n.scenario, steps: n.steps }]));
  const d = pageData([FLOW()], { title: 'T', calls: {} }, { paths, findings: r.stuck });
  const by = Object.fromEntries(d.groups[0].states.map((s) => [s.id, s]));
  assert.deepEqual(by['list.shown'].path.steps, [{ do: 'answer', call: 'load' }]); assert.equal(by['list.retrying'].path, null);
  assert.equal(by['list.failed'].problems.length, 1); assert.ok(by['list.loading'].rest); assert.equal(by['list.shown'].name, 'Shown');
});

console.log(failures ? `\n${failures} mock test(s) failed` : '\nall mock tests passed');
process.exitCode = failures ? 1 : 0;
