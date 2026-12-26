// one_file_test.mjs — packing a page of two builds into one file: what is turned, what is
// refused and what is warned of, without a browser. Node built-ins only:
//   node tests/one_file_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Script } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dataIn, fillTemplate } from '../.flowchad/skills/flow-diff/scripts/compare.mjs';
import { PackError, asTheFix, packBuild, packPage } from '../.flowchad/skills/flow-mock/scripts/one-file.mjs';
import { write } from './one_file_pages.mjs';

let failures = 0; const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'one-file-')); let made = 0;
const folder = (files) => { const dir = path.join(tmp, `f${++made}`); for (const [name, text] of Object.entries(files)) { const to = path.join(dir, name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); } return dir; };
const HTML = '<!doctype html><html><head><title>A</title></head><body><script src="app.js"></script></body></html>'; const JS = 'window.parent.postMessage(1, "*");';
const build = (files) => packBuild(folder({ 'app.html': HTML, 'app.js': JS, 'NOTICES.txt': 'none', ...files }), 'before');
const scriptsOf = (html) => [...html.matchAll(/<script>\n([\s\S]*?)<\/script>/g)].map((m) => m[1]);

test('what page.mjs fills a page with is read back as it was', () => {
  const template = path.join(folder({ 't.html': '<title></title>\n<script>\nconst DATA = /*DATA*/null;\nconst DATAS = 1;\n</script>' }), 't.html');
  const data = { a: 'const DATA = {};\n</script>', b: '  “x” $& \\', c: [1, null] };
  assert.deepEqual(dataIn(fillTemplate(template, 'A', data)), data); assert.equal(dataIn('<p>const DATA = 1'), null); assert.equal(dataIn('const DATA = {;'), null);
});

const dir = write(path.join(tmp, 'small')); const packed = packPage(dir);
test('a page that page.mjs wrote becomes one file that asks for nothing and has no frame', () => {
  assert.deepEqual(packed.warnings, []); const [data, before, after, runtime, ...more] = scriptsOf(packed.html); assert.equal(more.length, 0); for (const s of [data, before, after, runtime]) new Script(s);
  const shell = packed.html.replace(/<script>[\s\S]*?<\/script>/g, ''); assert.doesNotMatch(shell, /<iframe|<link|\ssrc=/); assert.equal(packed.html.match(/<script/g).length, 4);
  const { html, files, contents } = new Function(`${data}; return FLOW;`)();
  assert.match(html.before, /<link rel="stylesheet" href="flow-file:app\.css">/); assert.doesNotMatch(html.before, /<script/);
  assert.equal(files.before['app.css'], files.after['app.css'], 'a file that is the same in both is in there twice'); assert.notEqual(files.before['assets/more.css'], files.after['assets/more.css']);
  for (const text of contents) assert.doesNotMatch(text, /url\((?!"data:)/); assert.match(before, /new __flow\.File\("assets\/more\.css", document\.baseURI\)/);
});
test('every answer of sides.mjs comes through, and what was measured stays as it was said', () => {
  const { data } = new Function(`${scriptsOf(packed.html)[0]}; return FLOW;`)(); const states = data.groups.flatMap((g) => g.states);
  assert.deepEqual(['differs', 'moving', 'unknown', 'same'].map((v) => states.find((s) => s.verdict === v)?.says), ['Only the fix shows “the proposal”.', 'Same when read, but this page was still changing (a timer every 5 s): look at both.', 'Not compared: something.', 'The same words.']);
  assert.match(data.sum, /1 was still changing when read, 1 could not be compared/); assert.match(scriptsOf(packed.html)[3], /moving: 'Still changing', unknown: 'Not compared'/);
  assert.equal(asTheFix('The proposal could not; in the proposal “The proposal” is “the proposal” (in the proposal)'), 'The fix could not; in the fix “The proposal” is “the proposal” (in the fix)');
});
test('the ways to the page around it are turned, and nothing else of that name', () => {
  const { app } = build({ 'app.js': 'window.parent.a; self . top; globalThis?.location.href; document.location = "/x"; my.window.parent; x.location; window.parents; $window.top; const { top } = box; let location = 1;' });
  assert.match(app, /\n__flow\.parent\.a; __flow\.top; __flow\.location\.href; __flow\.location = "\/x"; my\.window\.parent; x\.location; window\.parents; \$window\.top;/);
});
test('what would end a script early does not', () => {
  const js = `${JS} const a = "</script><!-- x"; globalThis.got = a;`; const { app } = build({ 'app.js': js }); assert.doesNotMatch(app, /<\/script|<!--/);
  const was = globalThis.parent; new Function(`return (${app})`)()({ parent: { postMessage() {} } }); assert.equal(globalThis.got, '</script><!-- x'); globalThis.parent = was;
});
test('pictures and fonts go in, from where the style sheet that names them lies', () => {
  const { html, files } = build({ 'app.html': HTML.replace('<title>', "<link rel=stylesheet href='css/a.css?v=1'><link rel=icon href=/x.ico><title>").replace('<body>', '<body><img src="p.png" alt="">'), 'css/a.css': "/* url(no.png) */ a { background: url( '../p.png' ) } b { background: url(\"data:image/svg+xml,<svg fill='url(#a)'/>\") }", 'p.png': 'P' });
  assert.equal(files['css/a.css'], "/* url(no.png) */ a { background: url(\"data:image/png;base64,UA==\") } b { background: url(\"data:image/svg+xml,<svg fill='url(#a)'/>\") }");
  assert.match(html, /href="flow-file:css\/a\.css"/); assert.match(html, /<img src="data:image\/png;base64,UA==" alt="">/); assert.doesNotMatch(html, /x\.ico/);
});

const tag = (text) => ({ 'app.html': HTML.replace('<body>', `<body>${text}`) });
const REFUSED = {
  'a module script': [{ 'app.html': HTML.replace('<script', '<script type="module"') }, /script of the type module/],
  'several scripts': [tag('<script src="b.js"></script>'), /has 2 scripts/],
  'no script': [{ 'app.html': '<body></body>' }, /has 0 scripts/],
  'a script in the page': [{ 'app.html': '<body><script>1</script></body>' }, /script written in it/],
  'a script by its address': [{ 'app.html': HTML.replace('app.js', 'https://cdn.test/app.js') }, /asks for https:\/\/cdn\.test\/app\.js/],
  'a script that is not there': [{ 'app.html': HTML.replace('app.js', 'b.js') }, /asks for b\.js, which is not in the folder/],
  'code that only a module may hold': [{ 'app.js': `${JS} export const a = import.meta.url;` }, /app\.js cannot be packed as a classic script/],
  'a style sheet by its address': [tag('<link rel="stylesheet" href="//fonts.test/a.css">'), /asks for \/\/fonts\.test\/a\.css/],
  'an @import': [{ ...tag('<link rel="stylesheet" href="a.css">'), 'a.css': '@import "b.css";' }, /a\.css has an @import/],
  'a font by its address': [{ ...tag('<link rel="stylesheet" href="a.css">'), 'a.css': 'a { src: url(https://fonts.test/a.woff2) }' }, /a\.css asks for https:\/\/fonts\.test/],
  'a picture by its address': [tag('<img src="https://img.test/a.png">'), /asks for https:\/\/img\.test/],
  'a picture that is not there': [tag('<img src="a.png">'), /asks for a\.png, which is not in the folder/],
  'several pictures for one place': [tag('<img srcset="a.png 2x">'), /has a srcset/],
  'a frame': [tag('<iframe src="b.html"></iframe>'), /has a frame/],
  'a <base>': [tag('<base href="/app/">'), /has a <base>/],
  'a file the script names in another way': [{ 'app.js': `${JS} img.src = "assets/a.png";`, 'assets/a.png': 'P' }, /app\.js names assets\/a\.png in a way that cannot be packed/],
  'a file the script names by its last part': [{ 'app.js': `${JS} img.src = base + "a.png";`, 'assets/a.png': 'P' }, /names assets\/a\.png in a way/],
};
for (const [what, [files, says]] of Object.entries(REFUSED)) test(`refused: ${what}`, () => assert.throws(() => build(files), (e) => e instanceof PackError && e.message.startsWith('before/') && says.test(e.message) || assert.fail(e.message)));

const WARNED = {
  'custom elements': [{ 'app.js': `${JS} customElements.define('x-a', A);` }, /customElements\.define: an element keeps the class/],
  'a registered property': [{ 'app.js': `${JS} CSS.registerProperty({});` }, /CSS\.registerProperty/],
  'the browser’s database': [{ 'app.js': `${JS} indexedDB.open('a');` }, /indexedDB: where the host allows it/],
  'the browser’s cache': [{ 'app.js': `${JS} caches.open('a');` }, /caches: /],
  'a service worker': [{ 'app.js': `${JS} navigator.serviceWorker.register('a');` }, /serviceWorker\.register/],
  'a shared worker': [{ 'app.js': `${JS} new SharedWorker('a');` }, /SharedWorker/],
  'what lies over all': [{ 'app.js': `${JS} d.showModal();` }, /may lie over the bar/],
  'shadow trees': [{ 'app.js': `${JS} d.attachShadow({});` }, /attachShadow/],
  'document.write': [{ 'app.js': `${JS} document.write('a');` }, /would wipe the page/],
  'a bare location': [{ 'app.js': `${JS} location = '/a';` }, /does not count as leaving/],
  'a script loaded later': [{ 'app.js': `${JS} const f = () => import('./b.js');` }, /may load another one/],
  'a media query on the height': [{ ...tag('<link rel="stylesheet" href="a.css">'), 'a.css': '@media (max-height: 600px) { a { top: 0 } }' }, /counts the bar too/],
  'a script that does not say where it is': [{ 'app.js': '1;' }, /never says window\.parent/],
  'handlers in the page': [tag('<button onclick="go()">'), /handlers written into its tags/],
  'a file that nothing names': [{ 'app.js.map': '{}' }, /app\.js\.map is left out/],
};
for (const [what, [files, says]] of Object.entries(WARNED)) test(`warned of: ${what}`, () => { const { warnings } = build(files); assert.equal(warnings.length, 1, warnings.join('\n')); assert.match(warnings[0], says); });
test('nothing is warned of in a build that has none of it', () => assert.deepEqual(build({ ...tag('<link rel="stylesheet" href="a.css">'), 'a.css': '@media (min-width: 600px) { a { height: 5px } }' }).warnings, []));
test('the page itself says what is not looked after', () => {
  const at = write(path.join(tmp, 'warned'), undefined, (put) => { for (const key of ['a', 'b']) fs.appendFileSync(path.join(tmp, 'warned', key, 'app.js'), '\nvoid "x.showModal()";'); put('x', ''); });
  const { html, warnings } = packPage(at); assert.equal(warnings.length, 2); assert.match(html, /Not looked after in this file: its script has showModal/);
});
test('the page says what only the fix has, and that the two have another viewport each', () => {
  const at = write(path.join(tmp, 'uneven'), undefined, (put) => { const fix = path.join(tmp, 'uneven', 'a'); fs.appendFileSync(path.join(fix, 'app.js'), '\nvoid "x.showModal()";'); const app = path.join(fix, 'app.html'); fs.writeFileSync(app, fs.readFileSync(app, 'utf8').replace(/<meta name="viewport"[^>]*>|(?=<\/head>)/, '<meta name="viewport" content="width=500">')); put('x', ''); });
  const { html, warnings } = packPage(at); assert.equal(warnings.length, 2, warnings.join('\n')); assert.match(html, /Not looked after in this file: its script has showModal[^"]*another viewport tag each/);
});
test('the file closes itself to the network and to frames, wherever it is opened', () => assert.match(packed.html, /<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; frame-src 'none'; form-action 'none'">/));

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills/flow-mock/scripts/one-file.mjs');
const run = (page, out) => spawnSync(process.execPath, [script, '--page', page, '--out', out], { encoding: 'utf8' });
test('findings of other builds, unknown ones and pages of one build are refused, and nothing is written', () => {
  const copy = (name, change) => { const to = path.join(tmp, name); fs.cpSync(dir, to, { recursive: true }); change(to); return to; }; const index = (to, fn) => fs.writeFileSync(path.join(to, 'index.html'), fn(fs.readFileSync(path.join(to, 'index.html'), 'utf8')));
  const other = run(copy('other', (to) => fs.appendFileSync(path.join(to, 'after/app.js'), '\n1;')), path.join(tmp, 'x.html')); assert.equal(other.status, 2); assert.match(other.stderr, /after\/ is not the build that .* speaks of/);
  assert.throws(() => packPage(copy('word', (to) => index(to, (t) => t.replace('"verdict":"moving"', '"verdict":"odd"')))), /says “odd” of c\.builtins/);
  assert.throws(() => packPage(copy('one', (to) => index(to, (t) => t.replace('"compared":', '"other":')))), /not a page of two builds/); assert.throws(() => packPage(tmp), /not a page of two builds/);
  assert.throws(() => packPage(copy('older', (to) => index(to, (t) => t.replace('"builds":', '"was":')))), /does not say which builds/); assert.equal(fs.existsSync(path.join(tmp, 'x.html')), false);
  const good = run(dir, path.join(tmp, 'deep/x.html')); assert.equal(good.status, 0, good.stderr); assert.match(good.stdout, /two builds and \d+ states in one file of 0\.\d MB, 0 warnings/); assert.equal(fs.readFileSync(path.join(tmp, 'deep/x.html'), 'utf8'), packed.html);
  const missing = spawnSync(process.execPath, [script, '--page', dir], { encoding: 'utf8' });
  assert.equal(missing.status, 2); assert.match(missing.stderr, /usage/);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} one file test(s) failed` : '\nall one file tests passed');
process.exitCode = failures ? 1 : 0;
