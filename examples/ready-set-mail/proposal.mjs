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
const FAILED = 'Internal server error';
const DIFFER = ['delete.checking', 'delete.unchecked', 'delete.typed_checking', 'delete.typed_unchecked', 'invite.not_copied'].sort();

if (!given('sides') || !given('page')) { process.stderr.write('usage: proposal.mjs --sides <sides.json> --page <folder>\n'); process.exit(2); }
let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };
const { states } = JSON.parse(fs.readFileSync(given('sides'), 'utf8')); const of = (v) => Object.keys(states).filter((id) => states[id].verdict === v).sort();
say(!of('unknown').length, `both pages were brought to every state, and nothing there was left uncompared: ${of('unknown').join(', ') || `all ${Object.keys(states).length}`}`);
const differ = Object.keys(states).filter((id) => states[id].verdict === 'differs' || states[id].apart).sort();
say(JSON.stringify(differ) === JSON.stringify(DIFFER), `what differs is what was meant to: ${differ.join(', ') || 'nothing'}`);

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
    if (words === FAILED) say(!/Talk to Max|Still failing|Could not load/.test(await dialog('after').innerText()), `${size}, ${id}: and nothing more than that, with Try again`);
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
  const COPIED = 'Invite link copied'; const REFUSED = 'Could not copy'; const button = (key, name) => app(host, key).getByRole('button', { name, exact: true });
  const message = (key) => app(host, key).locator('[aria-label^=Notifications] li').last(); const link = app(host, 'after').getByTestId('invite-link');
  // from the link on, with a real press on each side
  for (const [id, key] of [['invite.not_copied', 'before'], ['invite.copied', 'before'], ['invite.copied', 'after']]) {
    await pick(host, id); await show(key); const who = `${size}, ${id}: ${key === 'before' ? 'today' : 'in the proposal'}`;
    say((await message(key).innerText()).includes(COPIED), `${who} it says "${COPIED}"`);
    await use(button(key, 'Dismiss').last()); say(await comes(key, 'invite.link'), `${who}, once dismissed, the link is still there`);
    await use(button(key, 'Copy')); say(await comes(key, id) && (await message(key).innerText()).includes(COPIED), `${who} a press on Copy says it again`);
  }
  await pick(host, 'invite.not_copied'); await show('after');
  // the person is told to select the link: all of it has to be in sight, with nothing over it, and the words too
  const inSight = (el) => el.evaluate((x) => {
    // line by line of its text: the rounded corners of a box are not part of it
    const text = document.createRange(); text.selectNodeContents(x); const lines = [...text.getClientRects()];
    return lines.length > 0 && lines.every((r) => r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth
      && [0.1, 0.5, 0.9].every((h) => [0.01, 0.25, 0.5, 0.75, 0.99].every((w) => x.contains(document.elementFromPoint(r.left + r.width * w, r.top + r.height * h)))));
  });
  const seen = async (when) => {
    say(await inSight(app(host, 'after').getByText(REFUSED)), `${size}, invite.not_copied: in the proposal${when}, it says "${REFUSED}" in sight`);
    say(await inSight(link), `${size}, invite.not_copied: in the proposal${when}, the whole link is in sight and nothing covers it`);
  };
  await seen(''); await use(button('after', 'Copy')); await page.waitForTimeout(400); await seen(' after another press on Copy');
  await link.click({ clickCount: 3 });
  say(await link.evaluate((x) => getSelection().toString().trim() === x.textContent.trim()), `${size}, invite.not_copied: in the proposal, the link can be selected, all of it and no more`);
  await page.context().close();
}
close(); await browser.close(); if (wrong) process.exitCode = 1;
