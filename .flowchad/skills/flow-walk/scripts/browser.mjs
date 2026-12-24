// browser.mjs — find the browser and the Playwright driver a walk or a mockup
// script uses, and say exactly how to fix what is missing. Node built-ins only. It never
// downloads or installs anything: the person runs the fix line themselves.
//
//   import { startBrowser } from './browser.mjs';
//   const { browser, attachedOverCDP } = await startBrowser({ headless: true, attachTo: brief.cdpUrl });
//   // throws WalkSetupError with .fixes when anything is missing; pass attachedOverCDP to installGuard
//
// Browser, in this order:
//   1. FLOWCHAD_BROWSER, an executable you name (any Chromium-based browser)
//   2. a Chrome, Chromium or Edge installed on this machine
//   3. a browser Playwright already downloaded (PLAYWRIGHT_BROWSERS_PATH or its cache),
//      only the build the driver found expects (its browsers.json revision)
//   4. a browser your agent runs, at FLOWCHAD_CDP_URL (attached, not launched)
// The mockup scripts (browserForScript) take 3 before 2, and never 4.
// Driver: playwright-core or playwright, from PLAYWRIGHT_DIR, the current
// folder, ~/.flowchad/playwright, or the global npm folder.
//
// Every function takes its machine facts (platform, env, home, exists, ...)
// as options, so tests can fake them.

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

export const MIN_NODE = 18;
// The write guard refuses WebSockets from this Playwright version on (guard.mjs).
export const MIN_PLAYWRIGHT = '1.48.0';
export const PRIVATE_DIR = '~/.flowchad/playwright';

export class WalkSetupError extends Error {
  constructor(fixes) {
    super(`The browser cannot start:\n${fixes.map((f) => `  ${f.item}: ${f.fix}`).join('\n')}`);
    this.name = 'WalkSetupError';
    this.fixes = fixes;
  }
}

function machine(o = {}) {
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  return {
    platform,
    env,
    pathApi: platform === 'win32' ? path.win32 : path.posix,
    home: o.home || os.homedir(),
    cwd: o.cwd || process.cwd(),
    execPath: o.execPath || process.execPath,
    exists: o.exists || ((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }),
    listDir: o.listDir || ((p) => { try { return fs.readdirSync(p); } catch { return []; } }),
  };
}

const expandHome = (p, home) => (p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p);

// System browsers per platform, in order of preference.
export function systemBrowserPaths(opts = {}) {
  const m = machine(opts);
  const P = m.pathApi;
  if (m.platform === 'darwin') {
    const apps = [
      ['Google Chrome', 'Google Chrome.app/Contents/MacOS/Google Chrome'],
      ['Chromium', 'Chromium.app/Contents/MacOS/Chromium'],
      ['Microsoft Edge', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    ];
    return ['/Applications', P.join(m.home, 'Applications')].flatMap((dir) =>
      apps.map(([name, rel]) => ({ name, path: P.join(dir, rel) })));
  }
  if (m.platform === 'win32') {
    const roots = [m.env.PROGRAMFILES, m.env['PROGRAMFILES(X86)'], m.env.LOCALAPPDATA].filter(Boolean);
    const apps = [
      ['Google Chrome', 'Google\\Chrome\\Application\\chrome.exe'],
      ['Chromium', 'Chromium\\Application\\chrome.exe'],
      ['Microsoft Edge', 'Microsoft\\Edge\\Application\\msedge.exe'],
    ];
    return apps.flatMap(([name, rel]) => roots.map((r) => ({ name, path: P.join(r, rel) })));
  }
  // Linux and other Unix: well-known names on PATH, then fixed install folders.
  const names = [
    ['Google Chrome', 'google-chrome-stable'], ['Google Chrome', 'google-chrome'],
    ['Chromium', 'chromium'], ['Chromium', 'chromium-browser'],
    ['Microsoft Edge', 'microsoft-edge-stable'], ['Microsoft Edge', 'microsoft-edge'],
  ];
  const dirs = String(m.env.PATH || '').split(':').filter(Boolean);
  return [
    ...names.flatMap(([name, bin]) => dirs.map((d) => ({ name, path: P.join(d, bin) }))),
    { name: 'Google Chrome', path: '/opt/google/chrome/chrome' },
    { name: 'Microsoft Edge', path: '/opt/microsoft/msedge/msedge' },
    { name: 'Chromium', path: '/snap/bin/chromium' },
  ];
}

// Where Playwright keeps the browsers it downloaded (its documented defaults). With PLAYWRIGHT_BROWSERS_PATH=0 that is
// inside the playwright-core package (opts.driver.core, from findPlaywright).
export function playwrightCacheDir(opts = {}) {
  const m = machine(opts);
  const set = m.env.PLAYWRIGHT_BROWSERS_PATH;
  if (set && set !== '0') return expandHome(set, m.home);
  if (set === '0' && opts.driver?.core) return m.pathApi.join(opts.driver.core, '.local-browsers');
  if (m.platform === 'darwin') return m.pathApi.join(m.home, 'Library', 'Caches', 'ms-playwright');
  if (m.platform === 'win32') return m.pathApi.join(m.env.LOCALAPPDATA || m.pathApi.join(m.home, 'AppData', 'Local'), 'ms-playwright');
  return m.pathApi.join(m.env.XDG_CACHE_HOME || m.pathApi.join(m.home, '.cache'), 'ms-playwright');
}

// The browser a walk would use, or null. `source` is env | system | playwright | agent.
// opts.revisions: the Playwright builds the driver expects ({ chromium: '1179', ... });
// without them a downloaded build cannot be trusted and is not used.
// opts.downloadedFirst: that build before an installed browser (browserForScript).
export function findBrowser(opts = {}) {
  const m = machine(opts);
  const named = m.env.FLOWCHAD_BROWSER;
  if (named) {
    const p = expandHome(named, m.home);
    return m.exists(p)
      ? { source: 'env', name: 'FLOWCHAD_BROWSER', path: p }
      : { source: 'env', name: 'FLOWCHAD_BROWSER', path: p, broken: `FLOWCHAD_BROWSER is set to ${p}, which does not exist` };
  }
  const system = systemBrowserPaths(opts).find((b) => m.exists(b.path));
  if (system && !opts.downloadedFirst) return { source: 'system', ...system };
  const cache = playwrightCacheDir(opts);
  const builds = m.listDir(cache).filter((d) => /^chromium(_headless_shell)?-\d+$/.test(d)).sort();
  const want = Object.entries(opts.revisions || {}).map(([n, rev]) => `${n.replace(/-/g, '_')}-${rev}`);
  const match = builds.filter((b) => want.includes(b));
  if (match.length) return { source: 'playwright', name: `Playwright ${match.join(', ')}`, path: cache };
  if (system) return { source: 'system', ...system };
  if (m.env.FLOWCHAD_CDP_URL) return { source: 'agent', name: 'agent browser over CDP', path: m.env.FLOWCHAD_CDP_URL };
  if (builds.length) {
    return { source: 'playwright', name: `Playwright ${builds.join(', ')}`, path: cache,
      broken: want.length ? `downloaded ${builds.join(', ')} but the driver expects ${want.join(' or ')}` : `downloaded ${builds.join(', ')} but no driver says which build it expects` };
  }
  return null;
}

// Folders searched for the driver, in order.
export function driverDirs(opts = {}) {
  const m = machine(opts);
  const P = m.pathApi;
  const prefix = m.env.npm_config_prefix || P.dirname(P.dirname(m.execPath));
  // npm's global modules: <prefix>/lib/node_modules on Unix, <prefix>/node_modules on Windows.
  const global = m.platform === 'win32' ? P.dirname(m.execPath) : P.join(prefix, 'lib');
  return [m.env.PLAYWRIGHT_DIR, m.cwd, expandHome(PRIVATE_DIR, m.home), global]
    .filter(Boolean).map((d) => expandHome(d, m.home));
}

// The driver's version, the folder of its playwright-core, and the browser builds
// that expects (browsers.json there).
const packageInfo = (resolved, name) => {
  let dir = path.dirname(resolved);
  for (let i = 0; i < 6; i++) {
    let pkg = null;
    try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { /* keep climbing */ }
    if (pkg && pkg.name === name) {
      const revisions = {}; let core = null;
      const own = name === 'playwright' ? path.join(dir, 'node_modules', 'playwright-core') : dir;
      for (const d of [own, path.join(dir, '..', 'playwright-core')]) {
        try {
          for (const b of JSON.parse(fs.readFileSync(path.join(d, 'browsers.json'), 'utf8')).browsers || []) {
            if (/^chromium/.test(b.name) && b.revision) revisions[b.name] = String(b.revision);
          }
          core = d;
          break;
        } catch { /* try the next place */ }
      }
      return { version: pkg.version || null, core, revisions };
    }
    dir = path.dirname(dir);
  }
  return { version: null, core: null, revisions: {} };
};

// { name, version, core, revisions, dir, resolved } for the first driver found, or null.
export function findPlaywright(opts = {}) {
  for (const dir of driverDirs(opts)) {
    const req = createRequire(path.join(dir, 'noop.js'));
    for (const name of ['playwright-core', 'playwright']) {
      let resolved;
      try { resolved = req.resolve(name); } catch { continue; }
      return { name, ...packageInfo(resolved, name), dir, resolved };
    }
  }
  return null;
}

export const olderThan = (v, min) => {
  const a = String(v).split('.').map(Number);
  const b = String(min).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  return false;
};

// The exact fix line for each missing item.
export function fixFor(item, opts = {}) {
  const platform = opts.platform || process.platform;
  if (item === 'node') return `install Node ${MIN_NODE} or later (https://nodejs.org)`;
  if (item === 'playwright') return `npm install --prefix ${PRIVATE_DIR} playwright-core@1`;
  if (item === 'playwright-old') return `npm install --prefix ${PRIVATE_DIR} playwright-core@1, then unset PLAYWRIGHT_DIR if it points at the old one`;
  if (item === 'browser') {
    const install = platform === 'darwin' ? 'brew install --cask google-chrome'
      : platform === 'win32' ? 'winget install Google.Chrome'
      : 'sudo apt-get install -y chromium (or your distribution\'s Chrome or Chromium package)';
    return `${install}; or set FLOWCHAD_BROWSER to a Chromium-based browser's executable`;
  }
  throw new Error(`no fix for ${item}`);
}

// Everything a launched walk needs, checked together: [{ item, ok, detail, fix }].
export function walkChecks(opts = {}) {
  const node = opts.nodeVersion || process.versions.node;
  const out = [];
  const nodeOk = Number(String(node).split('.')[0]) >= MIN_NODE;
  out.push({ item: 'node', ok: nodeOk, detail: `v${node}`, fix: nodeOk ? null : fixFor('node', opts) });
  const pw = findPlaywright(opts);
  const b = findBrowser({ ...opts, driver: pw, revisions: pw ? pw.revisions : {} });
  if (b && !b.broken) {
    out.push({ item: 'browser', ok: true, detail: `${b.name} (${b.source}) ${b.path}`, found: b, fix: null });
  } else {
    out.push({ item: 'browser', ok: false, detail: b ? b.broken : 'no Chrome, Chromium or Edge found', fix: fixFor('browser', opts) });
  }
  if (!pw) {
    out.push({ item: 'playwright', ok: false, detail: 'playwright-core not found', fix: fixFor('playwright', opts) });
  } else if (!pw.version) {
    out.push({ item: 'playwright', ok: false, detail: `${pw.name} in ${pw.dir} has no readable version, so the ${MIN_PLAYWRIGHT} minimum cannot be confirmed`, fix: fixFor('playwright-old', opts) });
  } else if (olderThan(pw.version, MIN_PLAYWRIGHT)) {
    out.push({ item: 'playwright', ok: false, detail: `${pw.name} ${pw.version} in ${pw.dir} is older than ${MIN_PLAYWRIGHT}`, fix: fixFor('playwright-old', opts) });
  } else {
    out.push({ item: 'playwright', ok: true, detail: `${pw.name} ${pw.version} in ${pw.dir}`, found: pw, fix: null });
  }
  return out;
}

// What to pass to chromium.launch for the browser found. A Playwright-downloaded
// browser needs nothing; an agent's browser is attached, never launched.
export function launchOptions(found) {
  if (!found || found.source === 'playwright' || found.source === 'agent') return {};
  return { executablePath: found.path };
}

// Load the driver and the launch options, or throw WalkSetupError with the fixes.
export function openChromium(opts = {}) {
  const checks = walkChecks(opts);
  const missing = checks.filter((c) => !c.ok);
  if (missing.length) throw new WalkSetupError(missing);
  const found = checks.find((c) => c.item === 'browser').found;
  const pw = checks.find((c) => c.item === 'playwright').found;
  const { chromium } = createRequire(pw.resolved)(pw.resolved);
  return { chromium, found, launchOptions: launchOptions(found), cdpUrl: found.source === 'agent' ? found.path : null };
}

// The one way a walk gets its browser. Launches the browser found, or attaches
// over CDP when the brief asks (attachTo) or the agent's browser is the only one.
// Pass attachedOverCDP to installGuard: the guard applies either way, and an
// attached browser is reported as residual risk. args: switches for a launch.
export async function startBrowser({ headless = true, attachTo = null, args = null, ...opts } = {}) {
  const { chromium, launchOptions: options, cdpUrl } = openChromium(opts);
  const url = attachTo || cdpUrl;
  const browser = url ? await chromium.connectOverCDP(url) : await chromium.launch({ headless, ...(args ? { args } : {}), ...options });
  return { browser, attachedOverCDP: !!url };
}

// The same browser for a script run as a command (flow-mock, flow-atlas): when
// something is missing it prints the fix lines, with no stack, and exits 2.
// These scripts open hundreds of pages, and Playwright's own build does it in half the
// time, so it goes first. They show an app in a sandboxed frame. An installed Chrome
// gives such a frame a process of its own, and there a phone's page is laid out at half
// its width: the switch keeps it in one. An agent's browser cannot be given the switch,
// so none is attached.
export async function browserForScript({ args = [], env = process.env, ...opts } = {}) {
  try {
    const { FLOWCHAD_CDP_URL: _, ...own } = env;
    return (await startBrowser({ ...opts, downloadedFirst: true, env: own, args: ['--disable-site-isolation-trials', ...args] })).browser;
  } catch (e) {
    if (!(e instanceof WalkSetupError)) throw e;
    process.stderr.write(`${e.message}\n`);
    process.exit(2);
  }
}

// A walk says it is a walk: its user agent ends with WALK_MARK. PostHog and
// Mixpanel both keep the user agent the browser sends ($raw_user_agent,
// $mp_raw_user_agent), so /flow-usage leaves walks out of the counts.
export const WALK_MARK = 'flowchad-walk';
export const markUserAgent = (ua) => (String(ua).includes(WALK_MARK) ? String(ua) : `${ua} ${WALK_MARK}`);

// The browser's own user agent, marked: browser.newContext({ userAgent: await walkUserAgent(browser) }).
export async function walkUserAgent(browser) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    return markUserAgent(await page.evaluate(() => navigator.userAgent));
  } finally { await context.close(); }
}
