// a11y.mjs — accessibility evidence for each walked state, from the one pinned
// copy of axe-core in ../vendor/axe-core (version and sha256 in its PIN file).
//
//   import { auditPage, mergeAudits } from './scripts/a11y.mjs';
//   const perWidth = {};
//   for (const width of viewports) {
//     await page.setViewportSize({ width, height: heightFor(width) });
//     await page.screenshot({ path: ... });
//     perWidth[width] = await auditPage(page, { exclude }); // config accessibility.exclude
//   }
//   const { measures, accessibility } = mergeAudits(perWidth);
//   Object.assign(stepResult.measures, measures); // access_critical, access_serious per width
//   stepResult.accessibility = accessibility;     // rule ids, impact, counts, targets, help links
//
// Only the page's own document counts toward access_critical/access_serious.
// Violations inside child frames (payment fields, captchas, chat widgets) are
// listed with their `frame` and reported, never counted: the product team
// cannot fix a third party's markup. `exclude` takes CSS selectors (the
// project's `accessibility.exclude` in .flowchad/config.yml) that are left
// out of the check in every frame.
//
// The same page and the same file give the same result: WCAG level A and AA
// rules only, violations sorted, no page text, no HTML. Reads only: no clicks,
// no scrolling, no network. Node built-ins only; the page is a Playwright page.
// The script is evaluated through the browser's debugging protocol, so a
// page's Content-Security-Policy does not stop it.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { redactText } from './guard.mjs';

const VENDOR = fileURLToPath(new URL('../vendor/axe-core/', import.meta.url));

// WCAG 2.0, 2.1 and 2.2 at levels A and AA. Best-practice rules are left out:
// they are not conformance requirements and are the noisiest part of the set.
export const RULESET = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
export const IMPACTS = ['critical', 'serious', 'moderate', 'minor'];
const MAX_TARGETS = 10; // selectors kept per rule; `count` has the full number
const MAX_SELECTOR = 200;

let cached = null;

// The pinned file, after checking it against PIN. Throws on any mismatch:
// a walk never injects a checker whose bytes it cannot vouch for.
export function loadAxe(dir = VENDOR) {
  if (cached && cached.dir === dir) return cached;
  const pin = Object.fromEntries(
    fs.readFileSync(`${dir}PIN`, 'utf8').split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]),
  );
  const source = fs.readFileSync(`${dir}${pin.file}`, 'utf8');
  const sha256 = crypto.createHash('sha256').update(source, 'utf8').digest('hex');
  if (sha256 !== pin.sha256) throw new Error(`${pin.file} does not match PIN: sha256 ${sha256}, expected ${pin.sha256}`);
  if (!source.startsWith(`/*! axe v${pin.version}`)) throw new Error(`${pin.file} lost its license header or is not version ${pin.version}`);
  cached = { dir, source, version: pin.version, sha256 };
  return cached;
}

const clean = (s) => redactText(String(s))
  .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
  .slice(0, MAX_SELECTOR);
const selector = (t) => clean(Array.isArray(t) ? t.join(' >>> ') : t); // shadow DOM paths come as arrays
const helpUrl = (u) => String(u || '').split(/[?#]/)[0];

// Runs inside one frame. Must stay self-contained (it is serialized).
async function runInFrame({ version, ruleset, exclude }) {
  if (!window.axe || window.axe.version !== version) return { error: 'checker not loaded' };
  const r = await window.axe.run(exclude.length ? { exclude } : document, {
    runOnly: { type: 'tag', values: ruleset },
    resultTypes: ['violations'],
    iframes: false,
    elementRef: false,
    ancestry: false,
    xpath: false,
  });
  return {
    violations: r.violations.map((v) => ({
      id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl,
      targets: v.nodes.map((n) => n.target),
    })),
  };
}

const loaded = (frame, version) => frame.evaluate((v) => !!window.axe && window.axe.version === v, version);

async function auditFrame(page, frame, axe, exclude) {
  if (!(await loaded(frame, axe.version))) {
    let failure = null;
    await frame.evaluate(axe.source).catch((e) => { failure = e; });
    // A page whose Content-Security-Policy forbids eval: in Chromium, the
    // debugging protocol's own evaluate is not subject to it (main frame only).
    if (!(await loaded(frame, axe.version)) && frame === page.mainFrame() && typeof page.context().newCDPSession === 'function') {
      const cdp = await page.context().newCDPSession(page);
      try { await cdp.send('Runtime.evaluate', { expression: axe.source }); } finally { await cdp.detach().catch(() => {}); }
    }
    if (!(await loaded(frame, axe.version))) throw failure || new Error('checker could not be loaded into the page');
  }
  const out = await frame.evaluate(runInFrame, { version: axe.version, ruleset: RULESET, exclude });
  if (out.error) throw new Error(out.error);
  return out.violations;
}

// One width of one step. The main frame must be checked or the result has
// `error` and no counts (the gate then treats the step as not measured, never
// as clean). A child frame that cannot be checked (closed, detached, refused)
// is listed in `frames_not_checked` and the rest still counts.
export async function auditPage(page, { dir, exclude = [] } = {}) {
  const axe = loadAxe(dir);
  const skip = [...new Set((Array.isArray(exclude) ? exclude : [exclude]).map(String).filter((x) => x.trim()))].sort();
  const result = { checker: `axe-core ${axe.version}`, ruleset: RULESET, ...(skip.length ? { excluded: skip } : {}), violations: [], frames_not_checked: [] };
  const main = page.mainFrame();
  const frames = [main, ...page.frames().filter((f) => f !== main)
    .map((f) => ({ f, where: clean(f.url()) }))
    .sort((a, b) => a.where.localeCompare(b.where))
    .map((x) => x.f)];
  for (const frame of frames) {
    const where = frame === main ? null : clean(frame.url()); // URLs redacted as in guard.mjs
    let found;
    try {
      found = await auditFrame(page, frame, axe, skip);
    } catch (e) {
      if (frame === main) return { checker: result.checker, ruleset: RULESET, ...(skip.length ? { excluded: skip } : {}), error: clean(e?.message || e) };
      result.frames_not_checked.push(where);
      continue;
    }
    for (const v of found) {
      const targets = v.targets.map(selector).sort();
      result.violations.push({
        id: v.id,
        impact: IMPACTS.includes(v.impact) ? v.impact : 'minor',
        count: targets.length,
        targets: targets.slice(0, MAX_TARGETS),
        help: v.help,
        help_url: helpUrl(v.helpUrl),
        ...(where ? { frame: where } : {}),
      });
    }
  }
  result.violations.sort(byImpactThenId);
  // the page's own document only; child frames are reported, not counted
  const own = result.violations.filter((v) => !v.frame);
  result.counts = Object.fromEntries(IMPACTS.map((i) => [i, own.filter((v) => v.impact === i).reduce((a, v) => a + v.count, 0)]));
  return result;
}

function byImpactThenId(a, b) {
  return IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact)
    || a.id.localeCompare(b.id)
    || String(a.frame || '').localeCompare(String(b.frame || ''));
}

// { "1440": audit, "375": audit } -> the step's accessibility evidence.
// measures: `access_critical` and `access_serious` per width, from the page's
// own document, only when every width was checked (a missing measure is "not
// measured", never zero).
// accessibility: one entry per rule (and frame), with its count at each width.
export function mergeAudits(perWidth) {
  const widths = Object.keys(perWidth);
  const audits = widths.map((w) => perWidth[w]);
  if (!widths.length) return { measures: {}, accessibility: null };
  const accessibility = { checker: audits[0].checker, ruleset: RULESET, ...(audits[0].excluded ? { excluded: audits[0].excluded } : {}), violations: [], frames_not_checked: [] };
  const errors = Object.fromEntries(widths.filter((w) => perWidth[w].error).map((w) => [w, perWidth[w].error]));
  if (Object.keys(errors).length) accessibility.errors = errors;
  const byKey = new Map();
  for (const w of widths) {
    for (const v of perWidth[w].violations || []) {
      const key = `${v.frame || ''}\n${v.id}`;
      if (!byKey.has(key)) byKey.set(key, { ...v, count: {}, targets: [] });
      const e = byKey.get(key);
      e.count[w] = v.count;
      e.targets = [...new Set([...e.targets, ...v.targets])].sort().slice(0, MAX_TARGETS);
    }
    for (const f of perWidth[w].frames_not_checked || []) {
      if (!accessibility.frames_not_checked.includes(f)) accessibility.frames_not_checked.push(f);
    }
  }
  accessibility.violations = [...byKey.values()].map((v) => ({ ...v, count: Object.fromEntries(widths.map((w) => [w, v.count[w] ?? 0])) }))
    .sort(byImpactThenId);
  accessibility.frames_not_checked.sort();
  const measures = {};
  if (!accessibility.errors) {
    for (const impact of ['critical', 'serious']) {
      measures[`access_${impact}`] = Object.fromEntries(widths.map((w) => [w, perWidth[w].counts[impact]]));
    }
  }
  accessibility.rules_by_impact = Object.fromEntries(IMPACTS.map((i) => [i, accessibility.violations.filter((v) => v.impact === i).length]));
  return { measures, accessibility };
}
