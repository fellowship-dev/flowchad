// compare_test.mjs — flow-diff/scripts/compare.mjs: pictures, verdicts between
// two sides, and the page. Node built-ins only: node tests/compare_test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SideError, comparePictures, compareSides, namesFrom, overall, readPng, readSide } from '../.flowchad/skills/flow-diff/scripts/compare.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, '.flowchad/skills/flow-diff/scripts/compare.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-'));
let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
};

// Writes a PNG, every row with the given filter, so the reader undoes each one.
function png(width, height, colourAt, { filter = 0, alpha = false, depth = 8, interlaced = 0, solid = 255 } = {}) {
  const channels = alpha ? 4 : 3; const stride = width * channels;
  const plain = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plain.set([...colourAt(x, y), solid].slice(0, channels), y * stride + x * channels);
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
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([depth, alpha ? 6 : 2, 0, 0, interlaced], 8);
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
  assert.throws(() => readPng(png(4, 4, grey, { interlaced: 1 }), 'd.png'), /only 8-bit/);
  assert.throws(() => readPng(png(4, 4, grey, { filter: 5 }), 'e.png'), /e\.png is cut short or damaged/);
  const short = png(4, 4, grey); short.writeUInt32BE(5, 20); // says five rows, holds four
  assert.throws(() => readPng(short, 'f.png'), /f\.png is cut short/);
});
test('the share of changed pixels, and one place per changed part of the screen', () => {
  const base = readPng(png(100, 200, grey));
  const two = readPng(png(100, 200, (x, y) => (y < 100 ? withBox(10, 20, 30, 10) : withBox(50, 150, 20, 20))(x, y)));
  const found = comparePictures(base, two);
  assert.equal(found.share, 700 / 20000);
  assert.deepEqual(found.places, [[0.1, 0.1, 0.3, 0.05], [0.5, 0.75, 0.2, 0.1]]);
});
test('places join up to 24 rows apart, and not past that', () => {
  const at = (gap) => comparePictures(readPng(png(10, 80, grey)), readPng(png(10, 80, (x, y) => (y === 5 || y === 5 + gap ? [0, 0, 0] : grey())))).places.length;
  assert.equal(at(24), 1); assert.equal(at(25), 2);
});
test('the smallest change in any one channel is a change', () => {
  const base = readPng(png(50, 50, grey));
  for (const colour of [[129, 128, 128], [128, 129, 128], [128, 128, 127]]) {
    assert.equal(comparePictures(base, readPng(png(50, 50, () => colour))).share, 1, String(colour));
    assert.equal(comparePictures(base, readPng(png(50, 50, (x, y) => (x === 3 && y === 3 ? colour : grey())))).share, 1 / 2500, String(colour));
  }
  assert.equal(comparePictures(base, readPng(png(50, 50, grey))).share, 0);
  // with slack, a colour that is off by no more than that is the same, and one step further is not
  const off = (n) => readPng(png(50, 50, (x, y) => (x === 3 && y === 3 ? [grey()[0], grey()[1] + n, grey()[2]] : grey())));
  assert.equal(comparePictures(base, off(1)).share, 1 / 2500);
  assert.equal(comparePictures(base, off(1), { slack: 1 }).share, 0); assert.equal(comparePictures(base, off(2), { slack: 1 }).share, 1 / 2500);
});
test('see-through pixels are read as laid on white', () => {
  const black = () => [0, 0, 0];
  assert.deepEqual([...readPng(png(1, 1, black, { alpha: true, solid: 0 })).rgb], [255, 255, 255]);
  assert.deepEqual([...readPng(png(1, 1, black, { alpha: true, solid: 102 })).rgb], [153, 153, 153]);
});
test('pictures of different width or height are changed, and say why', () => {
  const base = { 'f.wide': phone(png(9, 9, grey)), 'f.tall': phone(png(9, 9, grey)) };
  const states = compareSides([readSide(side('a', base)), readSide(side('b', { 'f.wide': phone(png(12, 9, grey)), 'f.tall': phone(png(9, 12, grey)) }))]).states;
  for (const s of states) assert.deepEqual(s.pairs['0-1'].phone, { is: 'changed', resized: true }, s.id);
});
test('a change or a gap at one size is never the same overall', () => {
  const both = (p, d) => ({ shots: { phone: png(9, 9, p), desktop: png(12, 9, d) } });
  const a = side('a', { 'f.desktop': both(grey, grey), 'f.same': both(grey, grey), 'f.gap': phone(png(9, 9, grey)), 'f.noted': { notes: { tablet: 'No screen.' } } });
  const b = side('b', { 'f.desktop': both(grey, withBox(0, 0, 2, 2)), 'f.same': both(grey, grey), 'f.gap': phone(png(9, 9, grey)), 'f.noted': { notes: { tablet: 'A box.' } } });
  const { sizes, states } = compareSides([readSide(a), readSide(b)]);
  assert.deepEqual(sizes, ['phone', 'desktop', 'tablet']); // one only a note has, too
  assert.deepEqual(Object.fromEntries(states.map((s) => [s.id, s.is['0-1']])), { 'f.desktop': 'changed', 'f.same': 'missing', 'f.gap': 'missing', 'f.noted': 'changed' });
  const is = (...kinds) => overall(kinds.map((k) => ({ is: k })));
  assert.deepEqual([is('same', 'same'), is('same', 'changed'), is('missing', 'gone'), is('same', 'appeared'), is('same', 'missing'), is('drawn', 'same'), is('missing', 'drawn'), is()], ['same', 'changed', 'changed', 'changed', 'missing', 'drawn', 'drawn', 'missing']);
});
test('what became of each state, both ways round', () => {
  const a = side('main', { 'f.same': phone(png(9, 9, grey)), 'f.changed': phone(png(9, 9, grey)), 'f.gone': phone(png(9, 9, grey)), 'f.taller': phone(png(9, 9, grey)), 'f.box': { notes: { phone: 'A browser box.' } }, 'f.nothing': {} });
  const b = side('feature', { 'f.same': phone(png(9, 9, grey)), 'f.changed': phone(png(9, 9, withBox(1, 1, 2, 2))), 'f.new': phone(png(9, 9, grey)), 'f.taller': phone(png(9, 12, grey)), 'f.box': phone(png(9, 9, grey)), 'f.nothing': {} });
  assert.deepEqual(verdicts(a, b), { 'f.same': 'same', 'f.changed': 'changed', 'f.gone': 'gone', 'f.taller': 'changed', 'f.box': 'appeared', 'f.nothing': 'missing', 'f.new': 'appeared' });
  assert.deepEqual(verdicts(a, b, '1-0'), { 'f.same': 'same', 'f.changed': 'changed', 'f.gone': 'appeared', 'f.taller': 'changed', 'f.box': 'gone', 'f.nothing': 'missing', 'f.new': 'gone' });
});
test('a note that differs is a change, also under the same picture', () => {
  const a = side('main', { 'f.a': phone(png(9, 9, grey), 'Said after Come in.'), 'f.b': { notes: { phone: 'No screen.' } }, 'f.c': { notes: { phone: 'No screen.' } }, 'f.d': { notes: { phone: 'No screen.' } } });
  const b = side('feature', { 'f.d': {}, 'f.a': phone(png(9, 9, grey)), 'f.b': { notes: { phone: 'A browser box.' } }, 'f.c': { notes: { phone: 'No screen.' } } });
  assert.deepEqual(verdicts(a, b), { 'f.a': 'changed', 'f.b': 'changed', 'f.c': 'missing', 'f.d': 'changed' });
});
test('a speck on a large picture is a change in the verdict too', () => {
  const a = side('main', { 'f.a': phone(png(100, 100, grey)) }); const b = side('feature', { 'f.a': phone(png(100, 100, withBox(5, 5, 1, 1, 1))) });
  assert.deepEqual(verdicts(a, b), { 'f.a': 'changed' });
});
test('a third side keeps its own states and sizes, and does not make gaps for the other two', () => {
  const build = (colour) => readSide(side('build', { 'f.a': phone(png(9, 9, colour)) }));
  const drawing = readSide(side('drawing', { 'f.a': { shots: { sketch: png(9, 9, grey) } }, 'f.drawn': { shots: { sketch: png(9, 9, grey) } } }, { kind: 'drawing' }));
  const { sizes, states } = compareSides([build(grey), build(grey), drawing]);
  assert.deepEqual(sizes, ['phone', 'sketch']);
  assert.deepEqual(states.map((s) => [s.id, s.is['0-1'], s.is['0-2'], s.is['2-1']]), [['f.a', 'same', 'drawn', 'drawn'], ['f.drawn', 'missing', 'drawn', 'drawn']]);
  assert.deepEqual(states[0].pairs['0-1'].sketch, { is: 'missing', unused: true });
});
test('a drawing is never compared by pixels', () => {
  const a = side('main', { 'f.a': phone(png(9, 9, grey)), 'f.b': { notes: { phone: 'No screen.' } } });
  const b = side('The drawing', { 'f.a': phone(png(9, 9, grey)), 'f.b': phone(png(9, 9, grey)) }, { kind: 'drawing' });
  assert.deepEqual(verdicts(a, b), { 'f.a': 'drawn', 'f.b': 'drawn' });
  assert.deepEqual(verdicts(a, b, '1-0'), { 'f.a': 'drawn', 'f.b': 'drawn' });
  const told = side('The drawing', { 'f.b': { notes: { phone: 'Not drawn.' } } }, { kind: 'drawing' });
  assert.equal(verdicts(a, told)['f.b'], 'missing');
});
test('a side that names a picture outside its folder, or a state twice, is refused', () => {
  const folder = side('main', { 'f.a': phone(png(9, 9, grey)) });
  const file = path.join(folder, 'side.json');
  fs.writeFileSync(file, JSON.stringify({ name: 'main', states: [{ id: 'f.a', shots: { phone: '../side-1/side.json' } }] }));
  assert.throws(() => readSide(folder), (e) => e instanceof SideError && /not in the folder/.test(e.message));
  fs.writeFileSync(file, JSON.stringify({ name: 'main', states: [{ id: 'f.a' }, { id: 'f.a' }] }));
  assert.throws(() => readSide(folder), /f\.a is there twice/);
});

test('a side.json that is not in the format is refused with a sentence', () => {
  const folder = side('main', { 'f.a': phone(png(9, 9, grey)) });
  const says = (json, what) => { fs.writeFileSync(path.join(folder, 'side.json'), JSON.stringify(json)); assert.throws(() => readSide(folder), (e) => e instanceof SideError && what.test(e.message), JSON.stringify(json)); };
  const state = (s) => ({ name: 'main', states: [{ id: 'f.a', ...s }] });
  says(null, /needs a name and states/); says({ name: 5, states: [] }, /needs a name/); says({ name: 'main' }, /needs a name and states/);
  says({ ...state({}), kind: 'Drawing' }, /kind is build or drawing/);
  says({ ...state({}), commit: 5 }, /commit is a word/);
  says({ name: 'main', states: [null] }, /a state has no id/); says({ name: 'main', states: [{ id: 5 }] }, /a state has no id/);
  says(state({ shot: { phone: 'f.a-phone.png' } }), /f\.a has shot/);
  for (const shots of [{ phone: null }, { phone: 5 }, { '': 'f.a-phone.png' }, ['f.a-phone.png'], null]) says(state({ shots }), /one file name or sentence per size/);
  says(state({ notes: { phone: {} } }), /one file name or sentence per size/);
  says(state({ shots: { phone: 'nowhere.png' } }), /not in the folder/);
  fs.mkdirSync(path.join(folder, 'inner.png')); says(state({ shots: { phone: 'inner.png' } }), /not in the folder/);
  fs.writeFileSync(path.join(tmp, 'outside.png'), png(9, 9, grey)); fs.symlinkSync(path.join(tmp, 'outside.png'), path.join(folder, 'link.png'));
  says(state({ shots: { phone: 'link.png' } }), /not in the folder/);
  const empty = readSide(side('main', { 'f.a': {} }));
  assert.throws(() => compareSides([empty, empty]), /no side has a picture or a note/);
});
test('a file that is no picture is refused also when nothing is compared with it', () => {
  const a = readSide(side('main', { 'f.a': phone(Buffer.from('some words, long enough to be taken for a header')) }));
  assert.throws(() => compareSides([a, readSide(side('feature', { 'f.b': phone(png(9, 9, grey)) }))]), /is not a PNG/);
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
  const one = readSide(side('main', { 'f.a': phone(png(9, 9, grey)), 'f.x': phone(png(9, 9, grey)) }));
  // f.b is in the chart and nobody listed it: first, and missing
  assert.deepEqual(compareSides([one, one], { names }).states.map((s) => [s.id, s.is['0-1']]), [['f.b', 'missing'], ['f.a', 'same'], ['f.x', 'same']]);
});
test('a chart with a state id that cannot be read is refused, not shortened', () => {
  const chart = (line) => `# Sign up\n\n\`\`\`mermaid\nstateDiagram-v2\n  state "signup.form<br/>The form" as form\n  ${line}\n  [*] --> form\n  form --> next\n\`\`\`\n`;
  for (const label of ['signup.code-wrong', 'signup.form.error', 'signup.codeWrong', 'signup.código']) assert.throws(() => namesFrom(chart(`state "${label}<br/>The code" as next`), 'sign-up'), (e) => e instanceof SideError && e.message.includes(`"${label}`), label);
  assert.throws(() => namesFrom(chart('state "signup.form<br/>Again" as next'), 'sign-up'), /signup\.form is drawn twice/);
  for (const label of ['signup.code The code', 'signup.code: the code', 'signup.code (the code)']) assert.ok(namesFrom(chart(`state "${label}" as next`), 'sign-up').names.has('signup.code'), label);
  for (const line of ['state "sign-up.code<br/>The code" as next', 'state "The code" as next', '']) assert.throws(() => namesFrom(chart(line), 'sign-up'), (e) => e instanceof SideError && /^sign-up: no <flow>\.<state> id in "/.test(e.message), line);
  assert.deepEqual([...namesFrom(chart('state "signup.code<br/>The code" as next'), 'sign-up').names.keys()], ['signup.form', 'signup.code']);
  // a choice is no screen, so it needs no id
  assert.deepEqual([...namesFrom(chart('state next <<choice>>\n  next --> form'), 'sign-up').names.keys()], ['signup.form']);
});
test('an empty picture is refused, not the same as another', () => {
  assert.throws(() => readPng(png(0, 0, grey), 'x.png'), /x\.png is an empty picture/);
});
test('one folder given as two sides is refused', () => {
  const a = side('main', { 'f.a': phone(png(9, 9, grey)) });
  const ran = spawnSync('node', [SCRIPT, a, `${a}/`, '--out', path.join(tmp, 'itself')], { encoding: 'utf8' });
  assert.equal(ran.status, 2); assert.match(ran.stderr, /given twice/);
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
  assert.match(ran.stdout, /f\.b: phone missing/);
  assert.ok(!page.includes('alert(1)</script>'));
  const data = JSON.parse(fs.readFileSync(path.join(out, 'compare.json'), 'utf8'));
  for (const s of data.states) for (const one of s.sides) for (const shot of Object.values(one.shots)) { assert.ok(fs.existsSync(path.join(out, shot))); assert.ok(page.includes(shot)); }
  // both sides use the same file name; each keeps its own picture
  const [left, right] = data.states.find((s) => s.id === 'f.a').sides.map((one) => fs.readFileSync(path.join(out, one.shots.phone)));
  assert.ok(left.equals(fs.readFileSync(path.join(a, 'f.a-phone.png'))) && right.equals(fs.readFileSync(path.join(b, 'f.a-phone.png'))));
  assert.equal(spawnSync('node', [SCRIPT, a, b, '--title', 'A & <b>', '--out', out], { encoding: 'utf8' }).status, 0);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<title>A &amp; &lt;b><\/title>/);
});
test('bad input exits 2 with one sentence', () => {
  const ran = spawnSync('node', [SCRIPT, path.join(tmp, 'nowhere'), path.join(tmp, 'nowhere'), '--out', tmp], { encoding: 'utf8' });
  assert.equal(ran.status, 2);
  assert.match(ran.stderr, /^compare: .*side\.json: not found\n$/);
  assert.equal(spawnSync('node', [SCRIPT, tmp], { encoding: 'utf8' }).status, 2);
});

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.log(`${failures} failed`); process.exit(1); }
