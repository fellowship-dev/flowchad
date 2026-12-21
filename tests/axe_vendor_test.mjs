// axe_vendor_test.mjs — the pinned accessibility checker is the file PIN names.
//
//   node tests/axe_vendor_test.mjs
//
// No browser, no network: hashes flow-walk/vendor/axe-core/axe.min.js against
// its PIN, checks the license header and notices ship with it, and checks that
// scripts/a11y.mjs refuses a copy that differs by one byte.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAxe } from '../.flowchad/skills/flow-walk/scripts/a11y.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = path.join(ROOT, '.flowchad/skills/flow-walk/vendor/axe-core');
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

const pin = Object.fromEntries(fs.readFileSync(path.join(VENDOR, 'PIN'), 'utf8').split('\n')
  .filter((l) => l && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));

test('PIN names one exact released version, its source and a sha256', () => {
  assert.equal(pin.package, 'axe-core');
  assert.match(pin.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pin.license, 'MPL-2.0');
  assert.equal(pin.source, `https://registry.npmjs.org/axe-core/-/axe-core-${pin.version}.tgz`);
  assert.match(pin['tarball-integrity'], /^sha512-[A-Za-z0-9+/]+=*$/);
  assert.match(pin.sha256, /^[0-9a-f]{64}$/);
});

test('axe.min.js matches the sha256 in PIN', () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(VENDOR, pin.file))).digest('hex');
  assert.equal(sha, pin.sha256);
});

test('the MPL-2.0 header, license texts and notice ship with it', () => {
  const head = fs.readFileSync(path.join(VENDOR, pin.file), 'utf8').slice(0, 600);
  assert.ok(head.startsWith(`/*! axe v${pin.version}`), 'version banner first');
  assert.match(head, /Mozilla Public\s+\*?\s*License, v\. 2\.0/);
  assert.match(fs.readFileSync(path.join(VENDOR, 'LICENSE'), 'utf8'), /^Mozilla Public License, version 2\.0/);
  assert.ok(fs.statSync(path.join(VENDOR, 'LICENSE-3RD-PARTY.txt')).size > 0);
  const notice = fs.readFileSync(path.join(VENDOR, 'NOTICE'), 'utf8');
  assert.ok(notice.includes(`axe-core ${pin.version}`) && notice.includes('MPL'), 'NOTICE names version and license');
});

test('it is the only copy of the checker in the repository', () => {
  const found = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (/^axe(\.min)?\.js$/.test(e.name)) found.push(path.relative(ROOT, p));
    }
  };
  walk(ROOT);
  assert.deepEqual(found, ['.flowchad/skills/flow-walk/vendor/axe-core/axe.min.js']);
});

test('loadAxe accepts the pinned file and refuses one changed by a byte', () => {
  const ok = loadAxe();
  assert.equal(ok.version, pin.version); assert.equal(ok.sha256, pin.sha256);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'axe-pin-'));
  try {
    for (const f of ['PIN', pin.file]) fs.copyFileSync(path.join(VENDOR, f), path.join(tmp, f));
    const p = path.join(tmp, pin.file);
    const buf = fs.readFileSync(p); buf[buf.length - 2] ^= 1; fs.writeFileSync(p, buf);
    assert.throws(() => loadAxe(`${tmp}${path.sep}`), /does not match PIN/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

console.log(failures ? `\n${failures} vendor test(s) failed` : '\nall vendor tests passed');
process.exitCode = failures ? 1 : 0;
