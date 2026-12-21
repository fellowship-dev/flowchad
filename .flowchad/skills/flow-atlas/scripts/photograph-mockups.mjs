#!/usr/bin/env node
// photograph-mockups.mjs — take the screens of an atlas from flow-mock builds: each
// state of screens.json in each build it names, on two phones, by the way written
// there (a scenario and steps, as flow-mock's found.json has them). A build must land
// in the state it was sent to wherever its states.js can tell; a screen that only
// stands nearest to a state (today's page has no such state) says so, and is not checked.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node photograph-mockups.mjs \
//       [--build <name>=<built folder>]... [--refs <refs.json>] --screens <screens.json> --out <folder>
//
// --refs takes the builds that flow-mock's refs.mjs made, one for each git ref, named as
// there; shots.json then keeps which ref and commit each one is.
// screens.json: { "screens": { "<state id>": { "<build>": { "scenario": "...",
//   "steps": [...], "nearest": true? } } } }. A build that is not given is skipped. The
// build "*" is the way for every build the state does not name: a build that does not
// get there by it does not have that state, which is said (absent), not a fault. A ref
// before the last, made before flowchad's mount contract, cannot be brought to any state:
// it is not comparable (apart, with the reason), and none of its screens is taken or
// missed. The last ref, and any --build, is this flowchad's: one that does not mount has
// every screen missed (the proposal does not mount: …).
// Writes <out>/shots.json and one JPEG per screen and phone.
// Exit: 0 every screen asked of a build by name taken, 1 some missed (listed in shots.json), 2 bad input.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { buildId } from '../../flow-mock/scripts/page.mjs';
import { serve } from '../../flow-mock/scripts/photograph.mjs';
import { mountStory, proposalFails, unmountable } from '../../flow-mock/scripts/gallery.mjs';
import { SIZES, shotKey, slug } from './mockup-atlas.mjs';

export class ShotError extends Error {}

export const ANY = '*';

// What screens.json asks for, of the builds that were given. A way under "*" is tried in
// every given build the state does not name, and may find the state absent there.
export function wanted(screens, builds) {
  if (!screens || typeof screens.screens !== 'object') throw new ShotError('screens.json needs "screens": { "<state id>": { "<build>": { scenario, steps } } }');
  const list = [];
  for (const [state, by] of Object.entries(screens.screens)) {
    if (!/^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/.test(state)) throw new ShotError(`"${state}" is not a state id`);
    for (const [build, way] of Object.entries(by)) if (typeof way?.scenario !== 'string' || !Array.isArray(way.steps)) throw new ShotError(`${state} in ${build} needs a scenario and steps`);
    for (const build of Object.keys(builds)) {
      const way = by[build] || by[ANY];
      if (way) list.push({ state, build, scenario: way.scenario, steps: way.steps, nearest: !!way.nearest, ...(by[build] ? {} : { any: true }) });
    }
  }
  return list;
}

// The builds refs.mjs made: those that were built, by name, and what each ref was.
export function buildsOfRefs(file) {
  const { refs } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(refs)) throw new ShotError(`${file} has no refs: make it with flow-mock's refs.mjs`);
  return { dirs: Object.fromEntries(refs.filter((r) => r.built).map((r) => [r.name, path.resolve(path.dirname(file), r.dir)])), refs: refs.map(({ name, ref, sha, built, why }) => ({ name, ref, sha, built, ...(why ? { why } : {}) })) };
}

// One visit, still, at one size: where it landed, and the picture.
async function visit(browser, url, one, size, file) {
  const context = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'light' });
  const page = await context.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  try {
    const said = await mountStory(page, `${url}app.html`, { story: one.scenario, props: { steps: one.steps, still: true } });
    if (said && !await page.evaluate(() => globalThis.flowMock?.ready)) return { why: `the page never came to rest: ${said}` };
    await page.evaluate(() => globalThis.flowMock.settled());
    await page.waitForTimeout(250);
    const at = await page.evaluate((id) => {
      const m = globalThis.flowMock; const lit = Object.values(m.states()).flat();
      return { trouble: m.trouble, lit, known: Object.values(m.config.regions || {}).some((r) => id in r), loud: [...(m.loud || [])] };
    }, one.state);
    if (at.trouble) return { why: `a step went wrong: ${at.trouble}` };
    if (!one.nearest && at.known && !at.lit.includes(one.state)) return { why: `landed in ${at.lit.join(', ') || 'no known state'}` };
    await page.screenshot({ path: file, type: 'jpeg', quality: 70 });
    return { checked: !one.nearest && at.known, notes: [...new Set([...at.loud, ...errors])] };
  } finally { await context.close(); }
}

async function main(argv) {
  const builds = {}; let screensFile = null; let out = null; let refs = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--build') { const [name, dir] = (argv[++i] || '').split(/=(.*)/s); if (!name || !dir) throw new ShotError('--build <name>=<folder>'); builds[name] = path.resolve(dir); }
    else if (argv[i] === '--refs') { const made = buildsOfRefs(argv[++i]); Object.assign(builds, made.dirs); refs = made.refs; }
    else if (argv[i] === '--screens') screensFile = argv[++i];
    else if (argv[i] === '--out') out = argv[++i];
    else throw new ShotError(`unknown option ${argv[i]}`);
  }
  if (!Object.keys(builds).length || !screensFile || !out) throw new ShotError('usage: photograph-mockups.mjs [--build <name>=<folder>]... [--refs <refs.json>] --screens <screens.json> --out <folder>');
  for (const [name, dir] of Object.entries(builds)) if (!fs.existsSync(path.join(dir, 'app.html'))) throw new ShotError(`build ${name}: ${dir} has no app.html`);
  const list = wanted(JSON.parse(fs.readFileSync(screensFile, 'utf8')), builds);
  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(); const shots = {}; const missed = []; const absent = [];
  const served = Object.fromEntries(await Promise.all(Object.entries(builds).map(async ([name, dir]) => [name, await serve(dir)])));
  const apart = []; const broken = new Set();
  const base = new Set((refs || []).slice(0, -1).map((r) => r.name)); // only these may be apart
  for (const [name, { url }] of Object.entries(served)) {
    const page = await browser.newPage();
    try {
      const why = await unmountable(page, `${url}app.html`, { proposal: !base.has(name) });
      if (why && base.has(name)) { apart.push({ build: name, why }); process.stdout.write(`${name}: not comparable: ${why}\n`); }
      else if (why) {
        broken.add(name); process.stdout.write(`${name}: ${proposalFails(why)}\n`);
        for (const one of list.filter((o) => o.build === name)) for (const size of Object.keys(SIZES)) missed.push({ build: name, state: one.state, size, why: proposalFails(why) });
      }
    } finally { await page.close(); }
  }
  for (const one of list.filter((o) => !broken.has(o.build) && !apart.some((a) => a.build === o.build))) {
    const entry = { nearest: one.nearest, checked: true, notes: [] };
    for (const size of Object.keys(SIZES)) {
      const file = `${one.build}-${slug(one.state)}-${size}.jpg`;
      const got = await visit(browser, served[one.build].url, one, size, path.join(out, file)).catch((e) => ({ why: e.message.split('\n')[0] }));
      if (got.why && one.any) { absent.push({ build: one.build, state: one.state, why: got.why }); break; }
      if (got.why) { missed.push({ build: one.build, state: one.state, size, why: got.why }); process.stdout.write(`  ! ${one.build}, ${size}: ${one.state}: ${got.why}\n`); continue; }
      entry[size] = file; entry.checked &&= got.checked; entry.notes.push(...got.notes.filter((n) => !entry.notes.includes(n)));
    }
    if (absent.some((a) => a.build === one.build && a.state === one.state)) { for (const size of Object.keys(SIZES)) fs.rmSync(path.join(out, entry[size] || '.none'), { force: true }); process.stdout.write(`${one.build}: ${one.state} is not in this build\n`); continue; }
    shots[shotKey(one.build, one.state)] = entry;
    process.stdout.write(`${one.build}: ${one.state}${one.nearest ? ' (nearest)' : entry.checked ? '' : ' (not checked: no rule tells it)'}${entry.notes.length ? `; ${entry.notes.join('; ')}` : ''}\n`);
  }
  for (const s of Object.values(served)) s.close();
  await browser.close();
  fs.writeFileSync(path.join(out, 'shots.json'), `${JSON.stringify({ taken: new Date().toISOString().slice(0, 10), builds: Object.fromEntries(Object.entries(builds).map(([n, d]) => [n, buildId(d)])), ...(refs ? { refs } : {}), shots, missed, absent, apart }, null, 1)}\n`);
  process.stdout.write(`${Object.keys(shots).length} screens in ${Object.keys(builds).length} builds at ${Object.keys(SIZES).length} sizes, ${missed.length} missed, ${absent.length} not in their build${apart.length ? `, ${apart.length} not comparable` : ''}\n`);
  if (missed.length) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`photograph-mockups: ${e instanceof ShotError ? e.message : e.stack}\n`); process.exitCode = 2; });
}
