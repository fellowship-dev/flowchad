// linked_test.mjs — every command-line script answers when its skill folder is
// reached through a link, as .claude/skills often is. A script that did not know
// itself there would print nothing and exit 0, which a gate reads as a pass.
// Importing one runs nothing.
// Node built-ins only: node tests/linked_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills');
const commands = fs.readdirSync(SKILLS).flatMap((skill) => {
  const dir = path.join(SKILLS, skill, 'scripts');
  return !fs.existsSync(dir) ? [] : fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && fs.readFileSync(path.join(dir, f), 'utf8').includes('main(process.argv')).map((f) => path.join(skill, 'scripts', f));
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'linked-'));
let failures = 0;
// Every script needs input and asks for it (exit 2). The named report scripts
// are useful run bare: they answer by printing a report, exit 0 or 1, and
// write nothing to stderr but the line that a scan is under way, so a script
// that prints and then throws still fails.
const REPORTS = new Set([path.join('flow-walk', 'scripts', 'doctor.mjs'), path.join('flow-scan', 'scripts', 'scan.mjs')]);
const UNDER_WAY = 'Reading the source. A large app can take minutes.\n';
const answers = (command, r) => (REPORTS.has(command)
  ? (r.status === 0 || r.status === 1) && r.stdout.trim() !== '' && (!r.stderr || r.stderr === UNDER_WAY)
  : r.status === 2 && !!r.stderr);
{
  const throws = path.join(tmp, 'prints-then-throws.mjs');
  fs.writeFileSync(throws, "console.log('Flowchad doctor'); throw new Error('boom');\n");
  const r = spawnSync('node', [throws], { encoding: 'utf8' });
  if (!answers(path.join('flow-walk', 'scripts', 'doctor.mjs'), r)) console.log('ok   a report script that prints and then throws fails');
  else { failures++; console.log('FAIL a report script that prints and then throws passed'); }
  fs.rmSync(throws);
}
assert.ok(commands.length >= 5, `found only ${commands.join(', ')}`);
for (const command of commands) {
  const [skill, ...rest] = command.split(path.sep);
  const link = path.join(tmp, skill);
  if (!fs.existsSync(link)) fs.symlinkSync(path.join(SKILLS, skill), link);
  const r = spawnSync('node', [path.join(link, ...rest)], { encoding: 'utf8' });
  if (answers(command, r)) console.log(`ok   ${command} ${REPORTS.has(command) ? 'prints its report' : 'asks for its input'}`); else { failures++; console.log(`FAIL ${command}: exit ${r.status}, says "${r.stderr.trim()}"`); }
}
// an import is not a run, also from standard input or `node -e`, where argv[1] is no file
const all = [...commands, path.join('flow-walk', 'scripts', 'state.mjs')];
const script = all.map((c) => `await import(${JSON.stringify(pathToFileURL(path.join(SKILLS, c)).href)});`).join('\n') + "\nconsole.log('imported');";
for (const [how, args, input] of [['standard input', ['--input-type=module', '-', 'x'], script], ['node -e', ['--input-type=module', '-e', script, 'book.times'], '']]) {
  const r = spawnSync('node', args, { input, encoding: 'utf8' });
  if (r.status === 0 && r.stdout === 'imported\n' && !r.stderr) console.log(`ok   importing from ${how} runs nothing`); else { failures++; console.log(`FAIL importing from ${how}: exit ${r.status}, says "${r.stderr.trim()}"`); }
}
fs.rmSync(tmp, { recursive: true });
console.log(failures ? `\n${failures} linked test(s) failed` : '\nall linked tests passed');
process.exitCode = failures ? 1 : 0;
