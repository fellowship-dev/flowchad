#!/usr/bin/env node
// alike.mjs — two moments of OpenSEO's Projects page that look the same and are
// not: in one, Restore still waits for the list to load again and will say
// "Project restored"; in the other, the person pressed Try again and nothing will.
// The checker must not take them for one.
//
//   PLAYWRIGHT_DIR=<folder with playwright> node alike.mjs --page <built folder>
//
// Exit: 0 they look alike, go on differently and are told apart, 1 otherwise.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { driver } from '../../.flowchad/skills/flow-mock/scripts/explore.mjs';

const dir = process.argv[process.argv.indexOf('--page') + 1];
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' })).newPage(); page.broken = [];
const { visit } = driver([page], pathToFileURL(path.resolve(dir, 'app.html')).href);

const answer = (call) => ({ do: 'answer', call }); const fail = (call) => ({ do: 'fail', call });
const click = (name) => ({ do: 'click', control: `button:${name}` }); const time = { do: 'time' };
const A = [answer('getProjects'), answer('getArchivedProjects'), click('Restore'), answer('restoreProject'), fail('getProjects'), answer('getArchivedProjects'), time, click('Restore'), answer('restoreProject'), answer('getArchivedProjects')];
const B = [...A, fail('getProjects'), time, click('Try again')];

let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };
const [a, b] = [await visit('usual', A), await visit('usual', B)];
const [a2, b2] = [await visit('usual', [...A, answer('getProjects')]), await visit('usual', [...B, answer('getProjects')])];
for (const [name, c] of Object.entries({ a, b, a2, b2 })) if (c.error) say(false, `${name}: ${c.error}`);
const restored = (c) => !!c.screen?.includes('Project restored');
say(a.screen === b.screen && JSON.stringify(a.waiting) === JSON.stringify(b.waiting), `both show the same and wait for the same: ${a.waiting}`);
say(restored(a2) && !restored(b2), `the list loads: "Project restored" is ${restored(a2) ? '' : 'not '}said after A, and ${restored(b2) ? '' : 'not '}after B`);
say(a.key !== b.key, `the checker ${a.key === b.key ? 'takes them for one' : 'tells them apart'}`);
await browser.close(); process.exitCode = wrong ? 1 : 0;
