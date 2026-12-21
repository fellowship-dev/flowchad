// chart_diff_page_test.mjs — the chart diff's diagram, drawn by Mermaid 11 in a real browser
// as GitHub draws a ```mermaid block in a comment: it parses, an added state is green, a
// changed one amber, a removed one red and dashed, and a removed transition keeps its mark.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules (playwright and mermaid@11) node tests/chart_diff_page_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { diagram, diffFlows, readSide } from '../.flowchad/skills/flow-diff/scripts/chart-diff.mjs';
import { writeSides } from './chart_diff_fixture.mjs';

const dir = process.env.PLAYWRIGHT_DIR || process.cwd();
const req = createRequire(path.join(dir, 'noop.js'));
const { chromium } = req('playwright');
const mermaid = path.join(path.dirname(req.resolve('mermaid/package.json')), 'dist/mermaid.min.js');
let failures = 0; const test = async (name, fn) => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

const sides = writeSides(fs.mkdtempSync(path.join(os.tmpdir(), 'chart-diff-page-')));
const flows = diffFlows(readSide(sides.before), readSide(sides.after));
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
await page.addScriptTag({ path: mermaid });
await page.evaluate(() => window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' }));

// The fill and dash of the shape of the state whose words start with `words`.
const draw = (src) => page.evaluate(async (text) => {
  const { svg } = await window.mermaid.render(`d${Math.random().toString(36).slice(2)}`, text);
  document.body.innerHTML = svg;
  const nodes = [...document.querySelectorAll('g.node')].map((g) => {
    const shape = g.querySelector('rect, path, polygon');
    const style = shape ? getComputedStyle(shape) : null;
    return { text: g.textContent.trim(), fill: style?.fill || '', dash: style?.strokeDasharray || '' };
  });
  return { nodes, labels: [...document.querySelectorAll('.edgeLabel')].map((e) => e.textContent.trim()).filter(Boolean), error: !!document.querySelector('.error-icon') };
}, src);

await test('the Pony-like door: added green, changed amber, removed transitions marked', async () => {
  const got = await draw(diagram(flows.find((f) => f.id === 'door')));
  assert.equal(got.error, false);
  const node = (start) => got.nodes.find((n) => n.text.startsWith(start)) || assert.fail(`no state "${start}" in ${JSON.stringify(got.nodes.map((n) => n.text))}`);
  assert.equal(node('+ door.checking').fill, 'rgb(218, 251, 225)');
  assert.equal(node('~ door.key').fill, 'rgb(255, 248, 197)');
  assert.notEqual(node('door.invitation').fill, 'rgb(218, 251, 225)');
  assert.ok(got.labels.includes('− Use a key instead'), JSON.stringify(got.labels));
  assert.ok(got.labels.some((l) => l.startsWith('~ open the address')), JSON.stringify(got.labels));
});

await test('a removed flow is red and dashed', async () => {
  const got = await draw(diagram(flows.find((f) => f.id === 'help')));
  const gone = got.nodes.find((n) => n.text.startsWith('− help.page'));
  assert.ok(gone, JSON.stringify(got.nodes));
  assert.equal(gone.fill, 'rgb(255, 235, 233)');
  assert.notEqual(gone.dash, 'none'); assert.ok(gone.dash, 'dashed');
});

await test('a renamed state is amber and says what it was', async () => {
  const got = await draw(diagram(flows.find((f) => f.id === 'rooms')));
  const lobby = got.nodes.find((n) => n.text.startsWith('~ rooms.lobby'));
  assert.ok(lobby, JSON.stringify(got.nodes)); assert.equal(lobby.fill, 'rgb(255, 248, 197)'); assert.match(lobby.text, /was rooms\.list/);
});

await browser.close();
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
