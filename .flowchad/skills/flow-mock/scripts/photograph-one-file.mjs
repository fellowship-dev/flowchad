#!/usr/bin/env node
// photograph-one-file.mjs — see that the one file of one-file.mjs shows what the builds
// show. The file opens as a strict host shows it: in a frame that may only run scripts,
// served once, with no frames and nothing from outside. Every state is picked in both
// builds, on a phone and on a desktop, and held against the build in a frame of its own of
// the same size: the states it says it is in, what is on the page and where, where the
// keyboard is, and the picture. Then ten switches, some before the last one was over. What
// the file says of each state has to be what the page says of it.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node photograph-one-file.mjs --file <file.html>
//       --page <folder> --out <folder> [--size phone|desktop] [--only <state,state>]
//
// It compares each state as it opens. What a press leads to from there is not tried.
// Exit: 0 all of it agrees, 1 something does not, 2 bad input or no browser.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browserForScript } from '../../flow-walk/scripts/browser.mjs';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { dataIn, readPng } from '../../flow-diff/scripts/compare.mjs';
import { asTheFix } from './one-file.mjs';
import { storyOf } from './gallery.mjs';
import { SIZES, serve } from './photograph.mjs';
import { POLICY, openClosed } from './photograph-sides.mjs';

const STRICT = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'";
const BAR = 52; // pixels the bar takes while it has nothing to say
const SPECK = 60; // pixels: a browser does not draw a round edge the same way each time

// The file alone, as such a host serves it. `asked` gets the name of all that is asked for.
export async function serveOne(file, asked = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'one-file-')); fs.copyFileSync(file, path.join(dir, 'index.html'));
  const { url, close } = await serve(dir, (name) => { asked.push(name); return name === '/' ? null : STRICT; });
  return { url, close: () => { close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
export const bar = (host, q = '') => host.locator(`flow-bar ${q || '#bar'}`);
// Asked from outside: the frames and timers of this page go with each run, and a wait inside it too.
export async function until(what, ms = 20000) { for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 50))) if (await what()) return true; throw new Error(`waited ${ms / 1000} s for what did not come`); }
export async function rested(host) { await until(async () => await bar(host).getAttribute('data-busy') === 'no'); await host.page().waitForTimeout(450); }
const use = (host, q) => (host.page().viewportSize().width < 700 ? bar(host, q).tap() : bar(host, q).click());
const away = (page) => { const { width, height } = page.viewportSize(); return page.mouse.move(width / 2, height - 2); };
export async function pickOne(host, id, key) {
  await use(host, '#name'); await use(host, `[data-state="${id}"]`);
  if (key && await bar(host).getAttribute('data-side') !== key) await use(host, `[data-show=${key}]`);
  await rested(host);
}
export const turnTo = (host, key) => use(host, `[data-show=${key}]`);

// What the file says of each state, by its id.
function statesIn(file) {
  const line = fs.readFileSync(file, 'utf8').match(/^const FLOW = (.*);$/m);
  return new Map(line ? JSON.parse(line[1]).data.groups.flatMap((g) => g.states).map((s) => [s.id, s]) : []);
}

// Runs in the page: the words, each element that takes up room with its place and colours,
// and the keyboard. What moves is stopped at one moment first, or no two pictures agree.
function looks() {
  for (const a of document.getAnimations()) try { if (a.effect.getComputedTiming().endTime === Infinity) { a.pause(); a.currentTime = 0; } else a.finish(); } catch { /* gone */ }
  for (const svg of document.querySelectorAll('svg')) if (svg.pauseAnimations) { svg.pauseAnimations(); svg.setCurrentTime(0); }
  const out = []; const at = document.activeElement; const about = (n) => `${n.tagName.toLowerCase()} ${(n.getAttribute('aria-label') || n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)}`;
  const walk = (n) => {
    if (n.nodeType === 3) { const text = n.textContent.replace(/\s+/g, ' ').trim(); if (text) out.push(text); return; }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(n.tagName)) return;
    const s = getComputedStyle(n); if (s.display === 'none' || s.visibility === 'hidden') return;
    const b = n.getBoundingClientRect(); if (b.width && n !== document.body) out.push([n.tagName, ...[b.left, b.top, b.width, b.height].map(Math.round), s.color, s.backgroundColor, s.fontSize, 'value' in n && n.tagName !== 'LI' ? n.value : ''].join(' '));
    for (const c of n.shadowRoot?.childNodes ?? []) walk(c); for (const c of n.childNodes) walk(c);
  };
  walk(document.body); out.push(`the keyboard is in ${at && at !== document.body ? about(at) : 'nothing'}`); return out;
}
const without = (a, b) => { const left = [...b]; return a.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0; }); };
// How many pixels a person could tell apart, and between which corners; null when the two
// are not of one size.
function apart(a, b) {
  if (a.width !== b.width || a.height !== b.height) return null; let n = 0; const box = [a.width, a.height, 0, 0];
  for (let i = 0; i < a.rgb.length; i += 3) if (Math.abs(a.rgb[i] - b.rgb[i]) + Math.abs(a.rgb[i + 1] - b.rgb[i + 1]) + Math.abs(a.rgb[i + 2] - b.rgb[i + 2]) > 12) { n++; const x = i / 3 % a.width; const y = Math.floor(i / 3 / a.width); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
  return { n, box };
}

// The build in a closed frame of its own, as high as the app's screen is in the one file.
async function framed(page, url, key, state, height) {
  const { width, height: whole } = page.viewportSize(); const asked = state.path ? storyOf(state.path) : {};
  await page.evaluate(([src, name, w, h]) => {
    globalThis.said = null; globalThis.onmessage = (e) => { if (e.source === document.querySelector('iframe')?.contentWindow && e.data?.flowMock === 'now' && !e.data.busy) globalThis.said = e.data; };
    const f = document.createElement('iframe'); f.sandbox = 'allow-scripts'; f.name = name; f.style.cssText = `width:${w}px;height:${h}px`; f.src = src; document.querySelector('iframe').replaceWith(f);
  }, [`${url}${key}/app.html`, JSON.stringify(asked), width, whole - BAR]);
  await page.waitForFunction(() => globalThis.said, null, { timeout: 20000 });
  await page.evaluate((h) => { document.querySelector('iframe').style.height = `${h}px`; }, height); await away(page); await page.waitForTimeout(450);
  const read = await (await (await page.$('iframe')).contentFrame()).evaluate(looks);
  return { lit: await page.evaluate(() => Object.values(globalThis.said.states).flat().join(' ')), read, shot: await page.screenshot({ clip: { x: 0, y: 0, width, height } }) };
}

async function one(browser, size, { file, dir, out, states, no }) {
  const viewport = SIZES[size]; const asked = []; const alone = await serveOne(file, asked); const builds = await serve(path.resolve(dir), POLICY);
  const { page, host, bad } = await openClosed(browser, alone.url, viewport); const other = await (await browser.newContext({ viewport, hasTouch: size === 'phone', isMobile: size === 'phone', deviceScaleFactor: size === 'phone' ? 2 : 1 })).newPage(); await other.goto(builds.url);
  // The app is still coming up, and the bar with it changes size: a press now may land on nothing.
  try { await rested(host); } catch (e) { no(`${size}: the page does not come to rest: ${e.message}`); }
  let right = 0; let all = 0; let most = 0; const save = (name, bytes) => fs.writeFileSync(path.join(out, `${name}.png`), bytes);
  const check = async (state, key, note = '') => {
    all++; const name = `${note}${state.id}-${size}-${key === 'before' ? 'today' : 'fix'}`; await away(page); await page.waitForTimeout(60);
    const wrong = []; const height = await host.evaluate(() => innerHeight); const read = await host.evaluate(looks); const lit = await bar(host).getAttribute('data-states');
    const shot = await page.screenshot({ clip: { x: 0, y: 0, width: viewport.width, height } }); save(name, await page.screenshot());
    const truth = await framed(other, builds.url, key, state, height); const off = apart(readPng(shot), readPng(truth.shot));
    if (lit !== truth.lit) wrong.push(`is in ${lit || 'no state'}, in its own frame in ${truth.lit || 'none'}`); else if (!lit.split(' ').includes(state.id) && !state.missed) wrong.push(`is in ${lit}`);
    const [gone, more] = [without(truth.read, read), without(read, truth.read)]; if (gone.length || more.length) wrong.push(`reads otherwise: ${JSON.stringify(gone.slice(0, 3))} in its own frame, ${JSON.stringify(more.slice(0, 3))} here`);
    if (!off) wrong.push('has a picture of another size'); else { most = Math.max(most, off.n); if (off.n > SPECK) wrong.push(`is ${off.n} pixels apart, between ${off.box.slice(0, 2)} and ${off.box.slice(2)}`); }
    const says = (await bar(host, '#which [aria-pressed=true]').allInnerTexts()).join(); if (says !== { before: 'Today', after: 'The fix' }[key]) wrong.push(`is called ${says}`);
    const left = await bar(host).getAttribute('data-stuck'); if (left) wrong.push(`comes after something was left behind: ${left}`);
    if (wrong.length) { no(`${size}: ${note}${state.id}, ${key === 'before' ? 'today' : 'the fix'}: ${wrong.join('; ')}`); save(`${name}-framed`, truth.shot); } else right++;
  };
  const turn = async () => { const key = await bar(host).getAttribute('data-side') === 'before' ? 'after' : 'before'; await turnTo(host, key); return key; };
  for (const state of states) try {
    await pickOne(host, state.id); await check(state, await bar(host).getAttribute('data-side')); const key = await turn(); await rested(host); await check(state, key);
  } catch (e) { no(`${size}: ${state.id}: ${e.message.split('\n')[0]}`); }
  const state = states.find((s) => s.verdict === 'differs' && s.path?.steps.length) ?? states[0];
  try { await pickOne(host, state.id); for (let i = 0; i < 10; i++) { await turn(); if (i % 3 !== 1) await rested(host); } await rested(host); await check(state, await bar(host).getAttribute('data-side'), 'ten-'); const key = await turn(); await rested(host); await check(state, key, 'ten-'); } catch (e) { no(`${size}: ten switches at ${state.id}: ${e.message.split('\n')[0]}`); }
  try { await use(host, '#name'); save(`list-${size}`, await page.screenshot()); } catch (e) { no(`${size}: the list does not open: ${e.message.split('\n')[0]}`); }
  if (await host.evaluate(() => document.querySelectorAll('iframe, frame').length + window.length)) no(`${size}: there is a frame in it`);
  if (asked.filter((name) => name !== '/').join() !== '/index.html') no(`${size}: the host was asked for ${asked.join(', ')}`);
  for (const text of bad) no(`${size}: ${text}`);
  await page.context().close(); await other.context().close(); alone.close(); builds.close(); return { right, all, most };
}

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? undefined : argv[i + 1]; };
  const [file, dir, out] = ['file', 'page', 'out'].map(given); const sizes = given('size') ? [given('size')] : Object.keys(SIZES); const only = given('only')?.split(',');
  const data = dir && fs.existsSync(path.join(dir, 'index.html')) ? dataIn(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')) : null; const states = data?.groups.flatMap((g) => g.states).filter((s) => !only || only.includes(s.id)) ?? [];
  if (!file || !fs.existsSync(file) || !out || !states.length || sizes.some((s) => !SIZES[s]) || (only && states.length !== only.length)) { process.stderr.write('usage: photograph-one-file.mjs --file <file.html> --page <folder> --out <folder> [--size phone|desktop] [--only <state,state>]\n'); process.exitCode = 2; return; }
  // What changed is drawn with all that is around it, as in sides.mjs, or round edges come out
  // otherwise. And letters have grey edges: where the screen has one point to a pixel, a browser
  // colours them or not by what it is that scrolls, which is <body> in the one file.
  const browser = await browserForScript({ args: ['--disable-partial-raster', '--disable-lcd-text'] }); fs.mkdirSync(out, { recursive: true }); let wrong = 0; const no = (text) => { wrong++; process.stdout.write(`  ! ${text}\n`); };
  const told = statesIn(file); for (const s of states) { const t = told.get(s.id); if (t?.verdict !== s.verdict || t.says !== asTheFix(s.says)) no(`${s.id}: the file says “${t?.verdict}: ${t?.says}”, the page “${s.verdict}: ${s.says}”`); }
  const done = await Promise.all(sizes.map((size) => one(browser, size, { file, dir, out, states, no }))); await browser.close();
  const sum = (name) => done.reduce((n, d) => n + d[name], 0);
  process.stdout.write(`${sum('right')} of ${sum('all')} times the one file showed what the build shows in a frame of its own, at most ${Math.max(...done.map((d) => d.most))} pixels apart (${sizes.join(' and ')}, ten switches among them); ${wrong} things wrong\n`);
  if (wrong) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
