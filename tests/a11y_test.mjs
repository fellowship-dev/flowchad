// a11y_test.mjs — flow-walk/scripts/a11y.mjs in a real browser.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/a11y_test.mjs
//
// Needs Playwright and a browser, like tests/guard_test.mjs, and starts it the
// way a walk does (browser.mjs startBrowser). Walks tiny
// fixture pages with known violations through the pinned checker, at two
// widths as flow-walk does, and checks what the step records and what the
// gate makes of it. One local server serves a page with a strict
// Content-Security-Policy; nothing else touches the network.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPage, mergeAudits } from '../.flowchad/skills/flow-walk/scripts/a11y.mjs';
import { installGuard } from '../.flowchad/skills/flow-walk/scripts/guard.mjs';
import { startBrowser, findBrowser } from '../.flowchad/skills/flow-walk/scripts/browser.mjs';
import { evaluate, loadRules } from '../.flowchad/skills/flow-gate/scripts/gate.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.stack || e.message).split('\n').slice(0, 4).join('\n     ')}`); }
};

// Known violations: an image without alt text, an icon button and an input
// with no accessible name (all critical); pale text, a missing lang and a
// missing title (serious).
const BROKEN = `<!doctype html><html><head></head><body><main>
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="10" height="10">
  <p class="hint" style="color:#c8c8c8;background:#fff">Pale help text nobody can read</p>
  <input id="email" type="text">
  <button id="pay"><svg aria-hidden="true" width="10" height="10"></svg></button>
</main></body></html>`;
const CLEAN = `<!doctype html><html lang="en"><head><title>Sign in</title></head><body><main>
  <h1>Sign in</h1><label>Email <input id="email" type="email"></label><button>Continue</button>
</main></body></html>`;

const byId = (a) => Object.fromEntries(a.violations.map((v) => [v.id, v]));
async function walkWidths(page, widths = [1440, 375]) {
  const per = {};
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: w < 768 ? 812 : 900 });
    per[w] = await auditPage(page);
  }
  return mergeAudits(per);
}

const server = http.createServer((req, res) => {
  // no inline script, no eval: an injected <script> or eval would be refused
  res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'; script-src 'none'; img-src data:" });
  res.end(BROKEN);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// The browser a walk gets: startBrowser() in flow-walk Step 0 (browser.mjs).
const found = findBrowser();
console.log(`browser: ${found ? `${found.source} ${found.name || ''}`.trim() : 'none found'}`);
const { browser, attachedOverCDP } = await startBrowser({ headless: true });
assert.equal(attachedOverCDP, false);
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
const guard = await installGuard(context, { [`127.0.0.1:${port}`]: 'local-copy' });
const page = await context.newPage();

await test('known violations are recorded with id, impact, count, targets and help link', async () => {
  await page.setContent(BROKEN);
  const { accessibility: a, measures } = await walkWidths(page);
  const v = byId(a);
  for (const id of ['image-alt', 'button-name', 'label']) assert.equal(v[id]?.impact, 'critical', `${id} critical`);
  for (const id of ['color-contrast', 'html-has-lang', 'document-title']) assert.equal(v[id]?.impact, 'serious', `${id} serious`);
  assert.deepEqual(v['button-name'].count, { 1440: 1, 375: 1 });
  assert.deepEqual(v['button-name'].targets, ['#pay']);
  assert.deepEqual(v.label.targets, ['#email']);
  assert.deepEqual(v['color-contrast'].targets, ['p']); // the shortest unique selector
  assert.match(v['image-alt'].help_url, /^https:\/\/dequeuniversity\.com\/rules\/axe\/4\.14\/image-alt$/);
  assert.ok(v['image-alt'].help.length > 0);
  assert.deepEqual(measures.access_critical, { 1440: 3, 375: 3 });
  assert.ok(measures.access_serious[375] >= 3, JSON.stringify(measures.access_serious));
  assert.equal(a.checker, 'axe-core 4.14.1');
  assert.equal(a.violations[0].impact, 'critical', 'critical first');
});

await test('evidence carries no page text or HTML', async () => {
  await page.setContent(BROKEN);
  const s = JSON.stringify(await walkWidths(page));
  assert.ok(!s.includes('nobody can read') && !s.includes('<button') && !s.includes('failureSummary'), s.slice(0, 300));
});

await test('the same page gives the same evidence twice', async () => {
  await page.setContent(BROKEN);
  const one = await walkWidths(page);
  await page.setContent(BROKEN);
  assert.deepEqual(await walkWidths(page), one);
});

await test('a clean page records zero critical and serious at every width', async () => {
  await page.setContent(CLEAN);
  const { accessibility: a, measures } = await walkWidths(page);
  assert.deepEqual(measures, { access_critical: { 1440: 0, 375: 0 }, access_serious: { 1440: 0, 375: 0 } });
  assert.deepEqual(a.violations, [], JSON.stringify(a.violations));
});

await test('a page whose Content-Security-Policy forbids scripts and eval is still checked', async () => {
  await page.goto(`http://127.0.0.1:${port}/`);
  const { accessibility: a, measures } = await walkWidths(page, [1440]);
  assert.equal(a.errors, undefined, JSON.stringify(a.errors));
  assert.equal(measures.access_critical[1440], 3);
});

await test('the check sends nothing over the network and the guard sees no writes', async () => {
  const log = guard.take();
  assert.deepEqual(log.blocked_writes, []);
  assert.deepEqual(log.failed_requests, []);
});

await test('a violating child frame is reported with its frame, never counted, and does not block', async () => {
  await page.setContent(`${CLEAN.replace('</main>', '<iframe title="embed" srcdoc="<html lang=en><title>e</title><img src=x.gif><button></button>"></iframe></main>')}`);
  const { accessibility: a, measures } = await walkWidths(page);
  const img = a.violations.find((v) => v.id === 'image-alt');
  assert.ok(img && img.frame && img.impact === 'critical', JSON.stringify(a.violations));
  assert.deepEqual(measures, { access_critical: { 1440: 0, 375: 0 }, access_serious: { 1440: 0, 375: 0 } });
  assert.ok(a.violations.every((v) => v.frame), 'only the frame has violations');
});

await test('accessibility.exclude selectors are left out of the check', async () => {
  await page.setContent(BROKEN);
  const per = {};
  for (const w of [1440, 375]) {
    await page.setViewportSize({ width: w, height: 900 });
    per[w] = await auditPage(page, { exclude: ['#pay', 'img', '#email'] });
  }
  const { accessibility: a, measures } = mergeAudits(per);
  assert.deepEqual(measures.access_critical, { 1440: 0, 375: 0 }, JSON.stringify(a.violations));
  assert.deepEqual(a.excluded, ['#email', '#pay', 'img']);
  // the rest of the page is still checked: the document-level serious ones remain
  assert.ok(measures.access_serious[1440] > 0 && a.violations.some((v) => v.id === 'html-has-lang'), JSON.stringify(a.violations.map((v) => v.id)));
});

await test('a page the checker cannot run on records no counts, never zero', async () => {
  const dead = await context.newPage();
  await dead.close();
  const per = { 1440: await auditPage(dead) };
  assert.ok(per[1440].error, 'error recorded');
  const { measures, accessibility } = mergeAudits(per);
  assert.deepEqual(measures, {});
  assert.ok(accessibility.errors[1440]);
});

await test('the gate fails a walk whose own page has a critical violation and passes one whose only violations are in a child frame', async () => {
  const rules = loadRules([path.join(ROOT, '.flowchad/skills/flow-walk/rules')]);
  const blockers = [...rules.values()].filter((r) => r.severity === 'blocker' && !r.retired && r.applies.some((x) => x === 'step' || x === 'flow') && r.id !== 'ACC-01');
  const step = async (index, html, extra = {}) => {
    await page.setContent(html);
    const { measures, accessibility } = await walkWidths(page);
    return {
      index, action: 'navigate', status: 'pass', screen: `/s${index}`, accessibility,
      measures: {
        words: 10, decisions: 0, fields: 0, clicks: 1, non_task_elements: 0,
        scroll_before_primary_vh: { 1440: 0, 375: 0 }, horizontal_overflow_px: { 1440: 0, 375: 0 },
        wait_ms: 0, wait_feedback: false, dead_end: false, revisit: false, ...measures,
      },
      ...extra,
    };
  };
  const walk = (steps) => ({
    flow: 'signs-in', name: 'Signs in', kind: 'screens', value_moment: 'Signed in',
    timestamp: new Date(Date.now() - 60000).toISOString(), config: { url: 'https://www.example.com' },
    goal_reached: true, steps, rule_results: blockers.map((r) => ({ id: r.id, result: 'pass' })),
  });
  const FRAMED = CLEAN.replace('</main>', '<iframe title="pay" srcdoc="<html lang=en><title>p</title><button></button>"></iframe></main>');
  const clean = evaluate(walk([await step(1, FRAMED), await step(2, CLEAN, { first_value: true })]), rules, { target: 'https://www.example.com' });
  assert.equal(clean.status, 'PASS', clean.reasons.join('; '));
  assert.deepEqual(clean.not_evaluated, []);
  const broken = evaluate(walk([await step(1, CLEAN), await step(2, BROKEN, { first_value: true })]), rules, { target: 'https://www.example.com' });
  assert.equal(broken.status, 'FAIL');
  const f = broken.failed_blockers.find((b) => b.id === 'ACC-01');
  assert.ok(f, broken.reasons.join('; '));
  assert.equal(f.evidence[0].step, 2);
  assert.ok(broken.rough_edges.some((e) => e.id === 'ACC-02'));
});

await browser.close();
server.close();
console.log(failures ? `\n${failures} accessibility test(s) failed` : '\nall accessibility tests passed');
process.exitCode = failures ? 1 : 0;
