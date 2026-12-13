#!/usr/bin/env node
// sides.mjs — two builds of one mockup, today's and a proposed one: bring both to
// every state, and say what differs. Nobody writes down what should differ; it is
// read off the two pages, in a real browser, at two sizes: their words, controls and
// pictures, and what a press on a button comes to when a field has the keyboard.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node sides.mjs --before <built folder> --after <built folder>
//       --plan <plan.mjs> --flows <folder> --report <report.json> --out <folder> [--workers 6]
//
// The report is explore.mjs's, or any file with its `paths`. Writes sides.json, for
// page.mjs, and before/ and after/, two sides that flow-diff can read. Exit: 0 both
// were looked at in every state, 1 one could not be brought to a state, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { readFlowFiles } from '../../flow-walk/scripts/flowfile.mjs';
import { comparePictures, readPng } from '../../flow-diff/scripts/compare.mjs';
import { buildId, pageData } from './page.mjs';
import { SIZES } from './photograph.mjs';

const quoted = (list) => { const cut = list.slice(0, 3).map((t) => `“${t.length > 60 ? `${t.slice(0, 60).replace(/\W+\w*$/, '')}…` : t}”`); if (list.length > 3) cut.push(`${list.length - 3} more`); return cut.length < 2 ? cut.join('') : `${cut.slice(0, -1).join(', ')} and ${cut.at(-1)}`; };
const without = (a, b) => a.filter((x) => !b.includes(x));
const sentence = (text) => text[0].toUpperCase() + text.slice(1);

// One state at one size: what is not the same, each in words. A look is
// { reached, why, screen, texts, controls, presses }; `share` is how much of the two
// pictures differs, null when they have no common size. What presses come to
// ('lost', 'nothing', or the states they lead to) is for pressesIn to say.
export function unlike(a, b, share) {
  const out = []; const [more, less] = [without(b.texts, a.texts), without(a.texts, b.texts)];
  if (more.length) out.push(`only the proposal shows ${quoted(more)}`);
  if (less.length) out.push(`only today’s page shows ${quoted(less)}`);
  if (out.length) return out;
  if (JSON.stringify(a.controls) !== JSON.stringify(b.controls)) return ['the same words, but not the same things to press'];
  if (a.screen !== b.screen) return ['the same words, in another order or role'];
  if (share === null) return ['the same words, in a picture of another size'];
  return share ? [`the same words, drawn differently: ${share < 0.0005 ? 'under 0.1' : (share * 100).toFixed(1)}% of the picture`] : [];
}

// What a press comes to where the two differ. It is tried with a finger on the phone and
// with a mouse on the desktop: a finger's press and click come at once, a mouse's do not,
// so what one loses the other may not. Said of both only when found with both.
const WITH = { phone: 'a finger', desktop: 'a mouse' };
const kind = (to) => (to === 'lost' || to === 'nothing' ? to : 'works');
const COMES = { lost: 'the first press is lost', nothing: 'it does nothing', works: 'it works' }; const THEN = { ...COMES, lost: 'it is lost' };
export function pressesIn(looks) {
  const by = new Map(); // what differs -> button -> the sizes it was found at
  for (const [size, { before, after }] of Object.entries(looks)) for (const [name, to] of Object.entries(before.presses)) {
    const there = after.presses[name]; if (there === undefined || there === to) continue;
    const k = `${kind(to)} ${kind(there)}`; if (!by.has(k)) by.set(k, new Map()); by.get(k).set(name, [...(by.get(k).get(name) || []), size]);
  }
  const out = [];
  for (const [k, names] of by) {
    const [here, there] = k.split(' '); const what = here === there ? 'in the proposal it leads somewhere else' : `today ${COMES[here]}, in the proposal ${THEN[there]}`;
    const tried = (name) => Object.keys(looks).filter((z) => name in looks[z].before.presses && name in looks[z].after.presses);
    const always = [...names].filter(([name, on]) => on.length === tried(name).length).map(([name]) => name);
    if (always.length) out.push(`Press ${quoted(always)}: ${what}.`);
    for (const size of Object.keys(looks)) {
      const some = [...names].filter(([name, on]) => !always.includes(name) && on.includes(size)).map(([name]) => name); if (!some.length) continue;
      const not = Object.keys(looks).filter((z) => z !== size).map((z) => WITH[z] || z).join(' or ');
      out.push(always.length ? `With ${WITH[size] || size}, the same goes for ${quoted(some)}, but not with ${not}.` : `With ${WITH[size] || size}, press ${quoted(some)}: ${what}. Not so with ${not}.`);
    }
  }
  return out;
}

// A state over every size. `looks` is { size: { before, after, share } }. A state one
// side never came to is unknown: never the same, whatever the rest looks like.
export function verdictOf(looks) {
  const sizes = Object.entries(looks);
  const missing = ['before', 'after'].map((side) => sizes.find(([, l]) => !l[side].reached)?.[1][side]);
  if (missing.some(Boolean)) {
    const who = missing.every(Boolean) ? 'Neither page' : missing[0] ? 'Today’s page' : 'The proposal';
    return { verdict: 'unknown', says: `${who} could be brought to this state, so nothing is known of what differs: ${missing.find(Boolean).why}.`.replace(/^(Today’s page|The proposal) could be/, '$1 could not be') };
  }
  const found = new Map(); for (const [size, l] of sizes) for (const text of unlike(l.before, l.after, l.share)) found.set(text, [...(found.get(text) || []), size]);
  const presses = pressesIn(looks);
  if (!found.size && !presses.length) return { verdict: 'same', says: 'Nothing differs here.' };
  // what only a press shows, nobody would look for
  const still = !found.size ? ' The two look the same until then.' : '';
  return { verdict: 'differs', says: `${[...[...found].map(([text, on]) => `${sentence(text)}${on.length < sizes.length ? ` (on a ${on.join(', ')} only)` : ''}.`), ...presses].join(' ')}${still}` };
}

// ---------- in the browser ----------

// Bring one page to a state and say what is there.
async function look(page, url, { id, path: way }, size) {
  const open = async (read = true) => {
    await page.goto('about:blank'); await page.goto(`${url}?${encodeURIComponent(JSON.stringify({ scenario: way.scenario, steps: way.steps, still: true }))}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => globalThis.flowMock?.ready, null, { timeout: 20000, polling: 20 });
    await page.evaluate(() => document.fonts.ready); await page.evaluate(() => globalThis.flowMock.settled());
    return read && page.evaluate(() => ({ ...globalThis.flowMock.configuration(), trouble: globalThis.flowMock.trouble, typing: !!document.activeElement?.matches('input, textarea') }));
  };
  const c = await open(); const lit = Object.values(c.states).flat();
  const why = c.trouble || c.loud[0] || (lit.includes(id) ? null : `it is in ${lit.join(', ') || 'no state that is known'}`);
  const shot = await page.screenshot(); const presses = {};
  // Where a field has the keyboard, a press anywhere else takes it away, and an app
  // may change what is on screen before the press is over.
  // On a phone the page of two builds keeps some of the height: try it in what is left.
  if (size === 'phone') await page.setViewportSize({ ...SIZES.phone, height: 620 });
  if (!why && c.typing) for (const { key, typed } of c.controls) {
    if (typed) continue;
    // Scrolled no further than this button needs, as a person would: looking for it
    // scrolls through all of them, and a list at its very end does not move the same.
    await open(false); const b = await (await page.evaluateHandle((k) => {
      const were = [...document.querySelectorAll('*')].filter((x) => x.scrollHeight > x.clientHeight).map((x) => [x, x.scrollTop]);
      const el = globalThis.flowMock.control(k); for (const [x, top] of were) x.scrollTop = top;
      el?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); return el;
    }, key)).asElement()?.boundingBox();
    if (!b) continue;
    const at = [b.x + b.width / 2, b.y + b.height / 2]; if (size === 'phone') await page.touchscreen.tap(...at); else await page.mouse.click(...at, { delay: 50 }); await page.evaluate(() => globalThis.flowMock.settled());
    const then = await page.evaluate(() => globalThis.flowMock.configuration()); const to = Object.values(then.states).flat().join(' ');
    presses[key.slice(key.indexOf(':') + 1) || key] = then.lost !== null ? 'lost' : then.screen === c.screen && to === lit.join(' ') && then.waiting.join() === c.waiting.join() ? 'nothing' : to;
    await page.mouse.move(0, 0);
  }
  return { reached: !why, why, screen: c.screen, texts: c.texts, controls: c.controls.map((x) => x.key), presses, shot };
}

export async function lookAtBoth({ browser, before, after, states, workers = 6, out }) {
  const urls = { before, after }; for (const side of Object.keys(urls)) { fs.mkdirSync(path.join(out, side), { recursive: true }); urls[side] = pathToFileURL(path.resolve(urls[side], 'app.html')).href; }
  const looks = new Map(states.map((s) => [s.id, {}])); const jobs = Object.entries(SIZES).flatMap(([size, viewport]) => states.map((s) => ({ size, viewport, s }))); let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < jobs.length) {
      const { size, viewport, s } = jobs[next++]; const pair = {};
      for (const [side, url] of Object.entries(urls)) {
        if (!s.path) { pair[side] = { reached: false, why: 'the check never found a way to it' }; continue; }
        const page = await (await browser.newContext({ viewport, hasTouch: size === 'phone', reducedMotion: 'reduce' })).newPage();
        try { pair[side] = await look(page, url, s, size); } catch (e) { pair[side] = { reached: false, why: e.message.split('\n')[0] }; }
        await page.context().close();
        if (pair[side].shot) fs.writeFileSync(path.join(out, side, `${s.id}-${size}.png`), pair[side].shot);
      }
      // A browser may round the edge of what lies on half a pixel one way or the other: one step of 255, which nobody sees.
      const shots = [pair.before, pair.after].map((l) => l.shot); const share = shots.every(Boolean) ? (shots[0].equals(shots[1]) ? 0 : comparePictures(...shots.map((b) => readPng(b)), { slack: 1 })?.share ?? null) : null;
      for (const l of Object.values(pair)) delete l.shot;
      looks.get(s.id)[size] = { ...pair, share };
    }
  }));
  return Object.fromEntries(states.map((s) => [s.id, { ...verdictOf(looks.get(s.id)), looks: looks.get(s.id) }]));
}

async function main(argv) {
  const given = (name, or) => { const i = argv.indexOf(`--${name}`); return i < 0 ? or : argv[i + 1]; };
  const [before, after, planFile, flowDir, reportFile, out] = ['before', 'after', 'plan', 'flows', 'report', 'out'].map((n) => given(n));
  if (!before || !after || !planFile || !flowDir || !reportFile || !out) { process.stderr.write('usage: sides.mjs --before <folder> --after <folder> --plan <plan.mjs> --flows <folder> --report <report.json> --out <folder> [--workers 6]\n'); process.exitCode = 2; return; }
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  const states = pageData(readFlowFiles([flowDir]), plan, { findings: [], ...JSON.parse(fs.readFileSync(reportFile, 'utf8')) }).groups.flatMap((g) => g.states);
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch(); const found = await lookAtBoth({ browser, before, after, states, workers: Number(given('workers', 6)), out }); await browser.close();
  const builds = { before: buildId(before), after: buildId(after) };
  fs.writeFileSync(path.join(out, 'sides.json'), `${JSON.stringify({ builds, states: found }, null, 1)}\n`);
  for (const [side, name] of [['before', 'Today'], ['after', 'Proposed']]) fs.writeFileSync(path.join(out, side, 'side.json'), `${JSON.stringify({ name, states: states.map(({ id }) => ({ id, shots: Object.fromEntries(Object.keys(SIZES).map((z) => [z, `${id}-${z}.png`]).filter(([, f]) => fs.existsSync(path.join(out, side, f)))), notes: {} })) }, null, 1)}\n`);
  for (const [id, { verdict, says }] of Object.entries(found)) process.stdout.write(`${verdict.padEnd(8)} ${id}${verdict === 'same' ? '' : `: ${says}`}\n`);
  const count = (v) => Object.values(found).filter((x) => x.verdict === v).length;
  process.stdout.write(`\n${states.length} states at ${Object.keys(SIZES).length} sizes: ${count('differs')} differ, ${count('same')} are the same, ${count('unknown')} not known\n`);
  if (count('unknown')) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
