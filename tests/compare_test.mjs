// compare_test.mjs — flow-diff/scripts/compare.mjs: pictures, verdicts between
// two sides, and the page. Node built-ins only: node tests/compare_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SideError, comparePictures, compareSides, namesFrom, readPng, readSide } from '../.flowchad/skills/flow-diff/scripts/compare.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, '.flowchad/skills/flow-diff/scripts/compare.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-'));
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

// Writes a PNG, every row with the given filter, so the reader undoes each one.
function png(width, height, colourAt, { filter = 0, alpha = false, depth = 8 } = {}) {
  const channels = alpha ? 4 : 3; const stride = width * channels;
  const plain = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plain.set([...colourAt(x, y), 255].slice(0, channels), y * stride + x * channels);
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filter;
    for (let i = 0; i < stride; i++) {
      const at = (yy, ii) => (yy < 0 || ii < 0 ? 0 : plain[yy * stride + ii]);
      const a = at(y, i - channels); const b = at(y - 1, i); const c = i < channels ? 0 : at(y - 1, i - channels);
      const p = a + b - c; const near = [a, b, c].reduce((best, v) => (Math.abs(p - v) < Math.abs(p - best) ? v : best), a);
      raw[y * (stride + 1) + 1 + i] = (at(y, i) - [0, a, b, (a + b) >> 1, near][filter]) & 255;
    }
  }
  const chunk = (kind, data) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length, 0); b.write(kind, 4, 'latin1'); data.copy(b, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([depth, alpha ? 6 : 2, 0, 0, 0], 8);
  const data = zlib.deflateSync(raw); const half = data.length >> 1;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', data.subarray(0, half)), chunk('IDAT', data.subarray(half)), chunk('IEND', Buffer.alloc(0))]);
}
const shade = (x, y) => [(x * 7 + y * 3) & 255, (x * y) & 255, (200 - x) & 255];
const grey = () => [128, 128, 128];
const withBox = (left, top, width, height, by = 60) => (x, y) => (x >= left && x < left + width && y >= top && y < top + height ? [128 + by, 128, 128] : [128, 128, 128]);

let made = 0;
function side(name, states, more = {}) {
  const folder = path.join(tmp, `side-${++made}`);
  fs.mkdirSync(folder);
  const listed = Object.entries(states).map(([id, s]) => {
    const shots = {};
    for (const [size, bytes] of Object.entries(s.shots || {})) { shots[size] = `${id}-${size}.png`; fs.writeFileSync(path.join(folder, shots[size]), bytes); }
    return { id, shots, notes: s.notes || {} };
  });
  fs.writeFileSync(path.join(folder, 'side.json'), JSON.stringify({ name, states: listed, ...more }));
  return folder;
}
const phone = (bytes, note) => ({ shots: { phone: bytes }, notes: note ? { phone: note } : {} });
const verdicts = (a, b, pair = '0-1') => Object.fromEntries(compareSides([readSide(a), readSide(b)]).states.map((s) => [s.id, s.pairs[pair].phone.is]));

test('a picture reads the same through every row filter, with and without alpha', () => {
  const plain = readPng(png(23, 17, shade)).rgb;
  assert.deepEqual([...plain.subarray(0, 6)], [0, 0, 200, 7, 0, 199]);
  for (const alpha of [false, true]) for (const filter of [0, 1, 2, 3, 4]) assert.ok(readPng(png(23, 17, shade, { filter, alpha })).rgb.equals(plain), `filter ${filter}, alpha ${alpha}`);
});
test('a file that is no PNG, a cut one and an unsupported one say so', () => {
  assert.throws(() => readPng(Buffer.from('not a picture, but long enough to hold a header'), 'a.png'), /a\.png is not a PNG/);
  const whole = png(40, 40, shade);
  assert.throws(() => readPng(whole.subarray(0, whole.length - 60), 'b.png'), /b\.png is cut short/);
  assert.throws(() => readPng(png(4, 4, grey, { depth: 16 }), 'c.png'), /only 8-bit/);
});
test('the share of changed pixels, and one place per changed part of the screen', () => {
  const base = readPng(png(100, 200, grey));
  const two = readPng(png(100, 200, (x, y) => (y < 100 ? withBox(10, 20, 30, 10) : withBox(50, 150, 20, 20))(x, y)));
  const found = comparePictures(base, two);
  assert.equal(found.share, 700 / 20000);
  assert.deepEqual(found.places, [[0.1, 0.1, 0.3, 0.05], [0.5, 0.75, 0.2, 0.1]]);
});
test('edge smoothing alone is no change; a pixel past it is', () => {
  const base = readPng(png(50, 50, grey));
  assert.equal(comparePictures(base, readPng(png(50, 50, withBox(0, 0, 50, 50, 16)))).share, 0);
  assert.equal(comparePictures(base, readPng(png(50, 50, withBox(3, 3, 1, 1, 17)))).share, 1 / 2500);
});
test('what became of each state, both ways round', () => {
  const a = side('main', { 'f.same': phone(png(9, 9, grey)), 'f.changed': phone(png(9, 9, grey)), 'f.gone': phone(png(9, 9, grey)), 'f.taller': phone(png(9, 9, grey)), 'f.box': { notes: { phone: 'A browser box.' } }, 'f.nothing': {} });
  const b = side('feature', { 'f.same': phone(png(9, 9, grey)), 'f.changed': phone(png(9, 9, withBox(1, 1, 2, 2))), 'f.new': phone(png(9, 9, grey)), 'f.taller': phone(png(9, 12, grey)), 'f.box': phone(png(9, 9, grey)), 'f.nothing': {} });
  assert.deepEqual(verdicts(a, b), { 'f.same': 'same', 'f.changed': 'changed', 'f.gone': 'gone', 'f.taller': 'changed', 'f.box': 'appeared', 'f.nothing': 'missing', 'f.new': 'appeared' });
  assert.deepEqual(verdicts(a, b, '1-0'), { 'f.same': 'same', 'f.changed': 'changed', 'f.gone': 'appeared', 'f.taller': 'changed', 'f.box': 'gone', 'f.nothing': 'missing', 'f.new': 'gone' });
});
test('a note that differs is a change, also under the same picture', () => {
  const a = side('main', { 'f.a': phone(png(9, 9, grey), 'Said after Come in.'), 'f.b': { notes: { phone: 'No screen.' } }, 'f.c': { notes: { phone: 'No screen.' } } });
  const b = side('feature', { 'f.a': phone(png(9, 9, grey)), 'f.b': { notes: { phone: 'A browser box.' } }, 'f.c': { notes: { phone: 'No screen.' } } });
  assert.deepEqual(verdicts(a, b), { 'f.a': 'changed', 'f.b': 'changed', 'f.c': 'same' });
});
test('a drawing is never compared by pixels', () => {
  const a = side('main', { 'f.a': phone(png(9, 9, grey)), 'f.b': { notes: { phone: 'No screen.' } } });
  const b = side('The drawing', { 'f.a': phone(png(9, 9, grey)), 'f.b': phone(png(9, 9, grey)) }, { kind: 'drawing' });
  assert.deepEqual(verdicts(a, b), { 'f.a': 'drawn', 'f.b': 'drawn' });
});
test('a side that names a picture outside its folder, or a state twice, is refused', () => {
  const folder = side('main', { 'f.a': phone(png(9, 9, grey)) });
  const file = path.join(folder, 'side.json');
  fs.writeFileSync(file, JSON.stringify({ name: 'main', states: [{ id: 'f.a', shots: { phone: '../side-1/side.json' } }] }));
  assert.throws(() => readSide(folder), (e) => e instanceof SideError && /not in the folder/.test(e.message));
  fs.writeFileSync(file, JSON.stringify({ name: 'main', states: [{ id: 'f.a' }, { id: 'f.a' }] }));
  assert.throws(() => readSide(folder), /f\.a is there twice/);
});

const FLOW = `# Join
<table><tr><th>Before</th><th>After</th></tr></table>

\`\`\`mermaid
stateDiagram-v2
  state "today.old<br/>The old door" as old
  [*] --> old
\`\`\`

\`\`\`mermaid
stateDiagram-v2
  state "f.b<br/>Second, by name" as b
  state "f.a<br/>First, in the chart" as a
  [*] --> b
  b --> a
\`\`\`
`;
test('names and order come from the chart of the proposal', () => {
  const { title, names } = namesFrom(FLOW, 'join');
  assert.equal(title, 'Join');
  assert.deepEqual([...names], [['f.b', 'Second, by name'], ['f.a', 'First, in the chart']]);
  const one = readSide(side('main', { 'f.a': {}, 'f.x': {}, 'f.b': {} }));
  assert.deepEqual(compareSides([one, one], { names }).states.map((s) => s.id), ['f.b', 'f.a', 'f.x']);
});
test('the command writes a page that holds every picture and cannot be broken out of', () => {
  const a = side('main </script><script>alert(1)</script>', { 'f.a': phone(png(9, 9, grey)) });
  const b = side('feature', { 'f.a': phone(png(9, 9, withBox(0, 0, 3, 3))) });
  const out = path.join(tmp, 'out'); const flow = path.join(tmp, 'join.md');
  fs.writeFileSync(flow, FLOW);
  const ran = spawnSync('node', [SCRIPT, a, b, '--flow-file', flow, '--out', out], { encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /f\.a: phone changed 11\.1%/);
  const page = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(page, /<title>Join<\/title>/);
  assert.ok(!page.includes('alert(1)</script>'));
  const data = JSON.parse(fs.readFileSync(path.join(out, 'compare.json'), 'utf8'));
  for (const s of data.states) for (const one of s.sides) for (const shot of Object.values(one.shots)) { assert.ok(fs.existsSync(path.join(out, shot))); assert.ok(page.includes(shot)); }
});
test('bad input exits 2 with one sentence', () => {
  const ran = spawnSync('node', [SCRIPT, path.join(tmp, 'nowhere'), path.join(tmp, 'nowhere'), '--out', tmp], { encoding: 'utf8' });
  assert.equal(ran.status, 2);
  assert.match(ran.stderr, /^compare: .*side\.json: not found\n$/);
  assert.equal(spawnSync('node', [SCRIPT, tmp], { encoding: 'utf8' }).status, 2);
});

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`${failures} failed`); process.exit(1); }
