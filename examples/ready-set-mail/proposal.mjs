#!/usr/bin/env node
// proposal.mjs — the proof that the change (proposal.patch) mends two faults and nothing
// else: today an account can be deleted before the dialog has said what goes with it,
// also when it never will; and an invite link is said to be copied when the browser
// refused.
//
//   PLAYWRIGHT_DIR=… node proposal.mjs --sides <sides.json> --page <folder>
//
// Exits 0 when both faults are there today and gone in the proposal, under a real mouse and
// finger, and when every other state is the same.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { given } from '../../.flowchad/skills/flow-mock/scripts/build.mjs';
import { SIZES, serve } from '../../.flowchad/skills/flow-mock/scripts/photograph.mjs';
import { app, openClosed, pick, side } from '../../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';

const CHECKING = 'Checking which workspaces and Cloudflare connections this affects';
const FAILED = 'Could not load what will be deleted';
const DIFFER = ['delete.checking', 'delete.unchecked', 'delete.typed_checking', 'delete.typed_unchecked', 'invite.not_copied'].sort();

if (!given('sides') || !given('page')) { process.stderr.write('usage: proposal.mjs --sides <sides.json> --page <folder>\n'); process.exit(2); }
let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };
const { states } = JSON.parse(fs.readFileSync(given('sides'), 'utf8')); const of = (v) => Object.keys(states).filter((id) => states[id].verdict === v).sort();
say(!of('unknown').length, `both pages were brought to every state, and nothing there was left uncompared: ${of('unknown').join(', ') || `all ${Object.keys(states).length}`}`);
say(JSON.stringify(of('differs')) === JSON.stringify(DIFFER), `what differs is what was meant to: ${of('differs').join(', ') || 'nothing'}`);

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const browser = await chromium.launch(); const { url, close } = await serve(path.resolve(given('page')));
for (const [size, viewport] of Object.entries(SIZES)) {
  const { page, host, narrow } = await openClosed(browser, url, viewport);
  const show = async (key) => { if (narrow) await host.locator(`[data-show=${key}]`).tap(); }; const use = (el) => (narrow ? el.tap() : el.click({ delay: 50 }));
  const comes = (key, id) => host.waitForFunction(([k, i]) => document.querySelector(`[data-side=${k}]`).dataset.states.split(' ').includes(i), [key, id], { timeout: 8000 }).then(() => true, () => false);
  const dialog = (key) => app(host, key).getByRole('dialog'); const remove = (key) => dialog(key).getByRole('button', { name: 'Delete my account' });

  for (const [id, words] of [['delete.typed_checking', CHECKING], ['delete.typed_unchecked', FAILED]]) {
    await pick(host, id);
    say(!(await dialog('before').innerText()).includes(words), `${size}, ${id}: today's dialog does not say so`);
    say((await dialog('after').innerText()).includes(words), `${size}, ${id}: the proposal says "${words}"`);
    say(await remove('after').isDisabled(), `${size}, ${id}: the proposal does not delete yet`);
    await show('before'); await use(remove('before'));
    say(await comes('before', 'delete.deleting'), `${size}, ${id}: today, one press deletes the account`);
    say((await side(host, 'after').getAttribute('data-states')).includes(id), `${size}, ${id}: what is done on one side stays on that side`);
    await show('after');
    await use(id === 'delete.typed_checking' ? side(host, 'after').getByRole('button', { name: 'Answer', exact: true }) : dialog('after').getByRole('button', { name: 'Try again' }));
    say(await comes('after', 'delete.typed'), `${size}, ${id}: in the proposal, ${id === 'delete.typed_checking' ? 'the answer' : 'Try again'} brings the list, with the email still typed`);
    await use(remove('after'));
    say(await comes('after', 'delete.deleted'), `${size}, ${id}: and then one press deletes the account`);
  }
  const told = (key) => app(host, key).locator('[aria-label^=Notifications] li').last().innerText(); const COPIED = 'Invite link copied'; const REFUSED = 'Could not copy';
  // from the link on, with a real press on each side
  for (const [id, today, proposed] of [['invite.not_copied', COPIED, REFUSED], ['invite.copied', COPIED, COPIED]]) {
    await pick(host, id);
    for (const [key, words] of [['before', today], ['after', proposed]]) {
      const text = await told(key); say(text.includes(words), `${size}, ${id}: ${key === 'before' ? 'today' : 'in the proposal'} it says "${words}"`);
      await show(key); await use(app(host, key).getByRole('button', { name: 'Dismiss' }).last()); say(await comes(key, 'invite.link'), `${size}, ${id}: and once dismissed, the link is still there`);
      await use(app(host, key).getByRole('button', { name: 'Copy', exact: true })); say(await comes(key, id) && (await told(key)).includes(words), `${size}, ${id}: and a press on Copy says it again`);
    }
  }
  await page.context().close();
}
close(); await browser.close(); if (wrong) process.exitCode = 1;
