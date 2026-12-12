#!/usr/bin/env node
// photograph.mjs — use the page as a reader would: pick every state by its name,
// on a phone and on a desktop, and see that the app lands in it. Takes a picture
// of each, as a side that flow-diff's compare.mjs can read.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node photograph.mjs --page <folder> --out <folder> [--name <words>]
//
// Exit: 0 every state was reached at both sizes, 1 one was not, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';

export const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1200, height: 800 } };

// Pick a state in the host page and wait until the app has come to rest.
export async function pick(page, id) {
  if (await page.locator('#now').isVisible()) await page.locator('#now').click();
  await page.locator(`[data-state="${id}"]`).click();
  await page.waitForFunction(() => document.body.dataset.busy === 'no', null, { timeout: 20000 });
  await page.waitForTimeout(350); // the app's own fades
  return (await page.evaluate(() => document.body.dataset.states)).split(' ');
}

async function main(argv) {
  const given = (name, or) => { const i = argv.indexOf(`--${name}`); return i < 0 ? or : argv[i + 1]; };
  const dir = given('page'); const out = given('out');
  if (!dir || !out) { process.stderr.write('usage: photograph.mjs --page <folder> --out <folder> [--name <words>]\n'); process.exitCode = 2; return; }
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch(); fs.mkdirSync(out, { recursive: true });
  const states = new Map(); let missed = 0;
  for (const [size, viewport] of Object.entries(SIZES)) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: size === 'phone' ? 2 : 1 });
    await page.goto(pathToFileURL(path.resolve(dir, 'index.html')).href);
    const ids = await page.locator('[data-state]').evaluateAll((all) => all.map((b) => [b.dataset.state, !b.disabled]));
    for (const [id, can] of ids) {
      if (!states.has(id)) states.set(id, { id, shots: {}, notes: {} });
      const state = states.get(id);
      if (!can) { missed++; state.notes[size] = 'The check never came to this state.'; continue; }
      const lit = await pick(page, id).catch((e) => [e.message.split('\n')[0]]);
      if (!lit.includes(id)) { missed++; state.notes[size] = `Not reached: the page is in ${lit.join(', ')}.`; process.stdout.write(`  ! ${size}: ${id} was picked, the page is in ${lit.join(', ')}\n`); }
      state.shots[size] = `${id}-${size}.png`;
      await page.screenshot({ path: path.join(out, state.shots[size]) });
    }
    await page.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'side.json'), `${JSON.stringify({ name: given('name', 'The mockup'), kind: 'drawing', states: [...states.values()] }, null, 2)}\n`);
  process.stdout.write(`${states.size} states picked at ${Object.keys(SIZES).length} sizes, ${missed} not reached\n`);
  if (missed) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
