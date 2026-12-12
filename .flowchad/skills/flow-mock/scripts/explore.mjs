#!/usr/bin/env node
// explore.mjs — work a mockup in a real browser until nothing new turns up, and
// hold what was found against its flow files.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node explore.mjs --page <built folder>
//       --plan <plan.mjs> --flows <folder> --out <folder> [--workers 4] [--minutes 30]
//
// The plan (references/plan.md) names the starting points, the texts to type and
// what is left out. Writes report.json and report.md. Exit: 0 the drawing and
// the page agree, 1 they do not or the check could not finish a step, 2 bad input.
// What is wrong with the app itself, such as a failure nobody is told about, is
// reported and does not change the exit code.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { readFlowFiles, scoreFlows } from '../../flow-walk/scripts/flowfile.mjs';
import { checkMerges, closedLoops, compareWithFlows, deadEnds, explore, lostPresses, placed, plainest, sayPath, silentFailures } from './graph.mjs';

export class CheckError extends Error {}

// Real mouse and keyboard; only the server and the clock are worked from inside.
async function act(page, step) {
  const control = async (key) => {
    const el = (await page.evaluateHandle((k) => globalThis.flowMock.control(k), key)).asElement();
    if (!el) throw new CheckError(`"${key}" is not there to use`);
    return el;
  };
  if (['answer', 'fail', 'time'].includes(step.do)) await page.evaluate((s) => globalThis.flowMock.perform(s), step);
  else if (step.do === 'click') { await (await control(step.control)).click({ timeout: 3000 }); await page.mouse.move(0, 0); }
  else if (step.do === 'fill') for (const [key, text] of Object.entries(step.values)) await (await control(key)).fill(text, { timeout: 3000 });
  else if (step.do === 'escape') await page.keyboard.press('Escape');
  else if (step.do === 'outside') await page.mouse.click(3, 3);
  else throw new CheckError(`unknown step "${step.do}"`);
}

const LIFE = 120_000; // a page open for longer would ask the server again by itself

// The page as the search wants it: open one, take a step, or do both from afresh.
export function driver(pages, url) {
  let opened = 0; const restless = [];
  const look = async (page, why) => {
    const { calm, key, ...config } = await page.evaluate(async () => { const calm = await globalThis.flowMock.settled(); return { calm, ...globalThis.flowMock.configuration() }; });
    if (!calm) restless.push(why);
    if (page.broken.length) return { kind: 'script error', error: page.broken[0] };
    if (config.loud.length) return { kind: 'gap in the mockup', error: config.loud[0] };
    return { ...config, key: createHash('sha1').update(key).digest('hex') };
  };
  const safe = async (fn) => { try { return await fn(); } catch (e) { return { kind: e instanceof CheckError ? 'lost its way' : 'cannot be done', error: e.message.split('\n')[0] }; } };
  const open = (scenario, w = 0) => safe(async () => {
    const page = pages[w]; page.broken.length = 0; page.born = Date.now();
    await page.goto(`${url}?${encodeURIComponent(JSON.stringify({ scenario, still: true, n: ++opened }))}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => globalThis.flowMock?.ready, null, { timeout: 15000, polling: 20 });
    return look(page, scenario);
  });
  const step = (s, w = 0) => safe(async () => { await act(pages[w], s); return look(pages[w], s); });
  const visit = async (scenario, steps, w = 0, expected = null) => {
    let config = await open(scenario, w);
    for (const [i, s] of steps.entries()) {
      if (config.error) return config;
      if (i === steps.length - 1 && expected !== null && config.key !== expected) return { kind: 'not the same twice', error: 'the same steps led to another configuration' };
      config = await step(s, w);
    }
    return config;
  };
  return { open, step, visit, restless, opened: () => opened, old: (w) => Date.now() - pages[w].born > LIFE };
}

export async function check({ pages, url, plan, flows, minutes = 30, sample = 60, log = () => {} }) {
  const began = Date.now(); const until = began + minutes * 60_000;
  const { open, step, visit, restless, opened, old } = driver(pages, url); const workers = pages.length;
  let graph; const runs = [];
  for (const x of plan.explorations) {
    const r = await explore({ open, step, old, scenario: x.scenario, start: x.start, options: { fills: x.fills || plan.fills, skip: x.skip }, workers, until, graph, log });
    graph = r.graph; runs.push({ name: x.name, scenario: x.scenario, whatIf: !!x.whatIf, skip: x.skip || [], configurations: r.configurations, tried: r.tried, repeated: r.repeated, exhausted: r.exhausted, cut: r.cut });
  }
  const whatIf = new Set(plan.explorations.filter((x) => x.whatIf).map((x) => x.scenario));
  const merges = await checkMerges({ graph, visit, sample, workers, until: until + 5 * 60_000 });
  const compared = compareWithFlows(graph, flows);
  const paths = plainest(graph, (n) => !whatIf.has(n.scenario));
  // The way to each state and fault was put together from many walks: walk it once more.
  const lost = []; let confirmed = 0;
  const confirm = async (nodes) => {
    const all = [...new Set(nodes)]; let next = 0;
    await Promise.all(pages.map(async (_, w) => { while (next < all.length) { const n = all[next++]; const c = await visit(n.scenario, n.steps, w); if (c.key === n.key) confirmed++; else lost.push({ kind: 'not the same twice', text: c.error || 'the whole way on a fresh page led elsewhere', scenario: n.scenario, steps: n.steps }); } }));
  };
  const at = (node) => ({ scenario: node.scenario, steps: node.steps, states: Object.values(node.config.states).flat() });
  const silent = new Map();
  const silences = silentFailures(graph); const ends = deadEnds(graph).slice(0, 10); const loops = closedLoops(graph); const presses = lostPresses(graph);
  for (const s of silences) {
    const k = at(s.node).states.join();
    const here = { call: s.call, looks: s.looks, state: s.state, node: s.node, ...at(s.node) };
    const old = silent.get(`${s.call} ${s.state}`) || { ...here, where: new Set() };
    if (s.node.steps.length < old.steps.length) Object.assign(old, here);
    old.where.add(k); silent.set(`${s.call} ${s.state}`, old);
  }
  await confirm([...paths.values(), ...ends, ...loops.map((g) => g[0]), ...[...silent.values()].map((s) => s.node)]);
  return {
    page: plan.title, minutes: Math.round((Date.now() - began) / 6000) / 10, opened: opened(), runs, bounds: plan.bounds,
    exhausted: runs.every((r) => r.exhausted), configurations: graph.nodes.size, steps: graph.edges.size,
    states: { drawn: compared.drawn, reached: compared.reached.size }, confirmed, arrows: compared.arrows, merges,
    disagreements: compared.disagreements,
    troubles: [...lost, ...placed(graph), ...restless.slice(0, 5).map((s) => ({ kind: 'never came to rest', text: `the page kept changing after ${JSON.stringify(s)}` }))],
    findings: [
      ...[...silent.values()].map(({ where, node, ...s }) => ({ kind: 'silent failure', text: `"${plan.calls?.[s.call] || s.call}" fails and no word on the page says so${s.state ? ` (${s.state})` : ', while something else is still going on'}; it looks ${s.looks}`, times: where.size, ...s })),
      ...presses.map(({ node, control, ...p }) => ({ kind: 'lost press', text: `"${control}" moves away under the press in ${p.state}, so the press does nothing and it takes another`, ...p })),
      ...ends.map((n) => ({ kind: 'dead end', text: 'nothing that can be done changes anything', ...at(n) })),
      ...loops.map((g) => ({ kind: 'closed loop', text: `${g.length} configurations lead only to each other`, ...at(g[0]) })),
      ...compared.stuck,
    ],
    paths: Object.fromEntries([...paths].map(([id, n]) => [id, { scenario: n.scenario, steps: n.steps, whatIf: whatIf.has(n.scenario) }])),
  };
}

export const agrees = (r) => !r.disagreements.length && !r.troubles.length && !r.merges.differ.length;

export function inWords(r, calls) {
  const out = [`# ${r.page}: what the check found`, ''];
  const path = (x) => (x.steps ? `  Path (${x.scenario}): ${sayPath(x.steps, calls)}` : null);
  const list = (title, items, none) => { out.push(`## ${title}`, ''); if (!items.length) out.push(none, ''); for (const x of items) out.push(`- **${x.kind}**: ${x.text}${x.times > 1 ? ` (${x.times} kinds of moment)` : ''}`, ...[path(x), x.pictures && `  Pictures: ${x.pictures.join(', ')}`].filter(Boolean)); if (items.length) out.push(''); };
  out.push(`${r.states.reached} of ${r.states.drawn} drawn states reached, ${r.arrows.taken} of ${r.arrows.drawn} drawn arrows taken.`,
    `${r.configurations} configurations and ${r.steps} steps from them, each new step tried once and walked again on the way to others (${r.runs.reduce((n, x) => n + x.repeated, 0)} times in all). ${r.opened} fresh pages, ${r.minutes} minutes. ${r.confirmed} ways, to every state and fault below, were walked once more from the start.`, '');
  out.push(r.exhausted ? 'The search was exhausted: nothing new was left to try, within these bounds.' : 'The search was NOT exhausted: there was more to try when it was stopped.', '');
  for (const b of r.bounds) out.push(`- ${b}`);
  out.push('', '| Started from | Configurations | Steps tried | Exhausted |', '| --- | --- | --- | --- |', ...r.runs.map((x) => `| ${x.name} | ${x.configurations} | ${x.tried} | ${x.exhausted ? 'yes' : `no: ${x.cut}`} |`), '');
  out.push(`Sampled ${r.merges.sampled} of ${r.merges.ways} other ways to a configuration already seen, ${r.merges.tried} steps: ${r.merges.differ.length ? `${r.merges.differ.length} behaved differently` : 'all behaved the same'}.`, '');
  list('Where the drawing and the page disagree', r.disagreements, 'Nowhere.');
  list('What the check could not do', [...r.troubles, ...r.merges.differ], 'Nothing.');
  list('What is wrong with the page', r.findings, 'Nothing found.');
  return out.join('\n');
}

async function main(argv) {
  const given = (name, or) => { const i = argv.indexOf(`--${name}`); if (i >= 0 && argv[i + 1] === undefined) throw new CheckError(`--${name} needs a value`); return i < 0 ? or : argv[i + 1]; };
  const [dir, planFile, flowDir, out] = ['page', 'plan', 'flows', 'out'].map((n) => given(n));
  if (!dir || !planFile || !flowDir || !out) throw new CheckError('usage: explore.mjs --page <folder> --plan <plan.mjs> --flows <folder> --out <folder> [--workers 4] [--minutes 30]');
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  const flows = readFlowFiles([flowDir]);
  const wrong = scoreFlows(flows).flatMap((f) => f.problems.map((p) => `${f.id}: ${p.text}`));
  if (wrong.length) throw new CheckError(`the flow files disagree with themselves:\n  ${wrong.join('\n  ')}`);
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch();
  const pages = await Promise.all(Array.from({ length: Number(given('workers', 4)) }, async () => {
    const page = await (await browser.newContext({ viewport: plan.viewport || { width: 1200, height: 900 }, reducedMotion: 'reduce' })).newPage();
    page.broken = []; page.on('pageerror', (e) => page.broken.push(e.message.split('\n')[0]));
    return page;
  }));
  const r = await check({ pages, url: pathToFileURL(path.resolve(dir, 'app.html')).href, plan, flows, minutes: Number(given('minutes', 30)), log: (t) => process.stdout.write(`${t}\n`) });
  fs.mkdirSync(out, { recursive: true });
  // each fault in two pictures: before the step that shows it, and after
  const eye = driver(pages.slice(0, 1), pathToFileURL(path.resolve(dir, 'app.html')).href);
  for (const [i, f] of r.findings.entries()) {
    if (!f.steps?.length) continue;
    f.pictures = [`finding-${i + 1}-before.png`, `finding-${i + 1}-after.png`];
    await eye.visit(f.scenario, f.steps.slice(0, -1)); await pages[0].screenshot({ path: path.join(out, f.pictures[0]) });
    await eye.step(f.steps.at(-1)); await pages[0].screenshot({ path: path.join(out, f.pictures[1]) });
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'report.json'), `${JSON.stringify(r, null, 1)}\n`);
  const words = inWords(r, plan.calls);
  fs.writeFileSync(path.join(out, 'report.md'), `${words}\n`);
  process.stdout.write(`\n${words}\n`);
  if (!agrees(r)) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`explore: ${e instanceof CheckError ? e.message : e.stack}\n`); process.exitCode = 2; });
}
