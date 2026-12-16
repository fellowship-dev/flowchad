#!/usr/bin/env node
// proposal.mjs — a small change to The Prancing Pony's chat page (proposal.patch) for
// answers that did not come and that the page keeps to itself, and the proof, by hand
// on the finished page, that the faults are there today and gone with the change.
//
//   git -C <checkout> apply proposal.patch, then build.mjs again into another folder
//   sides.mjs and page.mjs --plan plan.mjs --report found.json …
//   PLAYWRIGHT_DIR=… node proposal.mjs --sides <sides.json> --page <folder>
//
// Exits 0 when all of it holds, with a real mouse and finger, and when every state
// that was not meant to change is the same.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SIZES, serve } from '../../.flowchad/skills/flow-mock/scripts/photograph.mjs';
import { app, openClosed, pick, side } from '../../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';

// `change.loading` looks the same: there it is what comes of Room note that differs
const DIFFER = ['change.failed', 'change.loading', 'change.sheet_failed', 'change.sheet_loading', 'change.wiped', 'earlier.failed', 'note.failed'];
const given = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
if (!given('sides') || !given('page')) { process.stderr.write('usage: proposal.mjs --sides <sides.json> --page <folder>\n'); process.exit(2); }

let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };
const { states } = JSON.parse(fs.readFileSync(given('sides'), 'utf8')); const of = (v) => Object.keys(states).filter((id) => states[id].verdict === v).sort();
say(!of('unknown').length, `both pages were brought to every state: ${of('unknown').join(', ') || `all ${Object.keys(states).length}`}`);
const differ = Object.keys(states).filter((id) => states[id].verdict === 'differs' || states[id].apart).sort();
say(JSON.stringify(differ) === JSON.stringify(DIFFER), `what differs is what was meant to: ${differ.join(', ') || 'nothing'}`);

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const browser = await chromium.launch(); const { url, close } = await serve(path.resolve(given('page')));
for (const [size, viewport] of Object.entries(SIZES)) {
  const { page, host, bad, narrow } = await openClosed(browser, url, viewport);
  const show = async (key) => { if (narrow) await host.locator(`[data-show=${key}]`).tap(); };
  const press = async (key, name) => { const el = app(host, key).getByRole('button', { name, exact: true }); await show(key); if (narrow) await el.tap({ timeout: 5000 }); else await el.click({ delay: 50, timeout: 5000 }); };
  const comes = (key, id) => host.waitForFunction(([k, i]) => document.querySelector(`[data-side=${k}]`).dataset.states.split(' ').includes(i), [key, id], { timeout: 8000 }).then(() => true, () => false);
  const inn = (key) => app(host, key).locator('body').evaluate(() => { const { note, sent } = globalThis.flowMock.config.data(); return { note: note.note, sent }; });
  const has = (key, text) => app(host, key).locator('body').evaluate((b, t) => b.innerText.includes(t), text);
  const field = (key) => app(host, key).locator('#sheet input.field'); const button = (key, name) => app(host, key).locator('#sheet').getByRole('button', { name, exact: true });
  const CLEARS = '📌 clears the room note'; const FAILED = "The room's note could not be loaded";

  // ---------- the loss ----------
  for (const id of ['change.sheet_failed', 'change.sheet_loading']) {
    await pick(host, id); const was = (await inn('before')).note;
    say(was.length > 100 && await field('before').inputValue() === '' && !(await has('before', 'could not')), `${size}, ${id}: the room has a note, and today the field is empty without a word`);
    await press('before', 'Save'); await comes('before', 'change.wiped'); const now = await inn('before');
    say(JSON.stringify(now) === JSON.stringify({ note: '', sent: [''] }), `${size}, ${id}: today, a press on Save sends the empty note, and the room's note is gone: ${JSON.stringify(now)}`);
    say(await has('before', CLEARS), `${size}, ${id}: today, everyone reads that the note was cleared`);
    say(await field('after').count() === 0 && await button('after', 'Save').count() === 0, `${size}, ${id}: the proposal offers no field and no Save`);
    const kept = await inn('after'); say(kept.note === was && !kept.sent.length, `${size}, ${id}: what is done on one side stays on that side`);
  }
  await pick(host, 'change.sheet_failed'); const { note } = await inn('after');
  say(await has('after', 'so it cannot be changed yet'), `${size}: the proposal says why the note cannot be changed`);
  await press('after', 'Try again');
  say(await comes('after', 'change.editing') && await field('after').inputValue() === note, `${size}: Try again brings the note into the field`);
  await field('after').fill('Release 4.2 moved to Friday.'); await press('after', 'Save');
  say(await comes('after', 'change.saved') && (await inn('after')).note === 'Release 4.2 moved to Friday.', `${size}: and then it can be changed`);
  await pick(host, 'change.wiped');
  say(await has('before', CLEARS) && !(await inn('before')).note, `${size}: Room note and Save in a hurry clear the note today`);
  say((await inn('after')).note === note && !(await has('after', CLEARS)), `${size}: in the proposal the same two presses change nothing`);

  // ---------- a reader, and the earlier lines ----------
  await pick(host, 'note.failed');
  say(!(await app(host, 'before').locator('#roomNote').isVisible()) && !(await has('before', FAILED)), `${size}: today, a reader is not told that the note did not load`);
  say(await has('after', FAILED), `${size}: the proposal says it`);
  await press('after', `${FAILED}. Try again`); say(await comes('after', 'note.shown'), `${size}: a press on it brings the note`);
  await pick(host, 'earlier.failed'); const LINES = 'Earlier lines could not be loaded.';
  say(!(await has('before', LINES)) && await has('after', LINES), `${size}: earlier lines that did not load are passed over today, and mentioned in the proposal`);
  await press('after', 'Load earlier lines'); say(await comes('after', 'earlier.shown') && !(await has('after', LINES)), `${size}: the button beside it brings them, and the words go`);
  for (const text of bad) say(false, `${size}: ${text}`);
  await page.context().close();
}
close(); await browser.close(); if (wrong) process.exitCode = 1;
