#!/usr/bin/env node
// sides.mjs — two builds of one mockup, today's and a proposed one: bring both to
// every state, and say what differs. Nobody writes down what should differ; it is
// read off the two pages, in a real browser, at two sizes: everything that is rendered
// (read.mjs), where the keyboard is, the picture from top to bottom, and, when a field
// has the keyboard on either side, what comes of a press on each thing that can be
// pressed. What could not be looked at is said, and a state where that happened is never
// "same".
//
//   PLAYWRIGHT_DIR=<folder with playwright> node sides.mjs --before <built folder> --after <built folder>
//       --plan <plan.mjs> --flows <folder> --report <report.json> --out <folder> [--workers 6]
//
// The report is explore.mjs's, or any file with its `paths`. Writes sides.json, for
// page.mjs, and before/ and after/, two sides that flow-diff can read. A side that cannot
// be mounted (gallery.mjs) leaves sides.json with `apart`, the reason, `side`, and no
// states: today's page built before the mount contract is not comparable; a proposal that
// does not mount is a fault. Exit: 0 both were compared in every state, or today's page is
// not comparable, 1 in one they could not be or the proposal does not mount, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { readFlowFiles } from '../../flow-walk/scripts/flowfile.mjs';
import { comparePictures, readPng } from '../../flow-diff/scripts/compare.mjs';
import { buildId, pageData, sumOf } from './page.mjs';
import { clock } from './clock.mjs';
import { eyes } from './read.mjs';
import { mountStory, proposalFails, unmountable } from './gallery.mjs';
import { PRESSED_AT, SIZES } from './photograph.mjs';

const quoted = (list) => { const cut = list.slice(0, 3).map((t) => `“${t.length > 60 ? `${t.slice(0, 60).replace(/\W+\w*$/, '')}…` : t}”`); if (list.length > 3) cut.push(`${list.length - 3} more`); return cut.length < 2 ? cut.join('') : `${cut.slice(0, -1).join(', ')} and ${cut.at(-1)}`; };
const without = (a, b) => a.filter((x) => !b.includes(x));
const sentence = (text) => text[0].toUpperCase() + text.slice(1);

// What one side has and the other does not. Of a page that was `still` changing only that
// it was so at that moment: the other side may show the same a moment later.
const alone = (still, who, verb) => (still ? `when read ${who} ${{ shows: 'showed', has: 'had' }[verb]}` : `only ${who} ${verb}`);

// Which elements are not the same, where the words are: by what each has.
function elementsIn(a, b, still) {
  const id = (n) => JSON.stringify([n.text ?? n.tag, n.depth, n.has]); const rest = (from, other) => { const left = other.map(id); return from.filter((n) => { const i = left.indexOf(id(n)); if (i < 0) return true; left.splice(i, 1); return false; }); };
  const gone = rest(a, b); const come = rest(b, a); const out = [];
  const one = (n) => (n.text === undefined ? `${n.what}${'listener for a press' in n.has ? ', which listens for a press,' : 'hand for a cursor' in n.has ? ', which shows a hand,' : ''}` : `the words ${quoted([n.text])}`); const value = (has, name) => (!(name in has) ? `no ${name}` : has[name] === '' ? name : `${name} ${quoted([has[name]])}`);
  for (const n of [...gone]) {
    const twin = [(m) => m.what === n.what, () => true].map((like) => come.find((m) => n.tag && m.tag === n.tag && like(m))).find(Boolean); if (!twin) continue;
    gone.splice(gone.indexOf(n), 1); come.splice(come.indexOf(twin), 1);
    const names = [...new Set([...Object.keys(n.has), ...Object.keys(twin.has)])].filter((k) => n.has[k] !== twin.has[k]);
    if (names.length) out.push(`${n.what} has ${names.map((k) => `${value(n.has, k)} today and ${value(twin.has, k)} in the proposal`).join(', ')}`);
  }
  out.push(...gone.map((n) => `${alone(still, 'today’s page', 'has')} ${one(n)} there`), ...come.map((n) => `${alone(still, 'the proposal', 'has')} ${one(n)} there`));
  if (!out.length) return 'the same words, in another order or grouping';
  return `the same words, but ${out.slice(0, 3).join('; ')}${out.length > 3 ? `; and ${out.length - 3} more` : ''}`;
}

// One state at one size: what is not the same, each in words. A look is
// { reached, why, page, keyboard, controls, presses, shows, gaps }, `page` being what
// read.mjs read; `share` is how much of the two pictures differs, null when they have no
// common size, and `below` is whether one has to scroll to see it. What presses come to
// is for pressesIn to say. A page that is not the same twice is held against nothing.
export function unlike(a, b, share, below = false, still = false) {
  if (a.unsure || b.unsure) return [];
  const out = []; const words = (l) => l.page.filter((n) => n.text !== undefined).map((n) => n.text); const only = (x, y) => [...new Set(without(words(x), words(y)))];
  const [more, less] = [only(b, a), only(a, b)]; const bare = (l) => JSON.stringify(l.page.map(({ what, ...n }) => n));
  if (more.length) out.push(`${alone(still, 'the proposal', 'shows')} ${quoted(more)}`);
  if (less.length) out.push(`${alone(still, 'today’s page', 'shows')} ${quoted(less)}`);
  if (out.length) return out;
  if (bare(a) !== bare(b)) return [elementsIn(a.page, b.page, still)];
  if (a.keyboard?.at !== b.keyboard?.at) { const at = (k) => (k ? `in the ${k.what}` : 'nowhere'); return [`the same words, but the keyboard is ${at(a.keyboard)} today and ${at(b.keyboard)} in the proposal`]; }
  if (share === null) return ['the same words, in a picture of another size'];
  return share ? [`the same words, drawn differently${below ? ' where one has to scroll' : ''}: ${share < 0.0005 ? 'under 0.1' : (share * 100).toFixed(1)}% of the picture`] : [];
}

// What a press comes to where the two differ. It is tried in two windows, with a finger
// and with a mouse. Whether it is lost hangs on where the button lies, so on the window's
// size and how far one scrolled, and the sentence names the window it was tried in.
// `presses` holds, by control, one of these words or the states it leads to; `shows`
// what is there then, so that two presses into one state are still held together; `asks`
// what the browser itself says or asks, as in alert() and confirm().
const withIn = (size) => `${size === 'phone' ? 'a finger' : 'a mouse'} at ${PRESSED_AT[size].width} × ${PRESSED_AT[size].height}`; const any = (sizes) => sizes.map(withIn).join(' or ');
const COMES = { lost: 'the first press is lost', nothing: 'it does nothing', broken: 'it ends in a script error', stays: 'it changes something but leads to no other state', leaves: 'it leaves the page', away: 'it leads to none of the states listed here', works: 'it works' }; const THEN = { ...COMES, lost: 'it is lost' };
const said = (list) => (list?.length ? `the browser ${list.map((text) => (text.length > 90 ? `${text.slice(0, 90)}…”` : text)).join(' and ')}` : 'the browser says nothing');
const kind = (to) => (to in COMES ? to : 'works');
const nameIn = (key) => key.slice(key.indexOf(':') + 1) || key;
export function pressesIn(looks, which = () => true) {
  const by = new Map(); // what differs -> control -> the sizes it was found at
  const all = new Set(Object.values(looks).flatMap((l) => [l.before, l.after].flatMap((x) => Object.keys(x.presses))));
  // two controls of one name are told apart by what they are
  const called = (key) => { const name = nameIn(key); return [...all].some((k) => k !== key && nameIn(k) === name) ? `${name} (${key.slice(0, key.indexOf(':'))})` : name; };
  for (const [size, { before, after, share, below }] of Object.entries(looks)) { const alike = !unlike(before, after, share, below).length; for (const [key, to] of Object.entries(before.presses)) {
    const there = after.presses[key]; if (there === undefined || !which(key)) continue;
    const [k, l] = [kind(to), kind(there)];
    const asks = [before.asks?.[key], after.asks?.[key]].map(said); const ends = k !== l ? `today ${COMES[k]}, in the proposal ${THEN[l]}` : '';
    const what = asks[0] !== asks[1] ? `today ${asks[0]}, in the proposal ${asks[1]}${ends && `; after that, ${ends}`}` : ends ? ends : to !== there ? 'in the proposal it leads somewhere else'
      : alike && before.shows?.[key] !== after.shows?.[key] ? 'in the proposal something else comes of it' : null;
    if (!what) continue;
    if (!by.has(what)) by.set(what, new Map()); by.get(what).set(key, [...(by.get(what).get(key) || []), size]);
  } }
  const out = [];
  for (const [what, keys] of by) {
    const tried = (key) => Object.keys(looks).filter((z) => key in looks[z].before.presses && key in looks[z].after.presses);
    const always = [...keys].filter(([key, on]) => on.length === tried(key).length).map(([key]) => key);
    for (const where of new Set(always.map((key) => any(tried(key))))) out.push(`Press ${quoted(always.filter((key) => any(tried(key)) === where).map(called))} with ${where}: ${what}.`);
    for (const size of Object.keys(looks)) {
      const some = [...keys].filter(([key, on]) => !always.includes(key) && on.includes(size)).map(([key]) => called(key)); if (!some.length) continue;
      const not = any(Object.keys(looks).filter((z) => z !== size));
      out.push(always.length ? `The same goes for ${quoted(some)} with ${withIn(size)}, but not with ${not}.` : `Press ${quoted(some)} with ${withIn(size)}: ${what}. Not so with ${not}.`);
    }
  }
  if ([...by.keys()].some((what) => /lost/.test(what))) out.push('At another window size, or scrolled further, that can be otherwise.');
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

// Pixels that are off by the least a screen can show, in pages that are equal in all else.
const faintIn = (looks) => { const by = Object.entries(looks).filter(([, l]) => l.faint); return by.length ? ` ${by.map(([size, l]) => `On a ${size}, ${l.faint} ${l.faint === 1 ? 'pixel differs' : 'pixels differ'} by one shade, which nobody can see.`).join(' ')}` : ''; };

const BOTH = 'look at both, and press on each to let its timers run.';
// What could still change the page when it was read: of the state itself, and by control of
// what a press in it came to.
function stillIn(looks) {
  const all = Object.values(looks).flatMap((l) => [l.before, l.after]);
  const keys = new Map(all.flatMap((l) => Object.entries(l.stills || {}).filter(([key, what]) => what && key in l.presses)));
  return { page: [...new Set(all.map((l) => l.still).filter(Boolean))], keys };
}

// A state over every size. `looks` is { size: { before, after, share, below, again, faint } }. A state
// one side never came to is unknown, and so is one where nothing was found to differ but
// something could not be looked at: never the same. One that was still changing is
// "moving", whether the two read alike or not (`apart`): what they differ in may be the
// moment, and what they agree in too. A difference that was found at rest stays one.
export function verdictOf(looks) {
  const sizes = Object.entries(looks);
  const missing = ['before', 'after'].map((side) => sizes.find(([, l]) => !l[side].reached)?.[1][side]);
  if (missing.some(Boolean)) {
    const who = missing.every(Boolean) ? 'Neither page' : missing[0] ? 'Today’s page' : 'The proposal';
    return { verdict: 'unknown', missed: true, says: `${who} could be brought to this state, so nothing is known of what differs: ${missing.find(Boolean).why}.`.replace(/^(Today’s page|The proposal) could be/, '$1 could not be') };
  }
  const { page, keys } = stillIn(looks); const moves = page.length > 0; const changing = [...new Set(moves ? page : keys.values())].join(', ');
  const found = new Map(); for (const [size, l] of sizes) for (const text of unlike(l.before, l.after, l.share, l.below, moves)) found.set(text, [...(found.get(text) || []), size]);
  const presses = pressesIn(looks, (key) => !moves && !keys.has(key)); const loose = pressesIn(looks, (key) => moves || keys.has(key)).join(' '); const sure = (!moves && found.size > 0) || presses.length > 0;
  const again = faintIn(looks) + againIn(looks); const gaps = gapsIn(looks); const not = gaps.length ? ` Not compared: ${gaps.join('; ')}.` : '';
  const what = [...[...found].map(([text, on]) => `${sentence(text)}${on.length < sizes.length ? ` (on a ${on.join(', ')} only)` : ''}.`), ...presses].join(' ');
  const when = moves ? '' : `after a press on ${quoted([...keys.keys()].map(nameIn))} `;
  if (sure) {
    // what only a press shows, nobody would look for
    const still = !found.size ? ' The two look the same until then.' : '';
    return { verdict: 'differs', says: `${what}${still}${keys.size ? ` ${sentence(when)}the page was still changing when read (${changing}): ${BOTH}${loose && ` ${loose}`}` : ''}${not}${again}` };
  }
  if (what || loose) return { verdict: 'moving', apart: true, says: `Different when read${when && `, ${when.trim()}`}, while still changing (${changing}): ${BOTH} ${[what, loose].filter(Boolean).join(' ')}${not}${again}` };
  const look = `${when}this page was still changing (${changing}): ${BOTH}`;
  if (not) return { verdict: 'unknown', says: `Nothing differs in what could be compared${changing ? `, but ${look}` : '.'}${not}${again}` };
  if (changing) return { verdict: 'moving', says: `Same when read, but ${look}${again}` };
  const tried = new Set(sizes.flatMap(([, l]) => Object.keys(l.before.presses))).size;
  return { verdict: 'same', says: `The same words, elements and pictures, from top to bottom${tried ? `, and the same comes of a press on ${tried === 1 ? 'the one thing there is to press' : `each of the ${tried} things there are to press`}` : '. Nothing was pressed'}.${again}` };
}
// ---------- in the browser ----------

// Nothing is shared: each visit has a browser context of its own, with its own storage,
// database and pointer, so what is done on one page, or at the same time, cannot change
// what another shows. No more than `most` are open at a time.
export function pagesOf(browser, most, at) {
  const queue = []; let busy = 0;
  return async (viewport, hasTouch, fn) => {
    if (busy === most) await new Promise((go) => queue.push(go)); else busy++;
    let context;
    try {
      context = await browser.newContext({ viewport, hasTouch, reducedMotion: 'reduce' }); const page = await context.newPage();
      await page.addInitScript({ content: `(${clock})(${at}); (${eyes})();` }); return await fn(page);
    } finally { await context?.close().catch(() => {}); if (queue.length) queue.shift()(); else busy--; }
  };
}
const visit = async (page, url, { path: way }) => {
  // A step that went wrong is read with the page (flowMock.trouble); anything else stops here.
  const said = await mountStory(page, url, { story: way.scenario, props: { steps: way.steps, still: true } });
  if (said && !await page.evaluate(() => globalThis.flowMock?.ready)) throw new Error(said);
};
const litIn = (c) => Object.values(c.states).flat().join(' ');

// The page as it rests, then all of it: whatever a person can scroll, from its start to
// its end. By half a screen at a time, so that nothing stays hidden under a bar.
const MOST = 40;
async function pictures(page) {
  const shots = [await page.screenshot()]; const gaps = new Set();
  const count = await page.evaluate(async () => {
    // what the window scrolls by is set on one of two elements; the other is like any other
    const root = document.scrollingElement; const [html, body] = [document.documentElement, document.body]; const flow = (el, axis) => getComputedStyle(el)[axis === 'Height' ? 'overflowY' : 'overflowX'];
    const all = globalThis.flowEyes.every(); const windows = flow(html, 'Height') === 'visible' && flow(html, 'Width') === 'visible' ? body : html;
    const can = (el, axis) => {
      if (el[`scroll${axis}`] <= el[`client${axis}`] + 1) return false;
      if (el === root) return !/hidden|clip/.test(flow(windows, axis)); if (el === html || el === windows) return false;
      return /auto|scroll/.test(flow(el, axis)) && el.clientWidth > 2 && el.clientHeight > 2 && el.checkVisibility({ visibilityProperty: true });
    };
    const list = all.map((el) => ({ el, y: can(el, 'Height'), x: can(el, 'Width') })).filter((s) => s.x || s.y);
    globalThis.flowScrolls = { list, start: () => list.forEach(({ el }) => el.scrollTo({ top: 0, left: 0, behavior: 'instant' })) };
    for (const i of document.images) i.loading = 'eager';
    await globalThis.flowTime.atMost(Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), 5000); await globalThis.flowTime.rest();
    return list.length;
  });
  for (let n = 0; n < count; n++) for (let y = 0, down = true; down; y++) for (let x = 0, along = true; along; x++) {
    if (shots.length > MOST) { gaps.add(`what comes after ${MOST / 2} screens of scrolling`); return { shots, gaps: [...gaps] }; }
    const at = await page.evaluate(async ([i, j, k]) => {
      const { list, start } = globalThis.flowScrolls; const s = list[i]; const { el } = s; start(); const root = el === document.scrollingElement;
      if (!root) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const [high, wide] = [el.clientHeight, el.clientWidth]; el.scrollTo({ top: s.y ? j * high / 2 : 0, left: s.x ? k * wide / 2 : 0, behavior: 'instant' });
      await globalThis.flowTime.rest(); const r = el.getBoundingClientRect();
      return { whole: root || (r.top >= -1 && r.left >= -1 && r.top + high <= innerHeight + 1 && r.left + wide <= innerWidth + 1), down: s.y && j * high / 2 + high < el.scrollHeight - 1, along: s.x && k * wide / 2 + wide < el.scrollWidth - 1 };
    }, [n, y, x]);
    if (!at.whole) gaps.add('a part that scrolls by itself and does not fit on the screen');
    shots.push(await page.screenshot()); down = at.down; along = at.along;
  }
  return { shots, gaps: [...gaps] };
}

const read = (page) => page.evaluate(() => ({ ...globalThis.flowEyes.read({ reach: true }), drawn: globalThis.flowEyes.drawn(), c: { ...globalThis.flowMock.configuration(), trouble: globalThis.flowMock.trouble } }));
const goesOn = (page) => page.evaluate(() => globalThis.flowEyes.goesOn());
// Bring one page to a state and say what is there. It is read on two visits: what is not
// the same on both varies by itself, and is no difference between two builds.
async function look(use, url, state) {
  const [first, again] = await Promise.all([
    use(async (page) => {
      await visit(page, url, state); const got = await read(page);
      const { shots, gaps } = await pictures(page); const upset = await page.evaluate(() => globalThis.flowMock.loud[0]); if (upset) gaps.push(`the page as it scrolls, where it says: ${upset}`);
      // what only starts once it is scrolled to is due on this visit alone
      return { ...got, shots, gaps, still: shots.length > 1 ? await goesOn(page) : null };
    }),
    use(async (page) => { await visit(page, url, state); return { ...await read(page), still: await goesOn(page) }; }),
  ]);
  const { nodes, controls, keyboard, typing, gaps: unread, drawn, moves, c } = again; const { shots, gaps } = first; const still = again.still || first.still;
  const why = c.trouble || c.loud[0] || (Object.values(c.states).flat().includes(state.id) ? null : `it is in ${Object.values(c.states).flat().join(', ') || 'no state that is known'}`);
  const unsure = first.nodes.length !== nodes.length;
  const varies = unsure ? [] : nodes.flatMap((n, i) => (JSON.stringify(n) === JSON.stringify(first.nodes[i]) ? [] : [i]));
  gaps.push(...unread); if (unsure) gaps.push('the page, which is not the same on two visits');
  if (moves) gaps.push('the picture, in which a GIF or a video may move by itself');
  if (varies.length) gaps.push(`${quoted(varies.map((i) => nodes[i].text ?? nodes[i].what))}, which ${varies.length > 1 ? 'vary by themselves' : 'varies by itself'}`);
  return { reached: !why, why, page: nodes, keyboard, typing, controls, presses: {}, shows: {}, asks: {}, still, stills: {}, gaps, unsure, moves, varies, shots, drawn, lit: litIn(c) };
}

// Where a field has the keyboard, a press anywhere else takes it away, and an app may
// change what is on screen before the press is over. Each press has two visits: one where
// it is done and one where all is done but the click: the keyboard goes there and the mouse
// is over it. A press that comes to no more than that does nothing, and is lost when the
// click never came to what was pressed. After both the mouse is taken off everything that
// can be pressed: what it happened to lie over is no part of what the press came to.
export const MOST_PRESSES = 250;
export const firstOf = (controls, most = MOST_PRESSES) => ({ keys: controls.slice(0, most), gaps: controls.length > most ? [`a press on any but the first ${most} of ${controls.length} things`] : [] });
const hashOf = (what) => createHash('sha1').update(JSON.stringify(what)).digest('hex').slice(0, 12);
async function press(pages, url, state, size, key, { lit, gaps }) {
  const finger = size === 'phone'; const now = (page, all) => page.evaluate((a) => globalThis.flowEyes.now(a), all);
  const come = (click) => pages(PRESSED_AT[size], finger, async (page) => {
    await visit(page, url, state); const { was, point } = await page.evaluate(([k, all]) => globalThis.flowEyes.ready(k, all), [key, click]);
    if (litIn(was.c) !== lit) return { not: 'before which the page was not in this state again' }; if (!point) return { not: 'which cannot be reached there' };
    const wait = () => page.evaluate(() => globalThis.flowTime.pass(50));
    if (!click) { await page.mouse.move(...point); await page.evaluate(() => globalThis.flowEyes.focus()); }
    else if (finger) { await page.touchscreen.tap(...point); if (!await page.evaluate(() => globalThis.flowEyes.tapped())) return { not: 'which the browser did not pass on' }; }
    else { await page.mouse.move(...point); await wait(); await page.mouse.down(); await wait(); await page.mouse.up(); }
    const near = await now(page); await page.mouse.move(...await page.evaluate(() => globalThis.flowEyes.off())); const then = await now(page, click);
    return { was, near, then, shot: click ? await page.screenshot() : null, still: click ? await goesOn(page) : null };
  });
  const [it, other] = await Promise.all([come(true), come(false)]); if (it.not || other.not) return { not: it.not || other.not };
  const { was, near, then, shot, still } = it; const errors = then.c.loud.filter((text) => /^(Script error|Unhandled)/.test(text));
  if (errors.length < then.c.loud.length) return { not: `after which the mockup has a gap: ${then.c.loud.find((text) => !errors.includes(text))}` };
  const unread = then.gaps.find((text) => !gaps.includes(text)); if (unread) return { not: `after which there is something that is not read: ${unread}` };
  const did = ['near', 'then'].some((when) => it[when].full !== other[when].full || it[when].c.key !== other[when].c.key);
  return {
    shot, still, to: errors.length ? 'broken' : then.left !== null ? 'leaves' : !did ? (then.arrived ? 'nothing' : 'lost') : litIn(near.c) === lit ? 'stays' : litIn(near.c) || 'away',
    asks: then.asked, was: hashOf(was.drawn), drawn: hashOf(then.drawn),
    // all that is there then, what the server is asked, and what went wrong
    shows: hashOf([near.nodes, near.keyboard?.at, then.nodes, then.keyboard?.at, JSON.parse(then.c.key)[2], errors, then.left]),
  };
}

// What each press comes to on both sides at one size. Where the two differ, both are pressed
// once more: only what is the same twice on each side is said of it.
async function pressBoth(pages, each, state, size, l) {
  const once = (side, url, key) => press(pages, url, state, size, key, l[side]).catch((e) => ({ not: `which could not be followed: ${e.message.split('\n')[0]}` }));
  const not = (side, key, why) => { l[side].gaps.push(`a press on ${quoted([nameIn(key)])}, ${why}`); delete l[side].presses[key]; };
  const same = (a, b) => ['to', 'asks', 'shows', 'drawn'].every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
  const come = { before: {}, after: {} };
  await Promise.all(each.map(async ([side, url]) => {
    const { keys, gaps } = firstOf(l[side].controls); l[side].gaps.push(...gaps);
    const all = await Promise.all(keys.map((key) => once(side, url, key)));
    keys.forEach((key, i) => { const got = all[i]; if (got.not) { not(side, key, got.not); return; } come[side][key] = got; l[side].presses[key] = got.to; l[side].shows[key] = got.shows; l[side].stills[key] = got.still; if (got.asks.length) l[side].asks[key] = got.asks; });
  }));
  await Promise.all(Object.keys(come.before).filter((key) => come.after[key]).map(async (key) => {
    const pair = { before: come.before[key], after: come.after[key] }; const level = pair.before.was === pair.after.was;
    const vary = () => { for (const [side] of each) not(side, key, 'which does not come to the same twice'); };
    if (['to', 'asks', 'shows', ...(level ? ['drawn'] : [])].some((k) => JSON.stringify(pair.before[k]) !== JSON.stringify(pair.after[k]))) {
      const more = await Promise.all(each.map(([side, url]) => once(side, url, key))); if (more.some((m, i) => m.not || !same(m, pair[each[i][0]]))) vary();
      else if (pair.before.shows === pair.after.shows) l.after.shows[key] += ' drawn differently';
      return;
    }
    const found = await judge({ before: [[pair.before.shot]], after: [[pair.after.shot]] }, async (side) => { const m = await once(side, Object.fromEntries(each)[side], key); if (m.not) throw new Error(m.not); return [m.shot]; }, level);
    if (found.varies) vary(); else if (found.share !== 0) l.after.shows[key] += ' drawn differently';
  }));
}

// How much differs in the picture where most does, and whether that is out of sight.
// Each side is a list of takes of the same screens. The browser does not draw a round
// edge the same way each time, so one take of each that agree are enough. In pages that
// are `equal` in everything that was read, and in colours and sizes, a pixel that is off
// by one step of 255 is the browser's own: counted in `faint`, and no difference.
const SPECK = 0.0005;
const stepOf = (a, b) => { let step = 0; let pixels = 0; for (let i = 0; i < a.rgb.length; i += 3) { const s = Math.max(Math.abs(a.rgb[i] - b.rgb[i]), Math.abs(a.rgb[i + 1] - b.rgb[i + 1]), Math.abs(a.rgb[i + 2] - b.rgb[i + 2])); if (s) pixels++; if (s > step) step = s; } return { step, pixels }; };
export function sharesOf(as, bs, equal = false) {
  if ([...as, ...bs].some((take) => take.length !== as[0].length)) return { share: null, below: false, faint: 0 };
  let faint = 0;
  const all = as[0].map((_, i) => {
    if (as.some((a) => bs.some((b) => a[i].equals(b[i])))) return 0;
    const [a, b] = [readPng(as[0][i]), readPng(bs[0][i])]; const share = comparePictures(a, b)?.share ?? null;
    if (equal && share !== null) { const { step, pixels } = stepOf(a, b); if (step <= 1) { faint = Math.max(faint, pixels); return 0; } }
    return share;
  });
  return { share: all.includes(null) ? null : Math.max(...all), below: all[0] === 0, faint };
}

// Pictures that differ are taken again: a speck up to four times, until one of each side is
// the same to the byte; anything more once, to see that each side is at least like itself.
async function judge(takes, retake, equal) {
  const compare = () => sharesOf(takes.before, takes.after, equal); let found = compare(); let again = 0;
  const more = () => Promise.all(Object.keys(takes).map(async (side) => takes[side].push(await retake(side))));
  try {
    for (; again < 4 && found.share && found.share < SPECK; again++) { await more(); found = compare(); }
    if (found.share === 0) return { ...found, again, varies: false };
    if (!again) await more();
    const most = again ? 0 : SPECK; const likeItself = (list) => list.some((a, i) => list.slice(i + 1).some((b) => (sharesOf([a], [b]).share ?? 1) <= most));
    return { ...found, again, varies: !Object.values(takes).every(likeItself) };
  } catch { return { ...found, again, varies: true }; }
}

// What varies by itself on either side is taken out of both; with it in the picture, the
// pictures tell only when they agree.
function setAside(pair) {
  const both = [pair.before, pair.after]; const all = new Set(both.flatMap((l) => l.varies)); if (!all.size) return;
  const level = pair.before.page.length === pair.after.page.length;
  for (const l of both) l.page = l.page.filter((n, i) => !(level ? all.has(i) : l.varies.includes(i)));
}

// Why the two sides cannot be compared at all, or null: a side that cannot be mounted.
// Only today's page (the base) may be apart; a proposal that does not mount is a fault
// ({ side: 'after', why: 'the proposal does not mount: …' }), said before the base's.
export async function notComparable(browser, sides) {
  const why = {};
  for (const [side, dir] of Object.entries(sides)) {
    const page = await browser.newPage();
    try { why[side] = await unmountable(page, pathToFileURL(path.resolve(dir, 'app.html')).href, { proposal: side === 'after' }); } finally { await page.close(); }
  }
  if (why.after) return { side: 'after', why: proposalFails(why.after) };
  if (why.before) return { side: 'before', why: `Today’s page: ${why.before}` };
  return null;
}

export async function lookAtBoth({ browser, before, after, states, workers = 6, out, tell = () => {} }) {
  const urls = { before, after }; for (const side of Object.keys(urls)) { fs.mkdirSync(path.join(out, side), { recursive: true }); urls[side] = pathToFileURL(path.resolve(urls[side], 'app.html')).href; }
  const at = Date.now(); let visits = 0; const opened = pagesOf(browser, workers, at); // one time of day for every visit
  const pages = (...of) => opened(...of).finally(() => visits++);
  const looks = new Map(); const open = new Set(); let next = 0; const each = Object.entries(urls);
  const lookAt = async (s) => {
    const sizes = Object.fromEntries(await Promise.all(Object.entries(SIZES).map(async ([size, viewport]) => {
      const use = (fn) => pages(viewport, size === 'phone', fn);
      const pair = Object.fromEntries(await Promise.all(each.map(async ([side, url]) => {
        if (!s.path) return [side, { reached: false, why: 'the check never found a way to it' }];
        const l = await look(use, url, s).catch((e) => ({ reached: false, why: e.message.split('\n')[0] }));
        if (l.shots) fs.writeFileSync(path.join(out, side, `${s.id}-${size}.png`), l.shots[0]);
        return [side, l];
      })));
      let found = { share: null, below: false, faint: 0, again: 0 }; const both = Object.values(pair);
      if (both.every((l) => l.reached)) {
        setAside(pair); const equal = !unlike(...both, 0).length && both[0].drawn === both[1].drawn; const can = both.every((l) => !l.unsure && !l.moves);
        if (can) found = await judge({ before: [pair.before.shots], after: [pair.after.shots] }, (side) => use(async (page) => { await visit(page, urls[side], s); await read(page); return (await pictures(page)).shots; }), equal);
        if (!can || found.varies || (found.share !== 0 && both.some((l) => l.varies.length))) { found.share = 0; if (can) pair.before.gaps.push('the picture, in which something varies by itself'); }
        delete found.varies;
      }
      return [size, { ...pair, ...found }];
    })));
    const all = Object.values(sizes).flatMap((l) => [l.before, l.after]);
    // a field with the keyboard on one side or at one size is enough: that another has none may be the repair
    if (all.every((l) => l.reached) && all.some((l) => l.typing)) await Promise.all(Object.entries(sizes).map(async ([size, l]) => {
      if ([l.before, l.after].some((x) => x.unsure || x.moves || x.varies.length)) l.before.gaps.push('what a press comes to, on a page that varies by itself'); else await pressBoth(pages, each, s, size, l);
    }));
    const verdict = verdictOf(sizes); const presses = all.reduce((n, l) => n + Object.keys(l.presses || {}).length, 0);
    for (const l of all) for (const key of ['page', 'shots', 'lit', 'drawn', 'unsure', 'moves', 'varies']) delete l[key];
    looks.set(s.id, { ...verdict, path: s.path, looks: sizes }); return presses;
  };
  // a state with many things to press takes minutes: that the count goes up tells slow from stuck
  const alive = setInterval(() => tell(`${Math.round((Date.now() - at) / 1000)} s: ${visits} visits so far`), 60_000); alive.unref();
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < states.length) {
      const s = states[next++]; open.add(s.id); const from = Date.now(); const presses = await lookAt(s); open.delete(s.id);
      tell(`${Math.round((Date.now() - at) / 1000)} s: ${looks.size} of ${states.length} states done, the last ${s.id} in ${Math.round((Date.now() - from) / 1000)} s with ${presses} presses${open.size ? `; still at ${[...open].join(', ')}` : ''}`);
    }
  })).finally(() => clearInterval(alive));
  return Object.fromEntries(states.map((s) => [s.id, looks.get(s.id)]));
}

async function main(argv) {
  const given = (name, or) => { const i = argv.indexOf(`--${name}`); return i < 0 ? or : argv[i + 1]; };
  const [before, after, planFile, flowDir, reportFile, out] = ['before', 'after', 'plan', 'flows', 'report', 'out'].map((n) => given(n));
  if (!before || !after || !planFile || !flowDir || !reportFile || !out) { process.stderr.write('usage: sides.mjs --before <folder> --after <folder> --plan <plan.mjs> --flows <folder> --report <report.json> --out <folder> [--workers 6]\n'); process.exitCode = 2; return; }
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  const states = pageData(readFlowFiles([flowDir]), plan, { findings: [], ...JSON.parse(fs.readFileSync(reportFile, 'utf8')) }).groups.flatMap((g) => g.states);
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  // what changed is drawn with all that is around it, as on a page that had it from the start
  const browser = await chromium.launch({ args: ['--disable-partial-raster'] });
  const builds = { before: buildId(before), after: buildId(after) };
  const apart = await notComparable(browser, { before, after });
  if (apart) {
    await browser.close(); fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'sides.json'), `${JSON.stringify({ builds, apart: apart.why, side: apart.side, states: {} }, null, 1)}\n`);
    if (apart.side === 'after') { process.stdout.write(`${apart.why}\n`); process.exitCode = 1; } else process.stdout.write(`Not comparable: ${apart.why}\n`);
    return;
  }
  const found = await lookAtBoth({ browser, before, after, states, workers: Number(given('workers', 6)), out, tell: (line) => process.stderr.write(`${line}\n`) }); await browser.close();
  fs.writeFileSync(path.join(out, 'sides.json'), `${JSON.stringify({ builds, states: found }, null, 1)}\n`);
  for (const [side, name] of [['before', 'Today'], ['after', 'Proposed']]) fs.writeFileSync(path.join(out, side, 'side.json'), `${JSON.stringify({ name, states: states.map(({ id }) => ({ id, shots: Object.fromEntries(Object.keys(SIZES).map((z) => [z, `${id}-${z}.png`]).filter(([, f]) => fs.existsSync(path.join(out, side, f)))), notes: {} })) }, null, 1)}\n`);
  for (const [id, { verdict, says }] of Object.entries(found)) process.stdout.write(`${verdict.padEnd(8)} ${id}${verdict === 'same' ? '' : `: ${says}`}\n`);
  process.stdout.write(`\n${sumOf(Object.values(found))}\n`);
  const again = Object.entries(found).flatMap(([id, { looks }]) => Object.entries(looks).filter(([, l]) => l.again).map(([size, l]) => `${id} (${size}, ${l.again}, ${l.share ? 'never alike' : 'then alike'})`));
  process.stdout.write(`pictures a speck apart and taken again: ${again.join(', ') || 'none'}\n`);
  if (Object.values(found).some((s) => s.verdict === 'unknown')) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
