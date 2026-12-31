// readme_test.mjs — the README's first screen (everything before the first "## " heading)
// says, in this order: the tagline and the practice in the words decided for them (D-14),
// the picture of the Pony before and after a change, the command that needs no install,
// the install line every doc uses and the skills CLI line, first value with no browser, and the practice named. The
// README's counts of the rules are those of the rule files. The README's try-it block is pinned to one exact command; other files are not checked for it.
// Then each check is shown to fail on a broken copy. No dependencies:
//   node tests/readme_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installLines } from './manifest_test.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The wording decided on December 20, 2026 (D-14). Change it here only with a new decision.
export const WORDING = [
  ['the tagline', "<strong>Your tests pass. Your users don't.</strong>"],
  ['the call to act', 'Walk your flows before they do.'],
  ['the subline', 'Flowchad walks every change like a first-time user and shows the exact screen where people drop off.'],
];
export const PRACTICE = '**Flow-Driven Development:** the flow is the spec, the walk is the test, and real usage is the judge.';
export const PICTURE = 'docs/images/pony-before-after.png';
export const LIMIT = 300 * 1024;
// The bash block after TRY_INTRO is this line and nothing else. npm 12 fails without the flag (EALLOWGIT).
export const TRY_INTRO = 'Try it on any React app, with nothing to install:';
export const TRY = 'npx --allow-git=all github:Fellowship-dev/flowchad path/to/your/app';
const PLUGIN = /claude plugin install [\w-]+ --marketplace [\w./-]+/g;

// Every Markdown file a reader or an agent is sent to for installing.
const docs = (root) => ['README.md', 'CLAUDE.md', ...fs.readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)]
  .filter((f) => fs.existsSync(path.join(root, f)));

// Returns a list of problems; empty means the first screen is as decided.
export function checkReadme(root) {
  const errors = [];
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const cut = readme.search(/^## /m);
  const first = (cut < 0 ? readme : readme.slice(0, cut)).replace(/<!--[\s\S]*?-->/g, ''); // what a reader sees
  const plugin = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'), 'utf8'));
  const { install, skills } = installLines(plugin);

  // One plugin install command across the docs, and it is the one for this plugin.
  const commands = new Map();
  for (const f of docs(root)) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(PLUGIN)) commands.set(m[0], [...(commands.get(m[0]) ?? []), f]);
  for (const [cmd, files] of commands) if (cmd !== install) errors.push(`${[...new Set(files)].join(', ')}: "${cmd}" differs from the install line "${install}"`);

  const alt = first.match(new RegExp(`<img src="${PICTURE.replace(/[.]/g, '\\.')}"[^>]*\\salt="([^"]*)"`));
  const order = [
    ...WORDING,
    ['the picture', alt ? alt[0] : null],
    ['the try-it command, before anything to install', TRY],
    ['the install line', install],
    ['the skills CLI line', skills],
    ['first value with no browser', '`/flow-scan`'],
    ['the practice', PRACTICE],
  ];
  let at = -1;
  for (const [name, text] of order) {
    const i = text === null ? -1 : first.indexOf(text);
    if (i < 0) errors.push(`README.md first screen: ${name} is missing${text ? ` ("${text}")` : ''}`);
    else if (i < at) errors.push(`README.md first screen: ${name} comes before what it should follow`);
    else at = i;
  }
  if (alt && alt[1].trim().length < 60) errors.push('README.md: the picture\'s alt text must say what differs between the two sides');

  const [, afterIntro = ''] = readme.split(`\n${TRY_INTRO}\n`);
  const block = afterIntro.match(/^```bash\n([\s\S]*?)^```$/m)?.[1];
  if (block !== `${TRY}\n`) errors.push(`README.md: the try-it block must be exactly "${TRY}", got ${JSON.stringify(block ?? null)}`);

  const file = path.join(root, PICTURE);
  if (!fs.existsSync(file)) errors.push(`${PICTURE}: missing`);
  else {
    const png = fs.readFileSync(file);
    if (!png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) errors.push(`${PICTURE}: not a PNG`);
    if (png.length > LIMIT) errors.push(`${PICTURE}: ${Math.round(png.length / 1024)} KB, over ${LIMIT / 1024} KB`);
  }
  return errors;
}

// The numbers the README gives for the rule set, counted in the rule files.
const RULES = path.join(ROOT, '.flowchad/skills/flow-walk/rules');
export function countRules(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && !['README.md', 'CHANGELOG.md'].includes(f));
  const rules = files.flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/^### (?=[A-Z0-9]+-\d)/m).slice(1).map((r) => [f, r]))
    .filter(([, r]) => !/^- \*\*Retired:\*\*/m.test(r))
    .map(([file, r]) => ({ file, id: r.match(/^\S+/)[0], basis: (r.match(/^- \*\*Basis:\*\*.*$/gm) ?? []).join('\n') }));
  const cited = rules.filter((r) => /https?:/.test(r.basis));
  return { rules: rules.length, groups: new Set(rules.map((r) => r.file)).size, cited: cited.length, both: cited.filter((r) => /FN-\d/.test(r.basis)).length,
    field: rules.filter((r) => !cited.includes(r)).map((r) => r.id).sort() };
}
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];
// Reads the two sentences of the rules section, as a reader sees them, and compares every number and id.
export function checkCounts(readme, c) {
  const text = readme.replace(/<!--[\s\S]*?-->/g, '').split(/^## /m).find((part) => part.startsWith('Opinionated Rules'))?.replace(/\s+/g, ' ') ?? '';
  const one = (name, re) => { const all = [...text.matchAll(re)]; return all.length === 1 ? all[0].slice(1) : `${name}: found ${all.length} times`; };
  const ids = (list) => list.split(/[,\s]+/).filter(Boolean).sort().join(' ');
  const errors = [];
  const same = (name, got, want) => { if (typeof got === 'string' || got.join('|') !== want.join('|')) errors.push(`README.md: ${name} should be ${want.join(', ')}, got ${typeof got === 'string' ? got : got.join(', ')}`); };
  same('rules and groups', one('the count', /: (\d+) today, in (\w+) groups \(/g), [String(c.rules), WORDS[c.groups] ?? String(c.groups)]);
  const basis = one('the basis', /Today (\d+) rules rest on a cited source \((\d+) of them also on field notes\) and (\d+) on field notes alone \(([^)]*)\)/g);
  same('cited, both, field alone and their ids', typeof basis === 'string' ? basis : [...basis.slice(0, 3), ids(basis[3])], [String(c.cited), String(c.both), String(c.field.length), c.field.join(' ')]);
  return errors;
}

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

test('the first screen is as decided', () => {
  const errors = checkReadme(ROOT);
  assert.deepEqual(errors, [], errors.join('\n'));
});

// Each check must fail on a broken copy: a guard that cannot fail proves nothing.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-'));
let n = 0;
const brokenCopy = (mutate) => {
  const dir = path.join(tmp, String(n++));
  for (const p of ['README.md', 'CLAUDE.md', 'docs', '.claude-plugin']) fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true });
  mutate(dir);
  return checkReadme(dir);
};
const edit = (dir, rel, fn) => { const f = path.join(dir, rel); fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8'))); };
const fails = (name, mutate, pattern) => test(`fails: ${name}`, () => {
  const errors = brokenCopy(mutate);
  assert.ok(errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${errors.join('\n') || '(none)'}`);
});

test('an unchanged copy passes', () => assert.deepEqual(brokenCopy(() => {}), []));
fails('the tagline reworded', (d) => edit(d, 'README.md', (s) => s.replace("Your users don't.", 'Your users do not.')), /the tagline is missing/);
fails('the subline reworded', (d) => edit(d, 'README.md', (s) => s.replace('the exact screen', 'the screen')), /the subline is missing/);
fails('the practice reworded', (d) => edit(d, 'README.md', (s) => s.replace('real usage is the judge', 'users are the judge')), /the practice is missing/);
fails('the install line changed in the README only', (d) => edit(d, 'README.md', (s) => s.replaceAll('--marketplace Fellowship-dev/flowchad', '--marketplace someone/flowchad')), /differs from the install line|the install line is missing/);
fails('a doc that drifts from the install line', (d) => edit(d, 'docs/workflows.md', (s) => s.replace('claude plugin install flowchad --marketplace Fellowship-dev/flowchad', 'claude plugin install flowchad-skills --marketplace Fellowship-dev/flowchad')), /docs\/workflows\.md: .* differs/);
fails('the install line below the first screen', (d) => edit(d, 'README.md', (s) => s.replace(/```bash\nclaude plugin install[^\n]*\n/, '```bash\n').replace('## Getting Started\n', '## Getting Started\n\nclaude plugin install flowchad --marketplace Fellowship-dev/flowchad\n')), /the install line is missing/);
fails('installing before trying', (d) => edit(d, 'README.md', (s) => { const block = s.match(/```bash\nclaude plugin install[\s\S]*?```\n/)[0]; return s.replace(block, '').replace(TRY_INTRO, () => `${block}\n${TRY_INTRO}`); }), /the install line comes before/);
fails('installing before trying, with the command hidden above', (d) => edit(d, 'README.md', (s) => { const block = s.match(/```bash\nclaude plugin install[\s\S]*?```\n/)[0]; return `<!-- ${TRY} -->\n${s.replace(block, '').replace(TRY_INTRO, () => `${block}\n${TRY_INTRO}`)}`; }), /the install line comes before/);
fails('no skills CLI line', (d) => edit(d, 'README.md', (s) => s.replace(/npx skills add [^\n]*# other agents[^\n]*\n/, '')), /the skills CLI line is missing/);
fails('the practice before the tagline', (d) => edit(d, 'README.md', (s) => `${PRACTICE}\n\n${s.replace(PRACTICE, '')}`), /comes before|the practice is missing/);
const tryIt = (name, block) => fails(`the try-it command ${name}`, (d) => edit(d, 'README.md', (s) => s.replace(`\`\`\`bash\n${TRY}\n\`\`\`\n`, () => block)), /the try-it block must be exactly/);
const fenced = (body) => `\`\`\`bash\n${body}\n\`\`\`\n`;
tryIt('without the flag', fenced(TRY.replace(' --allow-git=all', '')));
tryIt('with the flag after the package', fenced(`${TRY.replace(' --allow-git=all', '')} --allow-git=all`));
tryIt('only in a sentence', `Do not run \`${TRY}\` here.\n`);
tryIt('with a second command below it', fenced(`${TRY}\nnpx github:Fellowship-dev/flowchad .`));
tryIt('split with a backslash', fenced(TRY.replace(' github:', ' \\\n  github:')));
fails('the picture missing', (d) => fs.rmSync(path.join(d, PICTURE)), /pony-before-after\.png: missing/);
fails('alt text that says nothing', (d) => edit(d, 'README.md', (s) => s.replace(/(src="docs\/images\/pony-before-after\.png"[^>]*\salt=")[^"]*"/, '$1Screenshot"')), /alt text/);
fails('a picture too large', (d) => { fs.mkdirSync(path.join(d, 'docs/images'), { recursive: true }); fs.writeFileSync(path.join(d, PICTURE), Buffer.concat([fs.readFileSync(path.join(ROOT, PICTURE)), Buffer.alloc(LIMIT)])); }, /over 300 KB/);

const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
test('the counts of the rules are those of the rule files', () => assert.deepEqual(checkCounts(readme, countRules(RULES)), []));
test('fails: a rule and a group added without the README; retired, neither counts', () => {
  const dir = path.join(tmp, 'rules');
  fs.cpSync(RULES, dir, { recursive: true });
  const added = '### NEW-01 · One more\n\n- **Basis:** field — FN-0001, FN-0002.\n';
  fs.writeFileSync(path.join(dir, 'new.md'), added);
  const was = countRules(RULES), now = countRules(dir);
  assert.deepEqual([now.rules, now.groups, now.field.includes('NEW-01')], [was.rules + 1, was.groups + 1, true]);
  assert.equal(checkCounts(readme, now).length, 2);
  fs.writeFileSync(path.join(dir, 'new.md'), `${added}- **Retired:** 9.0.0 — not needed.\n`);
  assert.deepEqual(countRules(dir), was);
});
const wrong = (name, from, to) => test(`fails: ${name}`, () => {
  const broken = readme.replace(from, to);
  assert.notEqual(broken, readme);
  assert.equal(checkCounts(broken, countRules(RULES)).length, 1);
});
wrong('a wrong count, with the right one in a comment', /: (\d+) today,\s+in (\w+) groups \(/, (m) => `: 45 today, in ten groups (<!-- ${m} -->`);
wrong('a wrong id that begins like the right one', 'PATH-04,', 'PATH-040,');
wrong('an id too many', 'PATH-04,', 'PATH-04, PATH-05,');

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
