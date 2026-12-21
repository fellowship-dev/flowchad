// The one lookup skills use to find Flowchad's scripts (`flowchad_skill`).
// Markdown skills cannot import each other, so every SKILL.md carries the same
// line; this test keeps it identical everywhere, keeps the old per-skill `ls`
// lists out, and runs it in sh and bash against each install layout:
// a Claude Code plugin (CLAUDE_SKILL_DIR filled in), a project install
// (.claude/skills, .agents/skills, .flowchad/skills), a home install, none.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SKILLS = path.join(ROOT, '.flowchad', 'skills');
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').join('\n     ')}`); }
};

const docs = fs.readdirSync(SKILLS).map((s) => path.join(SKILLS, s, 'SKILL.md')).filter((f) => fs.existsSync(f));
const lines = docs.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((l) => ({ f: path.relative(ROOT, f), l })))
  .filter(({ l }) => l.startsWith('flowchad_skill() {'));
const LOOKUP = lines[0]?.l;

test('every skill that finds a script uses the same lookup line', () => {
  assert.ok(lines.length >= 6, `found ${lines.length}`);
  for (const { f, l } of lines) assert.equal(l, LOOKUP, `${f} differs`);
  for (const f of docs) {
    const s = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /\$\(ls \.(flowchad|claude|agents)\/skills\//, `${path.relative(ROOT, f)} still has its own ls lookup`);
    if (/flowchad_skill [a-z]/.test(s)) assert.ok(s.includes(LOOKUP), `${path.relative(ROOT, f)} calls flowchad_skill without defining it`);
  }
});

test('the lookup has no $N, which Claude Code would replace with a skill argument', () => {
  assert.doesNotMatch(LOOKUP, /\$\d/);
});

// Claude Code fills in ${CLAUDE_SKILL_DIR} before the agent sees the text; other agents see it unset.
const run = (shell, { cwd, home, skillDir = null }, rel) => {
  const text = skillDir ? LOOKUP.split('${CLAUDE_SKILL_DIR}').join(skillDir) : LOOKUP;
  return spawnSync(shell, ['-c', `${text}\nflowchad_skill ${rel}`], {
    cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home },
  });
};
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-paths-')));
const plant = (dir, rel) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), ''); };
const shells = ['sh', 'bash'].filter((s) => spawnSync(s, ['-c', 'true']).status === 0);

for (const shell of shells) {
  test(`${shell}: a plugin install resolves from the skill's own folder, wherever the agent stands`, () => {
    const plugin = tmp(); const project = tmp(); const home = tmp();
    plant(plugin, '.flowchad/skills/flow-walk/scripts/doctor.mjs');
    plant(plugin, '.flowchad/skills/flowchad-setup/SKILL.md');
    plant(project, '.claude/skills/flow-walk/scripts/doctor.mjs'); // an older project copy loses
    const r = run(shell, { cwd: project, home, skillDir: path.join(plugin, '.flowchad/skills/flowchad-setup') }, 'flow-walk/scripts/doctor.mjs');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), path.join(plugin, '.flowchad/skills/flow-walk/scripts/doctor.mjs'));
  });
  for (const where of ['.claude/skills', '.agents/skills', '.flowchad/skills']) {
    test(`${shell}: a project install in ${where} resolves without CLAUDE_SKILL_DIR`, () => {
      const project = tmp(); const home = tmp();
      plant(project, `${where}/flow-walk/scripts/guard.mjs`);
      const r = run(shell, { cwd: project, home }, 'flow-walk/scripts/guard.mjs');
      assert.equal(r.stdout.trim(), path.join(project, where, 'flow-walk/scripts/guard.mjs'));
    });
  }
  test(`${shell}: a home install resolves`, () => {
    const project = tmp(); const home = tmp();
    plant(home, '.claude/skills/flow-pulse/scripts/pulse.sh');
    const r = run(shell, { cwd: project, home }, 'flow-pulse/scripts/pulse.sh');
    assert.equal(r.stdout.trim(), path.join(home, '.claude/skills/flow-pulse/scripts/pulse.sh'));
  });
  test(`${shell}: nothing installed prints nothing and fails`, () => {
    const r = run(shell, { cwd: tmp(), home: tmp() }, 'flow-walk/scripts/guard.mjs');
    assert.equal(r.stdout, '');
    assert.notEqual(r.status, 0);
  });
}

test('this checkout resolves every script the skills look up', () => {
  const asked = new Set(docs.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/flowchad_skill ([a-z][\w./-]+)/g)].map((m) => m[1])));
  assert.ok(asked.size >= 5, [...asked].join(', '));
  for (const rel of asked) {
    const r = run('sh', { cwd: ROOT, home: tmp() }, rel);
    assert.equal(r.stdout.trim(), path.join(SKILLS, rel), rel);
  }
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall skill path tests passed');
