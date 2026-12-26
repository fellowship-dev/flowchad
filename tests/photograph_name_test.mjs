// photograph_name_test.mjs — photograph.mjs writes --name into side.json: the
// fallback only when the flag is absent, the supplied words when it is there,
// and no fallback when the flag is present with no value.
//
//   PLAYWRIGHT_DIR=/path/with/node_modules node tests/photograph_name_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scripts = path.join(ROOT, '.flowchad/skills/flow-mock/scripts');
const runtime = fs.readFileSync(path.join(scripts, '../runtime/mock.js'), 'utf8').replace(/^export /gm, '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'photograph-name-'));
const put = (f, text) => { const to = path.join(tmp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); return to; };

put('b/app.html', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><h1>App</h1><div id="root"></div><script>${runtime}
const mock = installMock({ reads: { load: () => ['An item'] }, writes: {}, data: () => null, scenarios: { usual() {} }, onPage: () => true, regions: { f: {
  'f.loading': (see) => see.sees('#root', 'Wait'), 'f.shown': (see) => see.sees('li') } } });
const root = document.querySelector('#root');
const load = () => { root.innerHTML = '<p>Wait</p>'; mock.call('load').then(() => { root.innerHTML = '<ul><li>An item</li></ul>'; }); };
mock.gallery({ render: load });
</script></body>`);
put('b/NOTICES.txt', 'none');
put('flows/f.md', `# F

\`\`\`mermaid
stateDiagram-v2
    state "f.loading<br/>The loading" as loading
    state "f.shown<br/>The shown" as shown
    [*] --> loading
    loading --> shown : answers
\`\`\`
`);
put('plan.mjs', 'export const title = "Tiny"; export const intro = ""; export const left = "Gone."; export const source = "S"; export const search = "A tiny list that loads."; export const calls = { load: "load the list" };\n');
put('report.json', JSON.stringify({ findings: [], paths: { 'f.loading': { scenario: 'usual', steps: [] }, 'f.shown': { scenario: 'usual', steps: [{ do: 'answer', call: 'load' }] } } }));

const page = spawnSync(process.execPath, [path.join(scripts, 'page.mjs'), '--page', 'b', '--flows', 'flows', '--plan', 'plan.mjs', '--report', 'report.json'], { cwd: tmp, encoding: 'utf8', env: process.env });
assert.equal(page.status, 0, page.stderr);

const photograph = (out, ...more) => spawnSync(process.execPath, [path.join(scripts, 'photograph.mjs'), '--page', 'b', '--out', out, ...more], { cwd: tmp, encoding: 'utf8', env: process.env });
const nameOf = (out) => JSON.parse(fs.readFileSync(path.join(tmp, out, 'side.json'), 'utf8')).name;

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };

test('absent --name writes the fallback', () => {
  const r = photograph('absent'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(nameOf('absent'), 'The mockup');
});
test('supplied --name writes those words', () => {
  const r = photograph('supplied', '--name', 'Pony'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(nameOf('supplied'), 'Pony');
});
test('present --name with no value does not take the fallback', () => {
  const r = photograph('bare', '--name'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.equal(nameOf('bare'), undefined);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} photograph name test(s) failed` : '\nall photograph name tests passed');
process.exitCode = failures ? 1 : 0;
