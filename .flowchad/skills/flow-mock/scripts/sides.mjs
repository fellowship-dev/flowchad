#!/usr/bin/env node
// sides.mjs — two builds of one mockup, today's and a proposed one: bring both to
// every state, and say what differs. Nobody writes down what should differ; it is
// read off the two pages, in a real browser, at two sizes: their words, controls and
// pictures from top to bottom, where the keyboard is, and what a press on a button
// comes to when a field has it on either side. What could not be looked at is said,
// and a state where that happened is never "same".
//
//   PLAYWRIGHT_DIR=<folder with playwright> node sides.mjs --before <built folder> --after <built folder>
//       --plan <plan.mjs> --flows <folder> --report <report.json> --out <folder> [--workers 6]
//
// The report is explore.mjs's, or any file with its `paths`. Writes sides.json, for
// page.mjs, and before/ and after/, two sides that flow-diff can read. Exit: 0 both
// were compared in every state, 1 in one they could not be, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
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
// { reached, why, screen, texts, controls, links, keyboard, presses, shows, gaps };
// `share` is how much of the two pictures differs, null when they have no common size,
// and `below` is whether one has to scroll to see it. What presses come to is for
// pressesIn to say.
export function unlike(a, b, share, below = false) {
  const out = []; const [more, less] = [without(b.texts, a.texts), without(a.texts, b.texts)]; const other = (key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]);
  if (more.length) out.push(`only the proposal shows ${quoted(more)}`);
  if (less.length) out.push(`only today’s page shows ${quoted(less)}`);
  if (out.length) return out;
  if (other('controls')) return ['the same words, but not the same things to press'];
  if (other('links')) return ['the same words, but a link has another address'];
  if (a.screen !== b.screen) return ['the same words, in another order or role'];
  if (other('keyboard')) { const at = (key) => (key ? `in ${quoted([nameIn(key)])}` : 'nowhere'); return [`the same words, but the keyboard is ${at(a.keyboard)} today and ${at(b.keyboard)} in the proposal`]; }
  if (share === null) return ['the same words, in a picture of another size'];
  return share ? [`the same words, drawn differently${below ? ' where one has to scroll' : ''}: ${share < 0.0005 ? 'under 0.1' : (share * 100).toFixed(1)}% of the picture`] : [];
}

// What a press comes to where the two differ. It is tried with a finger on the phone and
// with a mouse on the desktop: a finger's press and click come at once, a mouse's do not,
// so what one loses the other may not. Said of both only when found with both.
// `presses` holds, by control, one of these words or the states it leads to; `shows`
// what is there then, so that two presses into one state are still held together.
const WITH = { phone: 'a finger', desktop: 'a mouse' };
const COMES = { lost: 'the first press is lost', nothing: 'it does nothing', broken: 'it ends in a script error', stays: 'it changes something but leads to no other state', away: 'it leads to none of the states listed here', works: 'it works' }; const THEN = { ...COMES, lost: 'it is lost' };
const kind = (to) => (to in COMES ? to : 'works');
const nameIn = (key) => key.slice(key.indexOf(':') + 1) || key;
export function pressesIn(looks) {
  const by = new Map(); // what differs -> control -> the sizes it was found at
  const all = new Set(Object.values(looks).flatMap((l) => [l.before, l.after].flatMap((x) => Object.keys(x.presses))));
  // two controls of one name are told apart by what they are
  const called = (key) => { const name = nameIn(key); return [...all].some((k) => k !== key && nameIn(k) === name) ? `${name} (${key.slice(0, key.indexOf(':'))})` : name; };
  for (const [size, { before, after }] of Object.entries(looks)) for (const [key, to] of Object.entries(before.presses)) {
    const there = after.presses[key]; if (there === undefined) continue;
    const [k, l] = [kind(to), kind(there)];
    const what = k !== l ? `today ${COMES[k]}, in the proposal ${THEN[l]}` : to !== there ? 'in the proposal it leads somewhere else'
      : before.screen === after.screen && before.shows?.[key] !== after.shows?.[key] ? 'in the proposal something else comes of it' : null;
    if (!what) continue;
    if (!by.has(what)) by.set(what, new Map()); by.get(what).set(key, [...(by.get(what).get(key) || []), size]);
  }
  const out = [];
  for (const [what, keys] of by) {
    const tried = (key) => Object.keys(looks).filter((z) => key in looks[z].before.presses && key in looks[z].after.presses);
    const always = [...keys].filter(([key, on]) => on.length === tried(key).length).map(([key]) => key);
    if (always.length) out.push(`Press ${quoted(always.map(called))}: ${what}.`);
    for (const size of Object.keys(looks)) {
      const some = [...keys].filter(([key, on]) => !always.includes(key) && on.includes(size)).map(([key]) => called(key)); if (!some.length) continue;
      const not = Object.keys(looks).filter((z) => z !== size).map((z) => WITH[z] || z).join(' or ');
      out.push(always.length ? `With ${WITH[size] || size}, the same goes for ${quoted(some)}, but not with ${not}.` : `With ${WITH[size] || size}, press ${quoted(some)}: ${what}. Not so with ${not}.`);
    }
  }
  return out;
}

// What was not looked at, on either side or at either size: each once, with whose it is.
function gapsIn(looks) {
  const by = new Map(); const add = (text, who) => by.set(text, new Set([...(by.get(text) || []), who]));
  for (const { before, after } of Object.values(looks)) {
    for (const [l, other, who] of [[before, after, 'today'], [after, before, 'in the proposal']]) {
      for (const text of l.gaps || []) add(text, who);
      // whatever the reason: what was tried on one side only was not compared
      for (const key of Object.keys(l.presses)) if (!(key in other.presses) && other.controls.includes(key) && !other.gaps?.length) add(`a press on ${quoted([nameIn(key)])}, which was not tried`, who === 'today' ? 'in the proposal' : 'today');
    }
  }
  const list = [...by].map(([text, who]) => `${text} (${who.size > 1 ? 'on both sides' : [...who][0]})`);
  return list.length > 3 ? [...list.slice(0, 3), `and ${list.length - 3} more`] : list;
}

// That pictures were taken again is said: whoever reads "same" should know what it took.
function againIn(looks) {
  return ['alike', 'apart'].map((end) => {
    const sizes = Object.entries(looks).filter(([, l]) => l.again && (l.share ? 'apart' : 'alike') === end); if (!sizes.length) return '';
    return ` On a ${sizes.map(([size]) => size).join(' and a ')} the pictures were a speck apart and were taken again, ${sizes.map(([, l]) => (l.again === 1 ? 'once' : `${l.again} times`)).join(' and ')}: ${end === 'alike' ? 'then one of each side were exactly alike' : 'they never became alike'}.`;
  }).join('');
}

// A state over every size. `looks` is { size: { before, after, share, below, again } }. A state
// one side never came to is unknown, and so is one where nothing was found to differ but
// something could not be looked at: never the same.
export function verdictOf(looks) {
  const sizes = Object.entries(looks);
  const missing = ['before', 'after'].map((side) => sizes.find(([, l]) => !l[side].reached)?.[1][side]);
  if (missing.some(Boolean)) {
    const who = missing.every(Boolean) ? 'Neither page' : missing[0] ? 'Today’s page' : 'The proposal';
    return { verdict: 'unknown', missed: true, says: `${who} could be brought to this state, so nothing is known of what differs: ${missing.find(Boolean).why}.`.replace(/^(Today’s page|The proposal) could be/, '$1 could not be') };
  }
  const found = new Map(); for (const [size, l] of sizes) for (const text of unlike(l.before, l.after, l.share, l.below)) found.set(text, [...(found.get(text) || []), size]);
  const presses = pressesIn(looks); const again = againIn(looks); const gaps = gapsIn(looks); const not = gaps.length ? ` Not compared: ${gaps.join('; ')}.` : '';
  if (!found.size && !presses.length) {
    if (not) return { verdict: 'unknown', says: `Nothing differs in what could be compared.${not}${again}` };
    const tried = new Set(sizes.flatMap(([, l]) => Object.keys(l.before.presses))).size;
    return { verdict: 'same', says: `The same words, controls and pictures, from top to bottom${tried ? `, and the same comes of a press on ${tried === 1 ? 'its one button' : `each of its ${tried} buttons`}` : '. No button was pressed'}.${again}` };
  }
  // what only a press shows, nobody would look for
  const still = !found.size ? ' The two look the same until then.' : '';
  return { verdict: 'differs', says: `${[...[...found].map(([text, on]) => `${sentence(text)}${on.length < sizes.length ? ` (on a ${on.join(', ')} only)` : ''}.`), ...presses].join(' ')}${still}${not}${again}` };
}

// ---------- in the browser ----------

const visit = async (page, url, { path: way }) => {
  await page.goto('about:blank'); await page.goto(`${url}?${encodeURIComponent(JSON.stringify({ scenario: way.scenario, steps: way.steps, still: true }))}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => globalThis.flowMock?.ready, null, { timeout: 20000, polling: 20 });
  await page.evaluate(() => document.fonts.ready); return page.evaluate(() => globalThis.flowMock.settled());
};
const litIn = (c) => Object.values(c.states).flat().join(' ');

// The page as it rests, then all of it: whatever a person can scroll, from its start to
// its end. By half a screen at a time, so that nothing stays hidden under a bar.
const MOST = 40;
async function pictures(page) {
  const shots = [await page.screenshot()]; const gaps = new Set();
  const count = await page.evaluate(async () => {
    const root = document.scrollingElement; const can = (el, axis) => {
      if (el[`scroll${axis}`] <= el[`client${axis}`] + 1) return false;
      const flow = (x) => getComputedStyle(x)[axis === 'Height' ? 'overflowY' : 'overflowX'];
      return el === root ? ![document.documentElement, document.body].some((x) => /hidden|clip/.test(flow(x))) : el !== document.body && el !== document.documentElement && /auto|scroll/.test(flow(el)) && el.clientWidth > 2 && el.clientHeight > 2 && el.checkVisibility({ visibilityProperty: true });
    };
    const list = [...document.querySelectorAll('*')].map((el) => ({ el, y: can(el, 'Height'), x: can(el, 'Width') })).filter((s) => s.x || s.y);
    globalThis.flowScrolls = { list, start: () => list.forEach(({ el }) => el.scrollTo({ top: 0, left: 0, behavior: 'instant' })) };
    for (const i of document.images) i.loading = 'eager';
    let late; await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), new Promise((r) => { late = setTimeout(r, 1400); })]); clearTimeout(late);
    return list.length;
  });
  for (let n = 0; n < count; n++) for (let y = 0, down = true; down; y++) for (let x = 0, along = true; along; x++) {
    if (shots.length > MOST) { gaps.add(`what comes after ${MOST / 2} screens of scrolling`); return { shots, gaps: [...gaps] }; }
    const at = await page.evaluate(async ([i, j, k]) => {
      const { list, start } = globalThis.flowScrolls; const s = list[i]; const { el } = s; start(); const root = el === document.scrollingElement;
      if (!root) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const [high, wide] = [el.clientHeight, el.clientWidth]; el.scrollTo({ top: s.y ? j * high / 2 : 0, left: s.x ? k * wide / 2 : 0, behavior: 'instant' });
      await globalThis.flowMock.settled(); const r = el.getBoundingClientRect();
      return { whole: root || (r.top >= -1 && r.left >= -1 && r.top + high <= innerHeight + 1 && r.left + wide <= innerWidth + 1), down: s.y && j * high / 2 + high < el.scrollHeight - 1, along: s.x && k * wide / 2 + wide < el.scrollWidth - 1 };
    }, [n, y, x]);
    if (!at.whole) gaps.add('a part that scrolls by itself and does not fit on the screen');
    shots.push(await page.screenshot()); down = at.down; along = at.along;
  }
  return { shots, gaps: [...gaps] };
}

// Bring one page to a state and say what is there.
async function look(page, url, state) {
  const rests = await visit(page, url, state); const { shots, gaps } = await pictures(page);
  const upset = await page.evaluate(() => globalThis.flowMock.loud[0]); if (upset) gaps.push(`the page as it scrolls, where it says: ${upset}`);
  // scrolled through, it is brought there once more: what is read is the state itself
  await visit(page, url, state);
  const c = await page.evaluate(() => {
    const c = globalThis.flowMock.configuration(); const here = globalThis.flowMock.controls(); const at = document.activeElement;
    return { ...c, trouble: globalThis.flowMock.trouble, typing: !!at && (at.matches('input, textarea') || at.isContentEditable), keyboard: here.find((x) => x.el === at)?.key ?? null, links: here.filter((x) => x.el.matches('a[href]')).map((x) => [x.key, x.el.getAttribute('href')]) };
  });
  const why = c.trouble || c.loud[0] || (Object.values(c.states).flat().includes(state.id) ? null : `it is in ${Object.values(c.states).flat().join(', ') || 'no state that is known'}`);
  if (!rests) gaps.push('the page at rest, which it never comes to');
  return { reached: !why, why, screen: c.screen, texts: c.texts, controls: c.controls.map((x) => x.key), links: c.links, keyboard: c.keyboard, typing: c.typing, presses: {}, shows: {}, gaps, shots, lit: litIn(c), pressable: c.controls.filter((x) => !x.typed).map((x) => x.key) };
}

// Where a field has the keyboard, a press anywhere else takes it away, and an app may
// change what is on screen before the press is over. Each control is pressed on a visit
// of its own, and held against one where all was done but the click: the keyboard goes
// to it and the mouse is over it. A press that comes to no more than that does nothing.
async function pressEach(page, url, state, size, l) {
  // On a phone the page of two builds keeps some of the height: try it in what is left.
  if (size === 'phone') await page.setViewportSize({ ...SIZES.phone, height: 620 });
  const read = async () => { const rests = await page.evaluate(() => globalThis.flowMock.settled()); return { rests, ...await page.evaluate(() => globalThis.flowMock.configuration()) }; };
  for (const key of l.pressable) {
    const not = (why) => l.gaps.push(`a press on ${quoted([nameIn(key)])}, ${why}`);
    // Scrolled no further than this button needs, as a person would: looking for it
    // scrolls through all of them, and a list at its very end does not move the same.
    const ready = async () => {
      await page.mouse.move(0, 0); await visit(page, url, state);
      const r = await page.evaluate((k) => {
        const were = [...document.querySelectorAll('*')].filter((x) => x.scrollHeight > x.clientHeight).map((x) => [x, x.scrollTop]);
        const was = globalThis.flowMock.configuration(); const el = globalThis.flowMock.control(k); for (const [x, top] of were) x.scrollTop = top;
        el?.scrollIntoView({ block: 'nearest' }); globalThis.flowPress = el; const b = el?.getBoundingClientRect(); if (!b?.width || !b.height) return { was, why: 'which cannot be reached there' };
        const at = [b.x + b.width / 2, b.y + b.height / 2]; const top = document.elementFromPoint(...at);
        return { was, at, why: top && (el.contains(top) || top.contains(el)) ? null : 'which cannot be reached there' };
      }, key);
      return litIn(r.was) === l.lit ? r : { ...r, why: 'before which the page was not in this state again' };
    };
    try {
      const first = await ready(); if (first.why) { not(first.why); continue; }
      await page.mouse.move(...first.at); await page.evaluate(() => globalThis.flowPress.focus()); const bare = await read();
      const { was, at, why } = await ready(); if (why) { not(why); continue; }
      if (size === 'phone') await page.touchscreen.tap(...at); else await page.mouse.click(...at, { delay: 50 });
      const then = await read(); const errors = then.loud.filter((text) => /^(Script error|Unhandled)/.test(text));
      if (errors.length < then.loud.length) { not(`after which the mockup has a gap: ${then.loud.find((text) => !errors.includes(text))}`); continue; }
      if (!then.rests) { not('after which the page never comes to rest'); continue; }
      l.presses[key] = errors.length ? 'broken' : then.lost !== null ? 'lost' : then.key === was.key || then.key === bare.key ? 'nothing' : litIn(then) === l.lit ? 'stays' : litIn(then) || 'away';
      // what is on screen then, what the server is asked, and what went wrong
      l.shows[key] = createHash('sha1').update(JSON.stringify([JSON.parse(then.key).slice(0, 3), errors])).digest('hex').slice(0, 12);
    } catch (e) { not(`which could not be followed: ${e.message.split('\n')[0]}`); }
  }
}

// How much differs in the picture where most does, and whether that is out of sight.
// Each side is a list of takes of the same screens. The browser does not draw a round
// edge the same way each time, so one take of each that agree are enough.
const SPECK = 0.0005;
export function sharesOf(as, bs) {
  if ([...as, ...bs].some((take) => take.length !== as[0].length)) return { share: null, below: false };
  const all = as[0].map((_, i) => {
    if (as.some((a) => bs.some((b) => a[i].equals(b[i])))) return 0;
    const b = readPng(bs[0][i]); return comparePictures(readPng(as[0][i]), b)?.share ?? null;
  });
  return { share: all.includes(null) ? null : Math.max(...all), below: all[0] === 0 };
}

export async function lookAtBoth({ browser, before, after, states, workers = 6, out }) {
  const urls = { before, after }; for (const side of Object.keys(urls)) { fs.mkdirSync(path.join(out, side), { recursive: true }); urls[side] = pathToFileURL(path.resolve(urls[side], 'app.html')).href; }
  const looks = new Map(states.map((s) => [s.id, {}])); const jobs = Object.entries(SIZES).flatMap(([size, viewport]) => states.map((s) => ({ size, viewport, s }))); let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < jobs.length) {
      const { size, viewport, s } = jobs[next++]; const pair = {}; const pages = {};
      for (const [side, url] of Object.entries(urls)) {
        if (!s.path) { pair[side] = { reached: false, why: 'the check never found a way to it' }; continue; }
        pages[side] = await (await browser.newContext({ viewport, hasTouch: size === 'phone', reducedMotion: 'reduce' })).newPage();
        try { pair[side] = await look(pages[side], url, s); } catch (e) { pair[side] = { reached: false, why: e.message.split('\n')[0] }; }
        if (pair[side].shots) fs.writeFileSync(path.join(out, side, `${s.id}-${size}.png`), pair[side].shots[0]);
      }
      const both = Object.values(pair); const reached = both.every((l) => l.reached);
      let found = { share: null, below: false }; let again = 0;
      if (reached) {
        const takes = Object.fromEntries(Object.entries(pair).map(([side, l]) => [side, [l.shots]])); const compare = () => sharesOf(takes.before, takes.after); found = compare();
        for (; again < 4 && found.share && found.share < SPECK; again++) { for (const side of Object.keys(urls)) { await visit(pages[side], urls[side], s); takes[side].push((await pictures(pages[side])).shots); } found = compare(); }
      }
      // a field with the keyboard on one side is enough: that the other has none may be the repair
      if (reached && both.some((l) => l.typing)) for (const [side, url] of Object.entries(urls)) await pressEach(pages[side], url, s, size, pair[side]);
      for (const page of Object.values(pages)) await page.context().close();
      for (const l of both) for (const key of ['shots', 'lit', 'pressable']) delete l[key];
      looks.get(s.id)[size] = { ...pair, ...found, again };
    }
  }));
  return Object.fromEntries(states.map((s) => [s.id, { ...verdictOf(looks.get(s.id)), path: s.path, looks: looks.get(s.id) }]));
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
  process.stdout.write(`\n${states.length} states at ${Object.keys(SIZES).length} sizes: ${count('differs')} differ, ${count('same')} are the same, ${count('unknown')} could not be compared\n`);
  const again = Object.entries(found).flatMap(([id, { looks }]) => Object.entries(looks).filter(([, l]) => l.again).map(([size, l]) => `${id} (${size}, ${l.again}, ${l.share ? 'never alike' : 'then alike'})`));
  process.stdout.write(`pictures a speck apart and taken again: ${again.join(', ') || 'none'}\n`);
  if (count('unknown')) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
