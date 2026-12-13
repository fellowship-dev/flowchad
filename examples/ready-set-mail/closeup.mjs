#!/usr/bin/env node
// closeup.mjs — the dialog whose check failed (delete.unchecked), on both sides, at three
// widths: a picture of each, and that the proposal's line and its Try again stand in one
// row, whole, with nothing over them.
//
//   PLAYWRIGHT_DIR=… node closeup.mjs --page <the one file> --out <folder>

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { given } from '../../.flowchad/skills/flow-mock/scripts/build.mjs';
import { serve } from '../../.flowchad/skills/flow-mock/scripts/photograph.mjs';
import { app, openClosed, pick } from '../../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';

const STATE = 'delete.unchecked'; const out = given('out');
if (!given('page') || !out) { process.stderr.write('usage: closeup.mjs --page <the one file> --out <folder>\n'); process.exit(2); }
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const browser = await chromium.launch(); const { url, close } = await serve(path.resolve(given('page'))); fs.mkdirSync(out, { recursive: true });
let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };

for (const [width, height] of [[360, 740], [390, 844], [1280, 800]]) {
  const { page, host, narrow } = await openClosed(browser, url, { width, height }); const at = `${width}x${height}`;
  const shot = (name) => page.screenshot({ path: path.join(out, `${STATE}-${at}${name}.png`) });
  await pick(host, STATE);
  if (narrow) { await host.locator('[data-show=before]').tap(); await page.waitForTimeout(200); await shot('-today'); await host.locator('[data-show=after]').tap(); await page.waitForTimeout(200); }
  await shot(narrow ? '-proposed' : '');
  const row = await app(host, 'after').getByRole('dialog').evaluate((dialog) => {
    const line = dialog.querySelector('[role=alert]'); const button = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Try again');
    if (!line || !button) return null;
    const words = document.createRange(); words.selectNodeContents(line); const [text, box] = [words.getBoundingClientRect(), button.getBoundingClientRect()];
    const whole = (r, el) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && [0.05, 0.5, 0.95].every((x) => el.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2)));
    return { lines: words.getClientRects().length, level: Math.abs(text.top + text.height / 2 - box.top - box.height / 2) <= 2, apart: text.right < box.left, whole: whole(text, line) && whole(box, button) };
  });
  say(row?.lines === 1 && row.level && row.apart && row.whole, `${at}: the proposal says it in one line, with Try again beside it, both in sight: ${JSON.stringify(row)}`);
  await page.context().close();
}
close(); await browser.close(); if (wrong) process.exitCode = 1;
