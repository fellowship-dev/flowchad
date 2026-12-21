#!/usr/bin/env node
// run_scan.mjs — replays the live cases (those with input.files) through the current
// flow-scan and records what it said, one output per case id. It reads each case's
// input only, never its expected verdict, so the run is blind to the answer.
//
//   node tests/replay/run_scan.mjs [--out <outputs.json>]
//
// Node built-ins only. Exit: 0 every case was scanned in full, 3 a scan broke or
// scanned only a part (scan exit 4).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCases } from './score.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCAN = path.resolve(HERE, '../../.flowchad/skills/flow-scan/scripts/scan.mjs');

// A finding is a blocker call when the scan ranks it at the top: the most harm, or
// an action that cannot be taken back (see flow-scan's SKILL.md, How it ranks).
export const blocker = (f) => f.harm >= 5 || !!f.final;

export function scanCase(c) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-'));
  try {
    for (const [file, text] of Object.entries(c.input.files)) {
      const f = path.join(dir, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text);
    }
    const r = spawnSync('node', [SCAN, dir, '--json'], { encoding: 'utf8' });
    // Exit 4 is a partial scan: it judged only some of the case, so it is no result.
    if (r.status !== 0) return { error: `scan exited ${r.status}${r.status === 4 ? ' (only a part was scanned)' : ''}: ${(r.stderr || r.stdout).trim().split('\n')[0]}` };
    const { findings } = JSON.parse(r.stdout);
    return { verdict: findings.length ? 'finding' : 'none', rules: [...new Set(findings.map((f) => f.rule))].sort(), kinds: findings.map((f) => f.kind), blocker: findings.some(blocker), says: findings.map((f) => f.says) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

function main(argv) {
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
  const outputs = {}; let broke = 0;
  for (const c of loadCases().filter((x) => x.input.files)) {
    const o = scanCase({ input: c.input });
    if (o.error) broke++;
    outputs[c.id] = { ...o, from: 'flow-scan at this commit, replayed by run_scan.mjs' };
  }
  const text = `${JSON.stringify({ about: 'A live run of the current flow-scan on the replay cases.', outputs }, null, 1)}\n`;
  if (out) fs.writeFileSync(out, text); else process.stdout.write(text);
  if (broke) { process.stderr.write(`${broke} scan(s) broke; see "error" in the outputs\n`); process.exitCode = 3; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
