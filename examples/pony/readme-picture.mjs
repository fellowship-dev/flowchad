#!/usr/bin/env node
// readme-picture.mjs — the picture on the README's first screen: one state of the Pony's
// mockup at two refs, today beside a proposal, cropped to the part that changed, with a
// label over each. Takes the two phone shots compare-refs.sh wrote; writes one PNG and
// refuses one over the size limit, so the README stays quick to load.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node readme-picture.mjs \
//       --today <shot.jpg> --proposed <shot.jpg> --out <file.png> [--height <css px>]
//
// Run by .github/workflows/readme-picture.yml. Exit: 0 written, 1 too large, 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { given } from '../../.flowchad/skills/flow-mock/scripts/build.mjs';

export const LIMIT = 300 * 1024;
const PHONE = 390; // the width the shots were taken at, in CSS pixels

const [today, proposed, out] = [given('today'), given('proposed'), given('out')];
const height = Number(given('height') || 300);
if (!today || !proposed || !out || !(height > 0)) { process.stderr.write('usage: readme-picture.mjs --today <shot.jpg> --proposed <shot.jpg> --out <file.png> [--height <css px>]\n'); process.exit(2); }
for (const f of [today, proposed]) if (!fs.existsSync(f)) { process.stderr.write(`readme-picture: ${f} is not there\n`); process.exit(2); }

const src = (f) => `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}`;
const side = (label, f) => `<figure><figcaption>${label}</figcaption><div class="crop"><img src="${src(f)}" alt=""></div></figure>`;
const html = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; padding: 20px; background: #fff; font: 600 18px/1.3 system-ui, sans-serif; color: #222; display: flex; gap: 20px; width: max-content; }
figure { margin: 0; }
figcaption { margin: 0 0 8px 2px; }
.crop { width: ${PHONE}px; height: ${height}px; overflow: hidden; border: 1px solid #ccc; border-radius: 8px; }
.crop img { width: ${PHONE}px; display: block; }
</style>${side('Today', today)}${side('Proposed', proposed)}`;

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const browser = await chromium.launch();
let size = Infinity;
// Sharp at twice the pixels when that fits under the limit; fewer pixels only when it does not.
for (const scale of [2, 1.5, 1]) {
  const page = await browser.newPage({ deviceScaleFactor: scale });
  await page.setContent(html); await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await page.locator('body').screenshot({ path: out }); await page.close();
  size = fs.statSync(out).size;
  process.stdout.write(`readme-picture: ${out} at ${scale}x, ${Math.round(size / 1024)} KB\n`);
  if (size <= LIMIT) break;
}
await browser.close();
if (size > LIMIT) { process.stderr.write(`readme-picture: over ${LIMIT / 1024} KB even at 1x\n`); process.exit(1); }
