// The one lookup skills use to find Flowchad's scripts (`flowchad_skill`).
// Markdown skills cannot import each other, so every SKILL.md carries the same
// line; this test keeps it identical everywhere, keeps the old per-skill `ls`
// lists out, and runs it in sh and bash against each install layout:
// a Claude Code plugin (CLAUDE_SKILL_DIR filled in), a project install
// (.claude/skills, .agents/skills, .flowchad/skills), a home install, none.
// It also keeps $N out of every SKILL.md, and runs flow-reproduce's base URL
// block (its awk moved to scripts/env_field.sh) on a sample config.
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

// `node .flowchad/skills/...` only works from Flowchad's own checkout: from the person's
// repository a plugin or home install has no such folder, so the scan never started (L-039).
const COMMANDS = path.join(ROOT, '.flowchad', 'commands');
const relativeRuns = (text) => text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /\bnode\s+["'`]?(\.\/)?\.(flowchad|claude|agents)\/skills\//.test(l));
test('no skill, command or README line runs a script by a path inside the repository', () => {
  assert.deepEqual(relativeRuns('x\n1. Run `node .flowchad/skills/flow-scan/scripts/scan.mjs <repo>`\nnode "$SCAN" .\n').map(([n]) => n), [2], 'the check misses a planted path');
  const commands = fs.readdirSync(COMMANDS).filter((f) => f.endsWith('.md')).map((f) => path.join(COMMANDS, f));
  for (const f of [...docs, ...commands, path.join(ROOT, 'README.md')]) {
    const hits = relativeRuns(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(hits, [], `${path.relative(ROOT, f)}: ${hits.map(([n, l]) => `${n}: ${l.trim()}`).join('; ')}`);
  }
});

// `bash scripts/detect-i18n.sh` named a file at the top of this repository, which no install carries.
const shipped = (text, dir) => [...text.matchAll(/\b(?:node|bash|sh)\s+["'`]?(?:\.\/)?(scripts\/[\w./-]+)/g)].map((m) => m[1]).filter((p) => !fs.existsSync(path.join(dir, p)));
test('a script a skill tells people to run lies in that skill\'s folder, or goes through the lookup', () => {
  assert.deepEqual(shipped('Run `bash scripts/nowhere.sh .`', SKILLS), ['scripts/nowhere.sh'], 'the check misses a planted path');
  for (const f of docs) {
    const s = fs.readFileSync(f, 'utf8'); assert.deepEqual(shipped(s, path.dirname(f)), [], path.relative(ROOT, f));
    if (path.basename(path.dirname(f)) === 'flowchad-setup') assert.doesNotMatch(s, /\b(?:node|bash|sh)\s+["'`]?(?:\.\/)?scripts\//, 'setup runs its script from the project, where a bare scripts/ path is the project\'s');
    for (const [, rel] of s.matchAll(/flowchad_skill ([a-z][\w./-]+)/g)) assert.ok(fs.existsSync(path.join(SKILLS, rel)), `${path.relative(ROOT, f)} looks for ${rel}`);
  }
});

// Claude Code replaces $0, $1, ... in skill text with the skill's arguments (zero-based), code
// blocks included, so `/flow-reproduce 42` would turn awk's $0 into 42. Shipped scripts are
// not substituted: positional parameters belong there.
const placeholders = (text) => text.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /\$\d/.test(l));
test('no SKILL.md has $N, which Claude Code would replace with a skill argument', () => {
  const planted = 'x\n```bash\nawk \'{ print $2 }\' f\nARG="$ARGUMENTS"\n```\n';
  assert.deepEqual(placeholders(planted).map(([n]) => n), [3], 'the check misses a planted $2');
  for (const f of docs) {
    const hits = placeholders(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(hits, [], `${path.relative(ROOT, f)}: ${hits.map(([n, l]) => `${n}: ${l.trim()}`).join('; ')}`);
  }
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
  // The plugin was installed during this session: its skills are not loaded, so nothing fills in
  // CLAUDE_SKILL_DIR, and the agent reads the SKILL.md from the plugin cache (L-039).
  test(`${shell}: a plugin installed this session resolves from the newest cached copy`, () => {
    const project = tmp(); const home = tmp();
    const cache = (v) => path.join(home, `.claude/plugins/cache/flowchad/flowchad/${v}/.flowchad/skills/flow-scan/scripts/scan.mjs`);
    // The newest copy sorts last by name, so a lookup that sorts by name rather than time fails.
    plant(home, path.relative(home, cache('0.10.0')));
    plant(home, path.relative(home, cache('0.9.0')));
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(path.join(home, '.claude/plugins/cache/flowchad/flowchad/0.10.0/.flowchad/skills'), old, old);
    const r = run(shell, { cwd: project, home }, 'flow-scan/scripts/scan.mjs');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), cache('0.9.0'));
  });
  test(`${shell}: nothing installed prints nothing and fails`, () => {
    const r = run(shell, { cwd: tmp(), home: tmp() }, 'flow-walk/scripts/guard.mjs');
    assert.equal(r.stdout, '');
    assert.notEqual(r.status, 0);
  });
}

test('the locales of a Next.js config, of a folder, and none', () => {
  const DETECT = path.join(SKILLS, 'flowchad-setup', 'scripts', 'detect-i18n.sh');
  const found = (files) => { const dir = tmp(); for (const [f, s] of Object.entries(files)) { plant(dir, f); fs.writeFileSync(path.join(dir, f), s); } return spawnSync('bash', [DETECT, dir], { encoding: 'utf8' }).stdout.trim(); };
  assert.equal(found({ 'next.config.js': "module.exports = {\n  i18n: {\n    locales: ['en', 'es'],\n    defaultLocale: 'en',\n  },\n};" }), 'en es');
  assert.equal(found({ 'next.config.mjs': 'export default { reactStrictMode: true };', 'messages/en.json': '{}', 'messages/pt-BR.json': '{}' }), 'en pt-BR');
  assert.equal(found({ 'next.config.ts': "const url = 'https://cups.example'; // a shop\nexport default {\n\ti18n: {\n\t\t// locales: ['de'],\n\t\tlocales: [\n\t\t\t'en', // first\n\t\t\t/* 'fr', */\n\t\t\t'es',\n\t\t],\n\t},\n};" }), 'en es');
  assert.equal(found({ 'package.json': '{}' }), 'en');
});

test('this checkout resolves every script the skills look up', () => {
  const asked = new Set(docs.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/flowchad_skill ([a-z][\w./-]+)/g)].map((m) => m[1])));
  assert.ok(asked.size >= 5, [...asked].join(', '));
  for (const rel of asked) {
    const r = run('sh', { cwd: ROOT, home: tmp() }, rel);
    assert.equal(r.stdout.trim(), path.join(SKILLS, rel), rel);
  }
});

test("flow-reproduce's base URL block picks staging, then dev, then a localhost url", () => {
  const doc = fs.readFileSync(path.join(SKILLS, 'flow-reproduce', 'SKILL.md'), 'utf8');
  const block = doc.split('```bash').map((b) => b.split('```')[0]).find((b) => b.includes('BASE_ENV=staging'));
  assert.ok(block, 'no base URL block');
  // As Claude Code would run it: CLAUDE_SKILL_DIR filled in, from a project with only its config.
  const text = block.split('${CLAUDE_SKILL_DIR}').join(path.join(SKILLS, 'flow-reproduce'));
  const runIn = (config) => {
    const project = tmp(); plant(project, '.flowchad/config.yml');
    fs.writeFileSync(path.join(project, '.flowchad/config.yml'), config);
    const r = spawnSync('bash', ['-c', `${text}\necho "$BASE_ENV|$BASE_URL|$BASE_SURFACE"`], { cwd: project, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmp() } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const envs = 'environments:\n  # staging:\n  #   url: https://old.example.test\n  staging:\n    url: "https://staging.example.test/"  # note\n    surface: writable\n  dev:\n    url: http://localhost:4000\n';
  assert.equal(runIn(`url: https://www.example.test\n${envs}`), 'staging|https://staging.example.test|writable');
  assert.equal(runIn('url: https://www.example.test\nenvironments:\n  dev:\n    url: http://localhost:4000\n'), 'dev|http://localhost:4000|local-copy');
  assert.equal(runIn('url: "http://localhost:3000"  # local\n'), '|http://localhost:3000|local-copy');
  assert.equal(runIn('url: https://www.example.test\n'), 'dev||read-only-live'); // empty: the skill asks which URL
  const r = spawnSync('sh', [path.join(SKILLS, 'flow-reproduce/scripts/env_field.sh')], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall skill path tests passed');
