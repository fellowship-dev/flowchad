#!/usr/bin/env node
// proposal.mjs — a small change to OpenSEO's Projects page for two faults the check
// found (proposal.patch), and the proof that it mends them and nothing else. The
// page with the change is shown beside the page as it is today.
//
//   git -C <checkout> apply proposal.patch, then build.mjs again into another folder
//   sides.mjs and page.mjs --plan proposal.mjs …
//   PLAYWRIGHT_DIR=… node proposal.mjs --sides <sides.json> --page <folder>
//
// The last one exits 0 when the two faults are there today and gone in the proposal,
// under a real mouse and finger, and when no other state reads differently.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isCommand } from '../../.flowchad/skills/flow-walk/scripts/flowmap.mjs';
import { PRESSED_AT, SIZES, serve } from '../../.flowchad/skills/flow-mock/scripts/photograph.mjs';
import { app, openClosed, pick, side } from '../../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';

export * from './plan.mjs';
export const title = "OpenSEO's Projects page, today and proposed";
export const search = "OpenSEO's Projects page twice, side by side: as it works today and with a proposed fix for two faults, both made from its own components around a made-up server. Pick any of its 24 states and both sides go to it; click in either. On a phone, switch between Today and Proposed. The list marks the states that differ. It is not OpenSEO's own site.";

// A refused website is the second fault again: its message goes the same way, and where
// the dialog has to scroll, the press is lost too.
const REFUSED = ['create.name_refused', 'create.domain_refused'];
const DIFFER = ['archived.failed', 'archived.outdated', ...REFUSED].sort();

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  if (!given('sides') || !given('page')) { process.stderr.write('usage: proposal.mjs --sides <sides.json> --page <folder>\n'); process.exitCode = 2; return; }
  let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };
  const { states } = JSON.parse(fs.readFileSync(given('sides'), 'utf8')); const of = (v) => Object.keys(states).filter((id) => states[id].verdict === v).sort();
  say(!of('unknown').length, `both pages were brought to every state, and nothing there was left uncompared: ${of('unknown').join(', ') || `all ${Object.keys(states).length}`}`);
  // one that was still changing, as while a message is there for some seconds, can differ too
  const differ = Object.keys(states).filter((id) => states[id].verdict === 'differs' || states[id].apart).sort();
  say(JSON.stringify(differ) === JSON.stringify(DIFFER), `what differs is what was meant to: ${differ.join(', ') || 'nothing'}`);

  const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
  const browser = await chromium.launch(); const { url, close } = await serve(path.resolve(given('page')));
  for (const [size, viewport] of Object.entries(SIZES)) {
    const { page, host, narrow } = await openClosed(browser, url, viewport);
    const show = async (key) => { if (narrow) await host.locator(`[data-show=${key}]`).tap(); }; const use = (el) => (narrow ? el.tap() : el.click({ delay: 50 }));
    const comes = (key, id) => host.waitForFunction(([k, i]) => document.querySelector(`[data-side=${k}]`).dataset.states.split(' ').includes(i), [key, id], { timeout: 8000 }).then(() => true, () => false);
    const alert = (key) => app(host, key).locator('section [data-slot=alert]');

    await pick(host, 'archived.failed');
    say(await alert('before').count() === 0, `${size}: today, archived projects that did not load are not mentioned`);
    say((await alert('after').innerText().catch(() => '')).includes('Something went wrong'), `${size}: the proposal says that they did not load`);
    await show('after'); await use(alert('after').getByRole('button', { name: 'Try again' }));
    say(await comes('after', 'archived.shown'), `${size}: Try again brings them`);
    say((await side(host, 'before').getAttribute('data-states')).includes('archived.failed'), `${size}: what is done on one side stays on that side`);

    for (const id of REFUSED) for (const button of ['Cancel', 'Create project']) {
      await pick(host, id); const works = {};
      // Whether a press is lost hangs on the app's height, and that on how much the page
      // says of the state: it is tried by hand at the height it was measured at.
      if (narrow) {
        const height = () => side(host, 'before').locator('iframe').evaluate((x) => x.clientHeight); const was = page.viewportSize();
        await page.setViewportSize({ ...was, height: was.height + PRESSED_AT.phone.height - await height() }); await pick(host, id);
        if (await height() !== PRESSED_AT.phone.height) throw new Error(`the app is ${await height()} pixels high, not ${PRESSED_AT.phone.height}`);
      }
      const to = button === 'Cancel' ? 'create.closed' : 'create.saving';
      // the message goes for a moment also when the press works: only where it leads tells
      for (const key of ['before', 'after']) { await show(key); await use(app(host, key).getByRole('button', { name: button, exact: true })); works[key] = await comes(key, to); }
      // what the page says of a press is what a hand finds on it
      const lost = states[id].looks[size].before.presses[`button:${button}`] === 'lost';
      say(works.before !== lost, `${size}, ${id}: today, the first press on ${button} ${works.before ? 'works' : 'only takes the message away'}, and the page ${works.before !== lost ? 'says so' : 'says otherwise'}`);
      if (!narrow && id === 'create.name_refused') say(lost, `${size}: today's press on ${button} is lost`);
      say(works.after, `${size}, ${id}: in the proposal, the first press on ${button} does its work`);
    }
    // The change is about a press with the mouse, and about nothing else.
    if (!narrow) for (const [what, id, act] of [
      ['Enter in Name', 'create.name_refused', async (key) => app(host, key).getByRole('textbox', { name: 'Name', exact: true }).press('Enter')],
      ['a press on Cancel that is let go elsewhere', 'create.open', async (key) => {
        const middle = async (el) => { const b = await el.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
        await page.mouse.move(...await middle(app(host, key).getByRole('button', { name: 'Cancel', exact: true }))); await page.mouse.down();
        await page.mouse.move(...await middle(app(host, key).getByRole('heading', { name: 'New project' }))); await page.mouse.up();
      }],
    ]) {
      await pick(host, 'create.name_refused'); const ends = {};
      for (const key of ['before', 'after']) { await act(key); await page.waitForTimeout(600); ends[key] = (await side(host, key).getAttribute('data-states')).split(' ').find((s) => s.startsWith('create.')); }
      say(ends.before === id && ends.after === id, `${size}: ${what} comes to ${ends.before} today and to ${ends.after} in the proposal`);
    }
    await page.context().close();
  }
  close(); await browser.close(); if (wrong) process.exitCode = 1;
}

if (isCommand(import.meta.url)) await main(process.argv.slice(2));
