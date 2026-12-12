// linked_test.mjs — every command-line script answers when its skill folder is
// reached through a link, as .claude/skills often is. A script that did not know
// itself there would print nothing and exit 0, which a gate reads as a pass.
// Node built-ins only: node tests/linked_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills');
const commands = fs.readdirSync(SKILLS).flatMap((skill) => {
  const dir = path.join(SKILLS, skill, 'scripts');
  return !fs.existsSync(dir) ? [] : fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && fs.readFileSync(path.join(dir, f), 'utf8').includes('process.argv[1]')).map((f) => path.join(skill, 'scripts', f));
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-'));
let failures = 0;
assert.ok(commands.length >= 5, `found only ${commands.join(', ')}`);
for (const command of commands) {
  const [skill, ...rest] = command.split(path.sep);
  const link = path.join(tmp, skill);
  if (!fs.existsSync(link)) fs.symlinkSync(path.join(SKILLS, skill), link);
  const r = spawnSync('node', [path.join(link, ...rest)], { encoding: 'utf8' });
  if (r.status === 2 && r.stderr) console.log(`ok   ${command} asks for its input`); else { failures++; console.log(`FAIL ${command}: exit ${r.status}, says "${r.stderr.trim()}"`); }
}
fs.rmSync(tmp, { recursive: true });
console.log(failures ? `\n${failures} linked test(s) failed` : '\nall linked tests passed');
process.exitCode = failures ? 1 : 0;
