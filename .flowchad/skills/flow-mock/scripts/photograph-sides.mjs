#!/usr/bin/env node
// photograph-sides.mjs — use the page of two builds as a reader would, the way a
// strict host shows it: in a frame that may only run scripts, under a policy that
// blocks everything from outside. Pick every state, on a phone and on a desktop;
// see that both sides land in it, that they have the same size, and that going from
// Today to Proposed on the phone keeps the state. Takes a picture of each.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node photograph-sides.mjs --page <folder or one file> --out <folder>
//
// The one file of page.mjs is shown as a chat room shows a file somebody posted: scripts and
// forms run, and not a single address may be loaded.
//
// Exit: 0 all of it holds, 1 something does not, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { SIZES, serve } from './photograph.mjs';

const POLICY = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'self'; connect-src 'none'; form-action 'none'";

const ROOM = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'";
const ROOM_TAKES = 10e6; // bytes

// The page in its closed frame, and what it did that a strict host would not allow.
export async function openClosed(browser, url, viewport, { dark = false } = {}) {
  const phone = viewport.width < 700;
  const page = await (await browser.newContext({ viewport, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1, colorScheme: dark ? 'dark' : 'light' })).newPage();
  const bad = new Set(); const home = new URL(url).origin;
  page.on('pageerror', (e) => bad.add(`script error: ${e.message.split('\n')[0]}`));
  // the browser says so each time an app asks for the keyboard before it is touched: runtime/mock.js sees to it
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('focus-without-user-activation')) bad.add(m.text().slice(0, 200)); });
  page.on('request', (r) => { if (!/^(data|blob|about):/.test(r.url()) && new URL(r.url()).origin !== home) bad.add(`asked for ${r.url()}`); });
  await page.goto(url); const host = await (await page.waitForSelector('iframe')).contentFrame(); await host.waitForSelector('[data-state]', { state: 'attached' });
  return { page, host, bad, narrow: viewport.width <= 680 };
}
export async function settled(host) { await host.waitForFunction(() => document.body.dataset.busy === 'no', null, { timeout: 20000 }); await host.page().waitForTimeout(400); }
export async function pick(host, id) {
  if (await host.locator('#now').isVisible()) await host.locator('#now').click();
  await host.locator(`[data-state="${id}"]`).click(); await host.page().mouse.move(0, 0); await settled(host);
}
export const side = (host, key) => host.locator(`[data-side=${key}]`);
export const app = (host, key) => host.frameLocator(`[data-side=${key}] iframe`);
const lands = async (host, id) => { const out = {}; for (const key of ['before', 'after']) out[key] = (await side(host, key).getAttribute('data-states')).split(' ').includes(id); return out; };

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? undefined : argv[i + 1]; };
  const [dir, out] = [given('page'), given('out')];
  if (!dir || !out) { process.stderr.write('usage: photograph-sides.mjs --page <folder or one file> --out <folder>\n'); process.exitCode = 2; return; }
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch(); fs.mkdirSync(out, { recursive: true }); const one = fs.statSync(dir).isFile();
  const { url, close } = one ? await serve(path.resolve(dir), ROOM, 'allow-scripts allow-forms') : await serve(path.resolve(dir), POLICY);
  let wrong = 0; let done = 0; let missed = 0; const no = (text) => { wrong++; process.stdout.write(`  ! ${text}\n`); }; const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`) });
  if (one && fs.statSync(dir).size > ROOM_TAKES) no(`the file has ${fs.statSync(dir).size} bytes, and a room takes ${ROOM_TAKES}`);
  for (const [size, viewport] of Object.entries(one ? { ...SIZES, desktop: { width: 1280, height: 800 } } : SIZES)) {
    const { page, host, bad, narrow } = await openClosed(browser, url, viewport);
    const all = await host.evaluate(() => [...states.values()].map(({ id, missed: gone }) => ({ id, gone })));
    for (const { id, gone } of all) {
      await pick(host, id).catch((e) => no(`${size}: ${id}: ${e.message.split('\n')[0]}`)); const at = await lands(host, id);
      if (at.before && at.after) done++; else if (gone) missed++; else no(`${size}: ${id}: ${at.before ? '' : 'today’s page '}${at.after ? '' : 'the proposal '}is not in it`);
      const boxes = []; for (const key of ['before', 'after']) boxes.push(await side(host, key).locator('iframe').boundingBox());
      if (Math.abs(boxes[0].width - boxes[1].width) > 1 || Math.abs(boxes[0].height - boxes[1].height) > 1) no(`${size}: ${id}: the two sides are not of one size`);
      if (!narrow) { await shot(page, `${id}-${size}`); continue; }
      if (boxes[0].height < viewport.height * 0.6) no(`${size}: ${id}: the app has only ${Math.round(boxes[0].height / viewport.height * 100)}% of the height`);
      for (const key of ['before', 'after']) {
        await host.locator(`[data-show=${key}]`).tap(); await page.waitForTimeout(100); await shot(page, `${id}-${size}-${key === 'before' ? 'today' : 'proposed'}`);
        const top = await host.evaluate(() => { const r = document.querySelector('#sides').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest('[data-side]').dataset.side; }); if (top !== key) no(`${size}: ${id}: ${key} was asked for and ${top} is in sight`);
      }
      const still = await lands(host, id); if (still.before !== at.before || still.after !== at.after) no(`${size}: ${id}: going from one side to the other lost the state`);
    }
    if (narrow) { await host.locator('#now').tap(); await shot(page, `list-${size}`); }
    const licences = host.locator('.licences'); if (one && narrow && !(await licences.count())) no('the licences are not in the file');
    if (one && narrow) for (const l of await licences.all()) { await l.locator('summary').tap(); if (!(await l.locator('pre').innerText()).trim()) no('a licence text cannot be opened'); await shot(page, `licences-${size}`); }
    for (const text of bad) no(`${size}: ${text}`);
    await page.context().close();
  }
  // the sizes in between, a wide screen, the other view and the dark look, on the first state that differs
  for (const [name, viewport, more] of [['360', { width: 360, height: 740 }], ['600', { width: 600, height: 900 }], ['720', { width: 720, height: 900 }], ['1440', { width: 1440, height: 900 }], ['1200-phones', { width: 1200, height: 800 }], ['1200-dark', { width: 1200, height: 800 }, { dark: true }]]) {
    const { page, host } = await openClosed(browser, url, viewport, more); await settled(host);
    if (name === '1200-phones') { await host.locator('[data-view=phone]').click(); await page.waitForTimeout(400); }
    const wide = await host.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (wide > 0) no(`${name}: the page is ${wide} pixels too wide`);
    await shot(page, `first-difference-${name}`); await page.context().close();
  }
  close(); await browser.close();
  process.stdout.write(`${done} times both sides were in the state that was picked, in ${one ? 'one file, in a room' : 'a closed frame'}${missed ? `; ${missed} times one was not, and the page says so` : ''}; ${wrong} things wrong\n`);
  if (wrong) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
