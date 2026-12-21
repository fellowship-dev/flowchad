// manifest_test.mjs — the one install line ships what the manifests say: .claude-plugin/plugin.json
// and marketplace.json are valid, every skill and agent they list exists on disk with a matching
// name, and nothing at the root makes the skills CLI install the wrong thing. Then each check is
// shown to fail on a broken copy. No dependencies:
//   node tests/manifest_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const frontmatter = (file) => {
  const m = fs.readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  return Object.fromEntries(m[1].split('\n').map((l) => l.match(/^([a-z_]+):\s*(.*)$/)).filter(Boolean).map((x) => [x[1], x[2].trim()]));
};

// The two documented install lines, made from plugin.json: the one source for every test that checks them.
export function installLines(plugin) {
  const repo = String(plugin.repository ?? '').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
  return { install: `claude plugin install ${plugin.name} --marketplace ${repo}`, skills: `npx skills add ${repo} --skill '*'` };
}

// Returns a list of problems; empty means the manifests are sound.
export function checkManifests(root) {
  const errors = [];
  const readJson = (rel) => {
    try { return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch (e) { errors.push(`${rel}: ${e.code === 'ENOENT' ? 'missing' : `not valid JSON (${e.message})`}`); return null; }
  };
  // A component path must start with ./ and stay inside the plugin root (Claude Code and the skills CLI both require it).
  const resolve = (field, rel) => {
    if (typeof rel !== 'string' || !(rel === '.' || rel.startsWith('./'))) { errors.push(`plugin.json ${field}: "${rel}" must start with ./`); return null; }
    const abs = path.resolve(root, rel);
    if (abs !== root && !abs.startsWith(root + path.sep)) { errors.push(`plugin.json ${field}: "${rel}" leaves the plugin root`); return null; }
    if (!fs.existsSync(abs)) { errors.push(`plugin.json ${field}: "${rel}" does not exist`); return null; }
    return abs;
  };
  const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

  const plugin = readJson('.claude-plugin/plugin.json');
  const market = readJson('.claude-plugin/marketplace.json');
  if (!plugin || !market) return errors;

  if (!NAME.test(plugin.name ?? '')) errors.push(`plugin.json name: "${plugin.name}" must be kebab-case`);
  // A version pins installs to it until someone bumps it; without one, `claude plugin update` follows main.
  if ('version' in plugin) errors.push('plugin.json version: leave it out so updates follow the latest commit');

  const skills = [];
  for (const rel of list(plugin.skills)) {
    const dir = resolve('skills', rel); if (!dir) continue;
    if (!fs.statSync(dir).isDirectory()) { errors.push(`plugin.json skills: "${rel}" is not a directory`); continue; }
    const dirs = fs.existsSync(path.join(dir, 'SKILL.md')) ? [dir]
      : fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name));
    for (const d of dirs) {
      const md = path.join(d, 'SKILL.md');
      const where = path.relative(root, d);
      if (!fs.existsSync(md)) { errors.push(`${where}: no SKILL.md, so neither installer ships it`); continue; }
      const fm = frontmatter(md);
      if (fm.name !== path.basename(d)) errors.push(`${where}/SKILL.md: name "${fm.name}" must equal its folder "${path.basename(d)}"`);
      if (!fm.description) errors.push(`${where}/SKILL.md: no description`);
      skills.push(path.basename(d));
    }
  }
  if (skills.length === 0) errors.push('plugin.json skills: lists no skill');

  const agents = list(plugin.agents);
  if (agents.length === 0) errors.push('plugin.json agents: lists no agent');
  for (const rel of agents) {
    const file = resolve('agents', rel); if (!file) continue;
    if (!file.endsWith('.md') || !fs.statSync(file).isFile()) { errors.push(`plugin.json agents: "${rel}" must be an .md file`); continue; }
    const fm = frontmatter(file);
    if (!fm.name || !fm.description) errors.push(`${rel}: agent needs name and description in its frontmatter`);
  }

  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(market.name ?? '') || market.name.includes('..')) errors.push(`marketplace.json name: "${market.name}" is not a valid marketplace name`);
  if (!market.owner?.name) errors.push('marketplace.json owner.name: required');
  if (!Array.isArray(market.plugins) || market.plugins.length === 0) errors.push('marketplace.json plugins: required and non-empty');
  else {
    for (const [i, p] of market.plugins.entries()) if (!p.name || !p.source) errors.push(`marketplace.json plugins[${i}]: needs name and source`);
    const self = market.plugins.find((p) => p.source === './');
    if (!self) errors.push('marketplace.json: no plugin with source "./" (the repo itself)');
    else if (self.name !== plugin.name) errors.push(`marketplace.json plugins: name "${self.name}" must equal plugin.json name "${plugin.name}"`);
    // Components declared here as well as in plugin.json would load twice; plugin.json is the one list.
    for (const p of market.plugins) for (const k of ['skills', 'agents', 'commands', 'hooks']) if (k in p) errors.push(`marketplace.json plugins "${p.name}": declare ${k} in plugin.json only`);
  }

  // The skills CLI installs a root SKILL.md alone and stops looking; Claude Code ignores a root plugin.json.
  if (fs.existsSync(path.join(root, 'SKILL.md'))) errors.push('SKILL.md at the repo root: the skills CLI would install only that file');
  if (fs.existsSync(path.join(root, 'plugin.json'))) errors.push('plugin.json at the repo root: the manifest lives in .claude-plugin/');

  // The README's install line must name this plugin and this repository.
  const { install: line, skills: skillsLine } = installLines(plugin);
  const readme = fs.existsSync(path.join(root, 'README.md')) ? fs.readFileSync(path.join(root, 'README.md'), 'utf8') : '';
  if (!readme.includes(line)) errors.push(`README.md: missing the install line "${line}"`);
  if (!readme.includes(skillsLine)) errors.push(`README.md: missing the skills CLI line for other agents`);

  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

test('the repository manifests are sound', () => {
  const errors = checkManifests(ROOT);
  assert.deepEqual(errors, [], errors.join('\n'));
});

test('every folder under .flowchad/skills is shipped', () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin/plugin.json'), 'utf8'));
  assert.ok([].concat(plugin.skills).includes('./.flowchad/skills/'), 'plugin.json skills must point at ./.flowchad/skills/');
});

// Each check must fail on a broken copy: a guard that cannot fail proves nothing.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-'));
let n = 0;
const brokenCopy = (mutate) => {
  const dir = path.join(tmp, String(n++));
  for (const p of ['.claude-plugin', '.flowchad/skills', 'agents', 'README.md']) fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true });
  mutate(dir);
  return checkManifests(dir);
};
const editJson = (dir, rel, fn) => { const f = path.join(dir, rel); const j = JSON.parse(fs.readFileSync(f, 'utf8')); fn(j); fs.writeFileSync(f, JSON.stringify(j)); };
const fails = (name, mutate, pattern) => test(`fails: ${name}`, () => {
  const errors = brokenCopy(mutate);
  assert.ok(errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${errors.join('\n') || '(none)'}`);
});

test('an unchanged copy passes', () => assert.deepEqual(brokenCopy(() => {}), []));
fails('invalid JSON', (d) => fs.writeFileSync(path.join(d, '.claude-plugin/plugin.json'), '{'), /not valid JSON/);
fails('missing marketplace', (d) => fs.rmSync(path.join(d, '.claude-plugin/marketplace.json')), /marketplace\.json: missing/);
fails('a skill folder without SKILL.md', (d) => fs.rmSync(path.join(d, '.flowchad/skills/flow-walk/SKILL.md')), /flow-walk: no SKILL\.md/);
fails('a skill named unlike its folder', (d) => { const f = path.join(d, '.flowchad/skills/flow-gate/SKILL.md'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^name: .*$/m, 'name: gate')); }, /name "gate" must equal/);
fails('a listed agent that is not on disk', (d) => fs.rmSync(path.join(d, 'agents/flowchad.md')), /agents: ".*" does not exist/);
fails('no agent listed', (d) => editJson(d, '.claude-plugin/plugin.json', (j) => { delete j.agents; }), /lists no agent/);
fails('a skills path without ./', (d) => editJson(d, '.claude-plugin/plugin.json', (j) => { j.skills = ['.flowchad/skills/']; }), /must start with \.\//);
fails('a path out of the root', (d) => editJson(d, '.claude-plugin/plugin.json', (j) => { j.skills = ['./../x']; }), /leaves the plugin root/);
fails('a pinned version', (d) => editJson(d, '.claude-plugin/plugin.json', (j) => { j.version = '1.0.0'; }), /version/);
fails('marketplace and plugin names differ', (d) => editJson(d, '.claude-plugin/marketplace.json', (j) => { j.plugins[0].name = 'other'; }), /must equal plugin\.json name/);
fails('components declared twice', (d) => editJson(d, '.claude-plugin/marketplace.json', (j) => { j.plugins[0].skills = ['./.flowchad/skills/']; }), /declare skills in plugin\.json only/);
fails('a root SKILL.md', (d) => fs.writeFileSync(path.join(d, 'SKILL.md'), '---\nname: x\ndescription: y\n---\n'), /repo root/);
fails('a README without the install line', (d) => fs.writeFileSync(path.join(d, 'README.md'), '# x\n'), /missing the install line/);

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
}
