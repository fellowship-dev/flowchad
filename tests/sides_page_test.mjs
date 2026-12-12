// sides_page_test.mjs — two builds of a very small app, held against each other in a
// real browser, and the page that shows them side by side.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/sides_page_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve } from '../.flowchad/skills/flow-mock/scripts/photograph.mjs';
import { app, openClosed, pick, side } from '../.flowchad/skills/flow-mock/scripts/photograph-sides.mjs';

const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('playwright');
const here = path.dirname(fileURLToPath(import.meta.url)); const scripts = path.join(here, '../.flowchad/skills/flow-mock/scripts');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sides-page-'));
let failures = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const put = (f, text) => { const to = path.join(tmp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); return to; };

// A list that loads or fails, and a form with a message that goes when its field is
// left. The proposal offers Try again, keeps the press, and has no Help any more.
const runtime = fs.readFileSync(path.join(scripts, '../runtime/mock.js'), 'utf8').replace(/^export /gm, '');
const tiny = (after) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><h1>App</h1><div id="root"></div><script>${runtime}
const mock = installMock({ reads: { load: () => ['An item'] }, writes: {}, data: () => null, scenarios: { usual() {} }, onPage: () => true, regions: { f: {
  'f.loading': (see) => see.sees('#root', 'Wait'), 'f.shown': (see) => see.sees('li'), 'f.failed': (see) => see.sees('#root', 'Broken'), 'f.form': (see) => see.sees('input'), 'f.help': (see) => see.sees('#root', 'Call us') } } });
const root = document.querySelector('#root'); const on = (id, fn) => document.getElementById(id)?.addEventListener('click', fn);
const load = () => { root.innerHTML = '<p>Wait</p>'; mock.call('load').then(shown, () => { root.innerHTML = '<p>Broken</p>${after ? '<button id="again">Try again</button>' : ''}'; on('again', load); }); };
const shown = () => { root.innerHTML = '<ul><li>An item</li></ul><button id="new">New</button>${after ? '' : '<button id="help">Help</button>'}'; on('new', form); on('help', () => { root.innerHTML = '<p>Call us</p>'; }); };
const form = () => { root.innerHTML = '<input aria-label="Name"><p style="height:120px;margin:0">Taken</p><button id="send">Send</button>'; const i = root.querySelector('input'); i.focus(); i.onblur = () => root.querySelector('p')?.remove(); ${after ? "document.getElementById('send').onmousedown = (e) => e.preventDefault();" : ''} on('send', shown); };
load(); mock.start();
</script></body>`;
for (const [dir, after] of [['b', false], ['a', true]]) { put(`${dir}/app.html`, tiny(after)); put(`${dir}/NOTICES.txt`, 'none'); }
const ORDER = ['loading', 'shown', 'failed', 'form', 'help'];
put('flows/f.md', `# F\n\n\`\`\`mermaid\nstateDiagram-v2\n${ORDER.map((s) => `    state "f.${s}<br/>The ${s}" as ${s}`).join('\n')}\n    [*] --> loading\n    loading --> shown : answers\n    loading --> failed : fails\n    shown --> form : New\n    shown --> help : Help\n\`\`\`\n`);
put('plan.mjs', 'export const title = "Tiny"; export const intro = ""; export const left = "Gone."; export const source = "S"; export const search = "Tiny"; export const calls = { load: "load the list" };');
const answer = { do: 'answer', call: 'load' }; const way = (...steps) => ({ scenario: 'usual', steps });
put('report.json', JSON.stringify({ paths: { 'f.loading': way(), 'f.shown': way(answer), 'f.failed': way({ do: 'fail', call: 'load' }), 'f.form': way(answer, { do: 'click', control: 'button:New' }), 'f.help': way(answer, { do: 'click', control: 'button:Help' }) } }));
const run = (script, ...args) => spawnSync(process.execPath, [path.join(scripts, script), ...args], { cwd: tmp, encoding: 'utf8', env: process.env });
const ALL = ['--before', 'b', '--after', 'a', '--flows', 'flows', '--plan', 'plan.mjs', '--report', 'report.json'];
const measured = run('sides.mjs', ...ALL, '--out', 'found'); const found = measured.status === 2 ? null : JSON.parse(fs.readFileSync(path.join(tmp, 'found/sides.json'), 'utf8')).states;

console.log(measured.stdout);
await test('what differs is read off the two pages', () => {
  assert.equal(measured.status, 1, measured.stdout + measured.stderr); // Help is gone from the proposal
  assert.deepEqual(Object.values(found).map((s) => s.verdict), ['same', 'differs', 'differs', 'differs', 'unknown']);
  assert.match(found['f.failed'].says, /Only the proposal shows “Try again”/); assert.match(found['f.form'].says, /first press on “Send” is lost, in the proposal it works.*look the same until then/);
  assert.match(found['f.help'].says, /The proposal could not be brought to this state.*Help/);
});
const made = run('page.mjs', ...ALL, '--sides', 'found/sides.json', '--out', 'out'); assert.equal(made.status, 0, made.stderr);
await test('every state is picked in a closed frame, on a phone and on a desktop', () => { const r = run('photograph-sides.mjs', '--page', 'out', '--out', 'pictures'); assert.equal(r.status, 0, r.stdout + r.stderr); });

const browser = await chromium.launch(); const { url, close } = await serve(path.join(tmp, 'out'));
const chip = (host) => host.locator('#what .chip').innerText(); const lit = (host, key) => side(host, key).getAttribute('data-states');
await test('on a desktop either side can be used, and the other stays where it is', async () => {
  const { page, host } = await openClosed(browser, url, { width: 1200, height: 800 });
  assert.equal(await host.locator('h1 + p').textContent(), '3 of 5 states differ, 1 could not be reached on both sides.');
  await pick(host, 'f.failed'); assert.equal(await chip(host), 'Differs'); await app(host, 'after').getByRole('button', { name: 'Try again' }).click();
  await host.waitForFunction(() => document.querySelector('[data-side=after]').dataset.states === 'f.shown'); assert.equal(await lit(host, 'before'), 'f.failed');
  assert.equal(await side(host, 'after').locator('h2 span').innerText(), 'now: The shown');
  await pick(host, 'f.help'); assert.equal(await chip(host), 'Not reached'); assert.match(await side(host, 'after').locator('.say.bad').innerText(), /could not be reached/);
  await pick(host, 'f.loading'); assert.equal(await chip(host), 'Same'); await side(host, 'before').getByRole('button', { name: 'Fail' }).click();
  await host.waitForFunction(() => document.querySelector('[data-side=before]').dataset.states === 'f.failed'); assert.equal(await lit(host, 'after'), 'f.loading');
  await host.locator('#next').click(); assert.equal(await host.locator('#what b').innerText(), 'The shown'); await page.context().close();
});
await test('from 360 to 600 pixels one side is in sight at a time, at its full size', async () => {
  for (const width of [360, 600]) {
    const { page, host } = await openClosed(browser, url, { width, height: 740 }); await pick(host, 'f.failed');
    for (const key of ['before', 'after']) { await host.locator(`[data-show=${key}]`).tap(); assert.equal(await host.locator(`[data-side=${key === 'before' ? 'after' : 'before'}]`).evaluate((x) => x.inert), true); assert.equal(Math.round((await side(host, key).locator('iframe').boundingBox()).width), width); }
    await app(host, 'after').getByRole('button', { name: 'Try again' }).tap(); await host.waitForFunction(() => document.querySelector('[data-side=after]').dataset.states === 'f.shown'); await page.context().close();
  }
});
await test('it opens from disk on the state its address names', async () => {
  const page = await browser.newPage(); await page.goto(`file://${tmp}/out/index.html#f-form`); await page.waitForFunction(() => document.body.dataset.busy === 'no');
  for (const key of ['before', 'after']) assert.equal(await page.locator(`[data-side=${key}]`).getAttribute('data-states'), 'f.form');
});
close(); await browser.close();

console.log(failures ? `\n${failures} sides page test(s) failed` : '\nall sides page tests passed');
process.exitCode = failures ? 1 : 0;
