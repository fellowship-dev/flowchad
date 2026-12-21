#!/usr/bin/env node
// doctor.mjs — `flowchad doctor`: what a walk needs, and which optional tools
// this repository shows signs of. Node built-ins only. It reads; it never
// downloads or installs anything, and prints the exact line that would.
//
//   node doctor.mjs [--repo <dir>]          walk needs + extensions; exit 1 when a walk cannot start
//   node doctor.mjs --walk                  walk needs only (flow-walk runs this first)
//   node doctor.mjs --save <name>=yes|no    record the answer to an offer in .flowchad/config.yml
//   add --json for a machine-readable result
//
// Extensions are optional (decision D-10): Flowchad runs without any of them.
// One is offered only when the repository shows its signal and no answer is
// saved under `extensions:` in .flowchad/config.yml; once saved, it is not asked again.
// An analytics provider has one home, `analytics.provider`, which /flow-usage reads:
// yes to posthog or mixpanel writes it there, and a provider already set answers both.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkChecks } from './browser.mjs';
import { isCommand } from './flowmap.mjs';

// axe-core ships inside flow-walk as one pinned file (D-13): a core default, not an offer.
export const AXE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'axe-core', 'axe.min.js');

const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

// Dependency manifests at the root and one level into common workspace folders.
const MANIFESTS = ['package.json', 'Gemfile', 'requirements.txt', 'pyproject.toml', 'composer.json'];
function manifests(repo) {
  const dirs = [repo];
  for (const ws of ['apps', 'packages']) {
    for (const d of (isDir(path.join(repo, ws)) ? fs.readdirSync(path.join(repo, ws)) : [])) dirs.push(path.join(repo, ws, d));
  }
  return dirs.flatMap((d) => MANIFESTS.map((f) => path.join(d, f))).map((p) => ({ p, text: read(p) })).filter((m) => m.text);
}

const mcpConfigs = (repo) => ['.mcp.json', '.claude/mcp.json', '.cursor/mcp.json']
  .map((f) => ({ f, text: read(path.join(repo, f)) })).filter((c) => c.text);

function depSignal(repo, pattern) {
  for (const m of manifests(repo)) if (pattern.test(m.text)) return `${path.relative(repo, m.p)} names ${m.text.match(pattern)[0]}`;
  return null;
}
const dirSignal = (repo, dirs) => {
  const hit = dirs.find((d) => isDir(path.join(repo, d)));
  return hit ? `${hit}/ exists` : null;
};
const mcpServer = (repo, name) => mcpConfigs(repo).find((c) => new RegExp(`"${name}"\\s*:`).test(c.text))?.f || null;

// The optional tools named in D-10. signal: evidence in the repo, or null.
// ready: evidence Flowchad can already use it, or null. fix: the one line that sets it up.
export const EXTENSIONS = [
  {
    name: 'argos',
    adds: 'hosted review and kept baselines for screenshot pairs',
    signal: (r) => depSignal(r, /@argos-ci\/[a-z-]+/) || workflowSignal(r, /argos-ci|argos upload/i),
    ready: (r) => depSignal(r, /@argos-ci\/[a-z-]+/),
    fix: 'npm install --save-dev @argos-ci/cli',
  },
  {
    name: 'storybook',
    adds: 'stories as a source of states for mockups',
    signal: (r) => dirSignal(r, ['.storybook']) || depSignal(r, /"(storybook|@storybook\/[a-z0-9-]+)"/),
    ready: (r) => dirSignal(r, ['.storybook']),
    fix: 'npm create storybook@latest',
  },
  {
    name: 'axe-core',
    adds: 'deterministic accessibility evidence for each walked state',
    builtIn: () => (fs.existsSync(AXE_FILE) ? 'flow-walk/vendor/axe-core/axe.min.js' : null),
    signal: (r) => depSignal(r, /"(axe-core|@axe-core\/[a-z-]+)"/),
    ready: (r) => depSignal(r, /"(axe-core|@axe-core\/[a-z-]+)"/),
    fix: 'npm install --save-dev axe-core',
  },
  {
    name: 'openwiki',
    adds: 'decision-card answers kept in the app\'s own wiki (D-11)',
    signal: (r) => dirSignal(r, ['openwiki']),
    ready: (r) => dirSignal(r, ['openwiki']),
    fix: 'create an openwiki/ folder of Markdown pages at the repository root',
  },
  {
    name: 'impeccable',
    adds: 'an advisory design critique beside the walk',
    signal: (r) => dirSignal(r, ['.impeccable', '.claude/skills/impeccable', '.agents/skills/impeccable']),
    ready: (r) => dirSignal(r, ['.claude/skills/impeccable', '.agents/skills/impeccable']),
    fix: 'npx skills add pbakaus/impeccable',
  },
  {
    name: 'posthog',
    adds: 'real traffic per flow edge through the PostHog MCP server',
    signal: (r) => depSignal(r, /posthog[a-z_-]*/i),
    ready: (r) => mcpServer(r, 'posthog'),
    fix: 'add the posthog server to .mcp.json (flowchad-setup, "Set Up Analytics MCP")',
  },
  {
    name: 'mixpanel',
    adds: 'real traffic per flow edge through the Mixpanel MCP server',
    signal: (r) => depSignal(r, /mixpanel[a-z_-]*/i),
    ready: (r) => mcpServer(r, 'mixpanel'),
    fix: 'add the mixpanel server to .mcp.json (flowchad-setup, "Set Up Analytics MCP")',
  },
];

function workflowSignal(repo, pattern) {
  const dir = path.join(repo, '.github', 'workflows');
  for (const f of (isDir(dir) ? fs.readdirSync(dir) : [])) {
    if (pattern.test(read(path.join(dir, f)))) return `.github/workflows/${f} uses it`;
  }
  return null;
}

// --- .flowchad/config.yml `extensions:` block ---------------------------------
// extensions:
//   storybook: yes   # use it
//   posthog: no      # do not ask again

export const PROVIDERS = ['posthog', 'mixpanel'];

// The lines of a top-level block: [header index, end index], or null.
function block(lines, key) {
  const start = lines.findIndex((l) => new RegExp(`^${key}:\\s*(#.*)?$`).test(l));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^\S/.test(lines[end])) end++;
  return [start, end];
}

export function readProvider(configText) {
  const lines = String(configText).split('\n');
  const b = block(lines, 'analytics');
  if (!b) return null;
  for (const l of lines.slice(b[0] + 1, b[1])) {
    const m = l.match(/^\s+provider:\s*["']?([\w-]+)/);
    if (m) return m[1];
  }
  return null;
}

export function readAnswers(configText) {
  const out = {};
  const lines = String(configText).split('\n');
  const b = block(lines, 'extensions');
  if (b) {
    for (const l of lines.slice(b[0] + 1, b[1])) {
      const m = l.match(/^\s+([\w-]+):\s*(yes|no)\b/);
      if (m) out[m[1]] = m[2];
    }
  }
  const provider = readProvider(configText);
  if (provider) for (const p of PROVIDERS) out[p] = p === provider ? 'yes' : 'no';
  return out;
}

export function saveAnswer(configText, name, answer) {
  if (!EXTENSIONS.some((e) => e.name === name)) throw new Error(`unknown extension "${name}"; known: ${EXTENSIONS.map((e) => e.name).join(', ')}`);
  if (!['yes', 'no'].includes(answer)) throw new Error(`answer must be yes or no, not "${answer}"`);
  const lines = String(configText).replace(/\n*$/, '').split('\n');
  if (answer === 'yes' && PROVIDERS.includes(name)) return saveProvider(lines, name);
  if (readProvider(configText) === name) return saveProvider(lines, 'none');
  const start = lines.findIndex((l) => /^extensions:\s*(#.*)?$/.test(l));
  const entry = `  ${name}: ${answer}`;
  if (start < 0) return `${lines.join('\n')}\n\n# Optional tools: yes = use it, no = do not offer again (flow-walk/scripts/doctor.mjs)\nextensions:\n${entry}\n`;
  let end = start + 1;
  while (end < lines.length && !/^\S/.test(lines[end])) end++;
  const at = lines.slice(start + 1, end).findIndex((l) => new RegExp(`^\\s+${name}:`).test(l));
  if (at >= 0) lines[start + 1 + at] = entry;
  else lines.splice(start + 1, 0, entry);
  return `${lines.join('\n')}\n`;
}

// yes to an analytics provider: analytics.provider, and no answer left under extensions:
function saveProvider(lines, name) {
  const ext = block(lines, 'extensions');
  if (ext) {
    const at = lines.slice(ext[0] + 1, ext[1]).findIndex((l) => new RegExp(`^\\s+${name}:`).test(l));
    if (at >= 0) lines.splice(ext[0] + 1 + at, 1);
  }
  const b = block(lines, 'analytics');
  const entry = `  provider: ${name}`;
  if (!b) return `${lines.join('\n')}\n\n# Whose export /flow-usage reads; the key stays in the environment\nanalytics:\n${entry}\n`;
  const at = lines.slice(b[0] + 1, b[1]).findIndex((l) => /^\s+provider:/.test(l));
  if (at >= 0) lines[b[0] + 1 + at] = entry;
  else lines.splice(b[0] + 1, 0, entry);
  return `${lines.join('\n')}\n`;
}

// One row per extension: status is built-in | in-use | offer | declined | wanted | quiet.
export function extensionRows(repo, answers = {}) {
  return EXTENSIONS.map((e) => {
    const builtIn = e.builtIn ? e.builtIn() : null;
    if (builtIn) return { name: e.name, status: 'built-in', signal: null, ready: builtIn, answer: null, adds: e.adds, fix: null };
    const signal = e.signal(repo);
    const ready = e.ready(repo);
    const answer = answers[e.name] || null;
    let status;
    if (ready && answer !== 'no') status = 'in-use';
    else if (answer === 'no') status = 'declined';
    else if (answer === 'yes') status = 'wanted';
    else if (signal) status = 'offer';
    else status = 'quiet';
    return { name: e.name, status, signal, ready, answer, adds: e.adds, fix: e.fix };
  });
}

export function doctor({ repo = process.cwd(), walkOnly = false, machine = {} } = {}) {
  const checks = walkChecks({ cwd: repo, ...machine });
  const answers = readAnswers(read(path.join(repo, '.flowchad', 'config.yml')));
  return { ok: checks.every((c) => c.ok), checks, extensions: walkOnly ? [] : extensionRows(repo, answers) };
}

export function render(result, { walkOnly = false } = {}) {
  const pad = (s, n) => String(s).padEnd(n);
  const out = [walkOnly ? 'Flowchad doctor: what a walk needs' : 'Flowchad doctor', ''];
  for (const c of result.checks) {
    out.push(`${pad(c.ok ? 'ok' : 'missing', 9)}${pad(c.item, 12)}${c.detail}`);
    if (!c.ok) out.push(`${pad('', 21)}fix: ${c.fix}`);
  }
  if (!walkOnly) {
    out.push('', 'Optional extensions (Flowchad runs without them)');
    for (const e of result.extensions) {
      const why = {
        'built-in': `built in: ${e.ready}`,
        'in-use': `in use: ${e.ready}`,
        offer: `seen: ${e.signal}. Adds ${e.adds}. Set up: ${e.fix}. Then: --save ${e.name}=yes|no`,
        declined: 'declined in .flowchad/config.yml; not offered again',
        wanted: `wanted, not set up yet. Set up: ${e.fix}`,
        quiet: 'no sign of it in this repository',
      }[e.status];
      out.push(`${pad(e.status, 9)}${pad(e.name, 12)}${why}`);
    }
  }
  out.push('', result.ok ? 'A walk can start.' : 'A walk cannot start until the lines marked missing are fixed. Nothing was installed.');
  return out.join('\n');
}

function main(argv) {
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const repo = path.resolve(arg('--repo') || process.cwd());
  const save = arg('--save');
  if (save) {
    const [name, answer] = save.split('=');
    const file = path.join(repo, '.flowchad', 'config.yml');
    if (!fs.existsSync(file)) { console.error(`no ${file}; run /flowchad-setup first`); return 2; }
    try { fs.writeFileSync(file, saveAnswer(read(file), name, answer)); } catch (e) { console.error(e.message); return 2; }
    const where = answer === 'yes' && PROVIDERS.includes(name) ? `analytics.provider: ${name}` : `extensions.${name}: ${answer}`;
    console.log(`saved ${where} in .flowchad/config.yml`);
    return 0;
  }
  const walkOnly = argv.includes('--walk');
  const result = doctor({ repo, walkOnly });
  console.log(argv.includes('--json') ? JSON.stringify(result, (k, v) => (k === 'found' ? undefined : v), 2) : render(result, { walkOnly }));
  return result.ok ? 0 : 1;
}

if (isCommand(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
