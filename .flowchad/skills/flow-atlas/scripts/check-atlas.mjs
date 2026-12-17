#!/usr/bin/env node
// check-atlas.mjs — read an atlas of mockups as a person would, at 375 and 1440 pixels:
// it fits the window, asks for nothing over the network, every picture shows, and every
// link to a place on the page lands there. Takes a picture of the top at each width.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node check-atlas.mjs --file <atlas.html> [--out <folder>]
//
// Exit: 0 all true, 1 something is not, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';

export const WIDTHS = [{ width: 375, height: 800 }, { width: 1440, height: 900 }];

// What is wrong with the page at this window, in words; none when all is well.
export async function checkAtlas(browser, file, viewport, { out = null } = {}) {
  const context = await browser.newContext({ viewport }); const page = await context.newPage(); const wrong = []; const asked = [];
  page.on('request', (r) => { if (!/^(file|data):/.test(r.url())) asked.push(r.url()); });
  page.on('pageerror', (e) => wrong.push(`script error: ${e.message.split('\n')[0]}`));
  try {
    await page.goto(pathToFileURL(path.resolve(file)).href);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) wrong.push(`the page is ${wide} pixels wider than the window`);
    for (const [shot, shown] of await page.locator('img').evaluateAll((all) => all.map((i) => [i.dataset.shot || i.alt, i.complete && i.naturalWidth > 0]))) if (!shown) wrong.push(`the picture of ${shot} does not show`);
    const links = await page.locator('a[href^="#"]').evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute('href')))]);
    for (const href of links) {
      if (!(await page.evaluate((id) => !!document.getElementById(id), decodeURIComponent(href.slice(1))))) { wrong.push(`${href} goes nowhere`); continue; }
      await page.locator(`a[href="${href}"]`).first().click();
      const top = await page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, decodeURIComponent(href.slice(1)));
      if (top < -1 || top >= viewport.height) wrong.push(`${href} is not in sight after its link is followed`);
    }
    if (out) { fs.mkdirSync(out, { recursive: true }); await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: path.join(out, `top-${viewport.width}.png`) }); }
    for (const url of asked) wrong.push(`it asked for ${url}`);
    return { wrong, links: links.length };
  } finally { await context.close(); }
}

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  const file = given('file');
  if (!file || !fs.existsSync(file)) { process.stderr.write('usage: check-atlas.mjs --file <atlas.html> [--out <folder>]\n'); process.exitCode = 2; return; }
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch(); let bad = 0;
  for (const viewport of WIDTHS) {
    const { wrong, links } = await checkAtlas(browser, file, viewport, { out: given('out') });
    process.stdout.write(`${viewport.width}: ${wrong.length ? `${wrong.length} wrong` : `fits, ${links} links land`}\n`);
    for (const w of wrong) process.stdout.write(`  ! ${w}\n`);
    bad += wrong.length;
  }
  await browser.close();
  if (bad) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
