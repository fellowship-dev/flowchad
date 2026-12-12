#!/usr/bin/env node
// explore.mjs — work a mockup in a real browser until nothing new turns up, and
// hold what was found against its flow files.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node explore.mjs --page <built folder>
//       --plan <plan.mjs> --flows <folder> --out <folder> [--workers 8] [--minutes 30]
//
// The plan (references/setup.md) names the starting points, the texts to type and
// what is left out. Writes report.json and report.md. Exit: 0 the drawing and
// the page agree and everything was tried, 1 they do not or it was not, 2 bad input.
// What is wrong with the app itself, such as a failure nobody is told about, is
// reported and does not change the exit code.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { readFlowFiles, scoreFlows } from '../../flow-walk/scripts/flowfile.mjs';
import { checkMerges, closedLoops, compareWithFlows, deadEnds, explore, lostPresses, onlyReturn, placed, plainest, sayPath, sayStep, silentFailures } from './graph.mjs';

export class CheckError extends Error {}

// Real mouse and keyboard; only the server and the clock are worked from inside.
// Says whether the page came to rest on the way.
async function act(page, step) {
  let calm = true;
  const control = async (key) => {
    const el = (await page.evaluateHandle((k) => globalThis.flowMock.control(k), key)).asElement();
    if (!el) throw new CheckError(`"${key}" is not there to use`);
    return el;
  };
  if (['answer', 'fail', 'time', 'return'].includes(step.do)) await page.evaluate((s) => globalThis.flowMock.perform(s), step);
  else if (step.do === 'click') {
    const el = await control(step.control); await el.scrollIntoViewIfNeeded({ timeout: 3000 }); const b = await el.boundingBox();
    await el.click({ timeout: 3000 });
    // What opened may lie under the mouse. A hand moves over it on its way out; a
    // mouse that jumps away may have been over it or not, as luck has it.
    const rest = async () => { if (await page.evaluate(() => globalThis.flowMock?.settled()).catch(() => null) === false) calm = false; };
    await rest(); if (b) { await page.mouse.move(b.x + b.width / 2 + 2, b.y + b.height / 2 + 1); await rest(); } await page.mouse.move(0, 0);
  }
  else if (step.do === 'fill') for (const [key, text] of Object.entries(step.values)) await (await control(key)).fill(text, { timeout: 3000 });
  else if (step.do === 'escape') await page.keyboard.press('Escape');
  else if (step.do === 'outside') await page.mouse.click(3, 3);
  else throw new CheckError(`unknown step "${step.do}"`);
  return calm;
}

// A page open for longer, by a real clock or by its own, might ask the server again
// by itself: what was true of a moment when the page was young may not be any more.
const LIFE = 120_000; const AGE = 200_000;

// The page as the search wants it: open one, take a step, or do both from afresh.
export function driver(pages, url) {
  let opened = 0; const restless = [];
  const look = async (page, why, before = true) => {
    const { calm, key, aged, ...config } = await page.evaluate(async () => { const calm = await globalThis.flowMock.settled(); return { calm, ...globalThis.flowMock.configuration() }; });
    page.aged = aged; if (!calm || !before) restless.push(why);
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
  const step = (s, w = 0) => safe(async () => { const calm = await act(pages[w], s); return look(pages[w], s, calm); });
  const visit = async (scenario, steps, w = 0, expected = null) => {
    let config = await open(scenario, w);
    for (const [i, s] of steps.entries()) {
      if (config.error) return config;
      if (i === steps.length - 1 && expected !== null && config.key !== expected) return { kind: 'not the same twice', error: 'the same steps led to another configuration' };
      config = await step(s, w);
    }
    return config;
  };
  return { open, step, visit, restless, opened: () => opened, old: (w) => Date.now() - pages[w].born > LIFE || pages[w].aged > AGE };
}

// What every check leaves out, whatever the app: it comes with how the steps are done.
const bounds = (plan, { loose, untried }) => [
  ...plan.bounds,
  'After a press the mouse goes a little way over whatever opened, and then to the top left corner, or stays near it after a click outside. What an app shows for a mouse there would be seen, and what the page does while the mouse stays where it pressed was not looked at.',
  ...(plan.explorations.some((x) => x.comeBack === false) ? [`Going to another tab and coming back was not tried in: ${plan.explorations.filter((x) => x.comeBack === false).map((x) => x.name).join('; ')}.`] : []),
  ...(plan.explorations.every((x) => x.comeBack === false) ? [] : ['Going to another tab and back: the page is told that it was hidden and is shown again, at once. The field being typed in is not told that it lost the keyboard, so what an app does then was not seen.']),
  `A cause on an arrow is held to its own step when it is the name of a control, Escape, outside or back from another tab, and once in that state is enough: two controls of one name count as one. ${loose.length ? `These are words for people, and only the arrow itself was checked: ${loose.map((x) => `"${x}"`).join(', ')}.` : 'Every cause drawn is one of these.'}`,
  ...(untried.length ? [`Drawn, and left out of the search, so not checked: ${untried.join('; ')}.`] : []),
  'When two requests of the same name wait, the first is answered first, with the data as it is at that moment. Answers out of order, or with older data, were not tried.',
];

// A list that is cut says how long it was.
const atMost = (list, most, kind) => (list.length <= most ? list : [...list.slice(0, most), { kind, text: `and ${list.length - most} more of these, ${list.length} in all` }]);

export async function check({ pages, url, drive = driver(pages, url), workers = pages.length, plan, flows, minutes = 30, sample = 60, log = () => {} }) {
  const began = Date.now(); const until = began + minutes * 60_000;
  const { open, step, visit, restless, opened, old } = drive;
  let graph; const runs = [];
  for (const x of plan.explorations) {
    const r = await explore({ open, step, old, scenario: x.scenario, start: x.start, options: { fills: x.fills || plan.fills, skip: x.skip, comeBack: x.comeBack }, workers, until, graph, log });
    graph = r.graph; runs.push({ name: x.name, scenario: x.scenario, whatIf: !!x.whatIf, skip: x.skip || [], comeBack: x.comeBack !== false, configurations: r.configurations, tried: r.tried, repeated: r.repeated, exhausted: r.exhausted, cut: r.cut });
  }
  const whatIf = new Set(plan.explorations.filter((x) => x.whatIf).map((x) => x.scenario));
  const merges = await checkMerges({ graph, visit, sample, workers, until: until + 5 * 60_000 });
  const compared = compareWithFlows(graph, flows);
  const paths = plainest(graph, (n) => !whatIf.has(n.scenario));
  const at = (node) => ({ scenario: node.scenario, steps: node.steps, key: node.key, states: Object.values(node.config.states).flat() });
  const ends = deadEnds(graph).map((n) => ({ kind: 'dead end', text: `nothing that can be done on the page changes anything${onlyReturn(graph, n) ? ', only going to another tab and back does' : ''}`, ...at(n) }));
  const loops = closedLoops(graph).map((g) => ({ kind: 'closed loop', text: `${g.length} configurations lead only to each other`, ...at(g[0]) }));
  const named = (list) => list.map((w) => `"${w.control}"`).join(' and ');
  const presses = lostPresses(graph).map(({ state, ways }) => ({ kind: 'lost press', text: `${named(ways)} ${ways.length > 1 ? 'move' : 'moves'} away under the press in ${state}, so the press does nothing and it takes another`, state, controls: ways.map((w) => w.control), ways, ...ways[0] }));
  const findings = [...silent(silentFailures(graph), plan.calls, at), ...presses, ...atMost(ends, 10, 'dead end'), ...loops, ...compared.stuck];
  // The way to each state and fault was put together from many walks: walk it once more.
  const lost = []; let confirmed = 0;
  const ways = new Map([...[...paths.values()].map(at), ...findings.flatMap((f) => f.ways || [f])].filter((w) => w.steps).map((w) => [JSON.stringify([w.scenario, w.steps]), w]));
  const all = [...ways.values()]; let next = 0;
  await Promise.all(Array.from({ length: workers }, async (_, w) => {
    while (next < all.length) {
      const n = all[next++]; const c = await visit(n.scenario, n.steps, w);
      if (c.key === n.key && (!n.control || c.lost === n.control)) confirmed++;
      else lost.push({ kind: 'not the same twice', text: c.error || (c.key === n.key ? `the press on "${n.control}" was not lost this time` : 'the whole way on a fresh page led elsewhere'), scenario: n.scenario, steps: n.steps });
    }
  }));
  return {
    page: plan.title, minutes: Math.round((Date.now() - began) / 6000) / 10, opened: opened(), runs, bounds: bounds(plan, compared),
    exhausted: runs.every((r) => r.exhausted), configurations: graph.nodes.size, steps: graph.edges.size,
    states: { drawn: compared.drawn, reached: compared.reached.size }, confirmed, ways: all.length, arrows: compared.arrows, merges,
    disagreements: compared.disagreements,
    troubles: [...lost, ...placed(graph), ...atMost(restless.map((s) => ({ kind: 'never came to rest', text: `the page kept changing after ${JSON.stringify(s)}` })), 5, 'never came to rest')],
    findings: findings.map(({ ways: _, key, ...f }) => f),
    paths: Object.fromEntries([...paths].map(([id, n]) => [id, { scenario: n.scenario, steps: n.steps, whatIf: whatIf.has(n.scenario) }])),
  };
}

// Failures nobody is told about, one for each call and place. The same failure seen
// a moment earlier, while another answer is still on its way, is the same fault.
function silent(found, calls, at) {
  const by = new Map();
  for (const s of found) {
    const k = `${s.call} ${s.state}`; const here = { call: s.call, looks: s.looks, state: s.state, ...at(s.node) };
    const old = by.get(k) || { ...here, where: new Set() };
    if (here.steps.length < old.steps.length) Object.assign(old, here);
    old.where.add(here.states.join()); by.set(k, old);
  }
  const all = [...by.values()]; const early = new Set();
  for (const s of all.filter((x) => !x.state)) {
    const same = all.filter((x) => x.call === s.call && x.state); if (!same.length) continue;
    const begins = (x) => s.steps.every((step, i) => JSON.stringify(step) === JSON.stringify(x.steps[i]));
    (same.find(begins) || same[0]).before = true; early.add(s);
  }
  return all.filter((s) => !early.has(s)).map(({ where, before, ...s }) => ({ kind: 'silent failure', text: `"${calls?.[s.call] || s.call}" fails and no word on the page says so${s.state ? ` (${s.state})` : ', while something else is still going on'}; it looks ${s.looks}${before ? '. The same holds a moment before, while another answer is still on its way' : ''}`, times: where.size, ...s }));
}

// Only a search that was finished can agree: what was not looked at is not fine.
export const finished = (r) => r.exhausted && r.merges.sampled === r.merges.picked;
export const agrees = (r) => finished(r) && !r.disagreements.length && !r.troubles.length && !r.merges.differ.length;

const leftOut = ({ skip, comeBack }) => [...skip.map((c) => (c.endsWith(':') ? `a ${c.slice(0, -1)} with no name` : sayStep({ do: 'click', control: c }).slice('click '.length))), ...(comeBack ? [] : ['going to another tab and back'])].join(', ') || 'nothing';

export function inWords(r, calls) {
  const out = [`# ${r.page}: what the check found`, ''];
  const path = (x) => (x.steps ? `  Path (${x.scenario}): ${sayPath(x.steps, calls)}` : null);
  const list = (title, items, none) => { out.push(`## ${title}`, ''); if (!items.length) out.push(none, ''); for (const x of items) out.push(`- **${x.kind}**: ${x.text}${x.times > 1 ? ` (${x.times} kinds of moment)` : ''}`, ...[path(x), x.pictures && `  Pictures: ${x.pictures.join(', ')}`].filter(Boolean)); if (items.length) out.push(''); };
  if (!finished(r)) out.push(`**NOT FINISHED: this proves nothing.** ${[...r.runs.filter((x) => !x.exhausted).map((x) => `"${x.name}" stopped: ${x.cut}`), ...(r.merges.sampled < r.merges.picked ? [`only ${r.merges.sampled} of ${r.merges.picked} samples were finished`] : [])].join('; ')}. What follows is what was found until then.`, '');
  const none = (text) => (finished(r) ? text : 'Nothing so far, and the search did not finish.');
  out.push(`${r.states.reached} of ${r.states.drawn} drawn states reached, ${r.arrows.taken} of ${r.arrows.drawn} drawn arrows taken.`,
    `${r.configurations} configurations and ${r.steps} steps from them, each new step tried once and walked again on the way to others (${r.runs.reduce((n, x) => n + x.repeated, 0)} times in all). ${r.opened} fresh pages, ${r.minutes} minutes. ${r.confirmed} of ${r.ways} ways, to every state and fault below, were walked once more from the start and led there again.`, '');
  out.push(r.exhausted ? 'The search was exhausted: nothing new was left to try, within these bounds.' : 'The search was NOT exhausted: there was more to try when it was stopped.', '');
  for (const b of r.bounds) out.push(`- ${b}`);
  out.push('', '| Started from | Configurations | Steps tried | Left out | Exhausted |', '| --- | --- | --- | --- | --- |', ...r.runs.map((x) => `| ${x.name} | ${x.configurations} | ${x.tried} | ${leftOut(x)} | ${x.exhausted ? 'yes' : `no: ${x.cut}`} |`), '');
  out.push(`Sampled ${r.merges.sampled} of ${r.merges.ways} other ways to a configuration already seen${r.merges.sampled < r.merges.picked ? `, ${r.merges.picked} were meant to be` : ''}, ${r.merges.tried} steps: ${r.merges.differ.length ? `${r.merges.differ.length} behaved differently` : 'all behaved the same'}.`, '');
  list('Where the drawing and the page disagree', r.disagreements, none('Nowhere.'));
  list('What the check could not do', [...r.troubles, ...r.merges.differ], none('Nothing.'));
  list('What is wrong with the page', r.findings, none('Nothing found.'));
  return out.join('\n');
}

async function main(argv) {
  const given = (name, or) => { const i = argv.indexOf(`--${name}`); if (i >= 0 && argv[i + 1] === undefined) throw new CheckError(`--${name} needs a value`); return i < 0 ? or : argv[i + 1]; };
  const [dir, planFile, flowDir, out] = ['page', 'plan', 'flows', 'out'].map((n) => given(n));
  if (!dir || !planFile || !flowDir || !out) throw new CheckError('usage: explore.mjs --page <folder> --plan <plan.mjs> --flows <folder> --out <folder> [--workers 8] [--minutes 30]');
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  const flows = readFlowFiles([flowDir]);
  const wrong = scoreFlows(flows).flatMap((f) => f.problems.map((p) => `${f.id}: ${p.text}`));
  if (wrong.length) throw new CheckError(`the flow files disagree with themselves:\n  ${wrong.join('\n  ')}`);
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch();
  const pages = await Promise.all(Array.from({ length: Number(given('workers', 8)) }, async () => {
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
    const before = await eye.visit(f.scenario, f.steps.slice(0, -1)); await pages[0].screenshot({ path: path.join(out, f.pictures[0]) });
    const after = before.error ? before : await eye.step(f.steps.at(-1));
    if (after.error) r.troubles.push({ kind: 'no picture of a fault', text: after.error, scenario: f.scenario, steps: f.steps });
    await pages[0].screenshot({ path: path.join(out, f.pictures[1]) });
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
