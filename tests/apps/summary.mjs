#!/usr/bin/env node
// summary.mjs — one report from the parts of a run spread over machines: node tests/apps/summary.mjs <folder of the parts> <how many parts there should be>
import fs from 'node:fs';
import path from 'node:path';
import { report as scans } from './run.mjs';
import { report as planted } from './plant.mjs';

const dir = process.argv[2]; const parts = Number(process.argv[3]); if (!dir || !(parts > 0)) { console.error('usage: node tests/apps/summary.mjs <folder> <parts>'); process.exit(2); }
const read = (name) => fs.readdirSync(dir).filter((f) => new RegExp(`^${name}-\\d+\\.json$`).test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const apps = Object.assign({}, ...read('apps')); const plants = read('plant').flat();
if (!Object.keys(apps).length) { console.error('no part found'); process.exit(3); }
const gone = ['apps', 'plant'].flatMap((name) => Array.from({ length: parts }, (_, i) => `${name}-${i + 1}.json`)).filter((f) => !fs.existsSync(path.join(dir, f)));
if (gone.length) console.log(`NOT COMPLETE: ${gone.join(', ')} did not arrive, so the totals leave those apps out.\n`);
console.log([...scans(apps), '', 'Planted silent failures', '', ...planted(plants)].join('\n'));
