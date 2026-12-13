// sides_test.mjs — what flow-mock says of two builds of one page, and the page it
// writes for them, without a browser. Node built-ins only: node tests/sides_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstOf, pagesOf, sharesOf, unlike, verdictOf } from '../.flowchad/skills/flow-mock/scripts/sides.mjs';
import { buildId, inline, sumOf } from '../.flowchad/skills/flow-mock/scripts/page.mjs';

let failures = 0;
const test = (name, fn) => { try { fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } };
const el = (tag, name, has = {}) => ({ tag, what: name ? `${tag} “${name}”` : tag, depth: 0, has }); const words = (...list) => list.map((text) => ({ text, depth: 0 }));
const look = (more = {}) => ({ reached: true, why: null, page: words('A'), controls: ['button:Cancel', 'button:Go'], keyboard: null, presses: { 'button:Cancel': 'f.closed', 'button:Go': 'f.saving' }, shows: {}, gaps: [], ...more });

test('two looks that agree in everything are the same, and any one thing is a difference', () => {
  assert.deepEqual(unlike(look(), look(), 0), []);
  assert.deepEqual(unlike(look(), look({ page: words('A', 'Try again') }), 0.1), ['only the proposal shows “Try again”']);
  assert.deepEqual(unlike(look({ page: words('A', 'Old') }), look(), 0.1), ['only today’s page shows “Old”']);
  const says = (a, b) => unlike(look({ page: a }), look({ page: b }), 0)[0];
  assert.equal(says([el('a', 'Billing', { href: '/billing' })], [el('a', 'Billing', { href: '/wrong' })]), 'the same words, but a “Billing” has href “/billing” today and href “/wrong” in the proposal');
  assert.equal(says([el('switch', 'Dark', { checked: '' })], [el('switch', 'Dark')]), 'the same words, but switch “Dark” has checked today and no checked in the proposal');
  assert.equal(says([...words('A'), el('section')], words('A')), 'the same words, but only today’s page has section there');
  assert.equal(says(words('A'), words('A', 'A')), 'the same words, but only the proposal has the words “A” there'); assert.match(says(words('A', 'B'), words('B', 'A')), /another order or grouping/);
  assert.equal(unlike(look({ keyboard: { at: 0, what: 'h1 “Name”' } }), look(), 0)[0], 'the same words, but the keyboard is in the h1 “Name” today and nowhere in the proposal');
  assert.match(unlike(look(), look(), 0.1, true)[0], /drawn differently where one has to scroll: 10\.0%/);
  assert.match(unlike(look(), look(), 0.0001)[0], /drawn differently: under 0\.1%/);
  assert.match(unlike(look(), look(), null)[0], /picture of another size/);
});
const keyed = (presses) => Object.fromEntries(Object.entries(presses).map(([name, to]) => [name.includes(':') ? name : `button:${name}`, to]));
test('pictures that agree in one take of each are the same, and the rest of the screens still count', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((x) => Buffer.from(x));
  assert.deepEqual(sharesOf([[a, a], [b, a]], [[b, a]]), { share: 0, below: true, faint: 0 });
  assert.deepEqual(sharesOf([[a, a]], [[a]]), { share: null, below: false, faint: 0 });
  assert.throws(() => sharesOf([[a, a], [b, a]], [[b, c]])); // not the same: their pictures are read
});
test('that pictures were taken again is said, with how it ended', () => {
  const at = (share, again) => ({ before: look(), after: look(), share, below: false, again });
  const alike = verdictOf({ phone: at(0, 1), desktop: at(0, 0) }); assert.equal(alike.verdict, 'same'); assert.match(alike.says, /On a phone the pictures were a speck apart and were taken again, once: then one of each side were exactly alike\.$/);
  const apart = verdictOf({ phone: at(0, 0), desktop: at(0.0001, 4) }); assert.equal(apart.verdict, 'differs'); assert.match(apart.says, /under 0\.1%.*On a desktop .* 4 times: they never became alike\.$/);
  assert.doesNotMatch(verdictOf({ phone: at(0, 0) }).says, /again/);
});
const pressed = (before, after, more = {}) => ({ before: look({ presses: keyed(before), ...more }), after: look({ presses: keyed(after), ...more }), share: 0 });
const WORKS = { Cancel: 'f.closed', Go: 'f.saving' };
test('a press that is lost on one side only is a difference, though the two look the same', () => {
  const both = pressed({ Cancel: 'lost', Go: 'lost' }, WORKS);
  assert.deepEqual(verdictOf({ phone: both, desktop: both }), { verdict: 'differs', says: 'Press “Cancel” and “Go” with a finger at 390 × 620 or a mouse at 1200 × 800: today the first press is lost, in the proposal it works. At another window size, or scrolled further, that can be otherwise. The two look the same until then.' });
  assert.match(verdictOf({ phone: pressed(WORKS, { ...WORKS, Go: 'lost' }) }).says, /^Press “Go” with a finger at 390 × 620: today it works, in the proposal it is lost\./);
  assert.equal(verdictOf({ phone: pressed({ Go: 'lost' }, { Go: 'lost' }) }).verdict, 'same');
  // a press that arrives and does nothing is no repair
  assert.match(verdictOf({ phone: pressed({ Go: 'lost' }, { Go: 'nothing' }) }).says, /is lost, in the proposal it does nothing/);
  assert.match(verdictOf({ phone: pressed(WORKS, { ...WORKS, Go: 'f.shown' }) }).says, /Press “Go” with a finger at 390 × 620: in the proposal it leads somewhere else/);
});
test('only a press that leads to another state is said to work', () => {
  const says = (to) => verdictOf({ phone: pressed({ Go: 'lost' }, { Go: to }) }).says;
  assert.match(says('f.saving'), /in the proposal it works/); for (const to of ['stays', 'broken', 'away', 'nothing']) assert.doesNotMatch(says(to), /it works/);
  assert.match(verdictOf({ phone: pressed({ Go: 'nothing' }, { Go: 'broken' }) }).says, /today it does nothing, in the proposal it ends in a script error/);
});
test('two presses into one state that show or ask something else there are a difference', () => {
  const one = pressed(WORKS, WORKS); one.before.shows = { 'button:Go': '1' }; one.after.shows = { 'button:Go': '2' };
  assert.match(verdictOf({ phone: one }).says, /Press “Go” with a finger at 390 × 620: in the proposal something else comes of it/);
});
test('what the browser itself says or asks after a press is named', () => {
  const one = pressed({ Go: 'f.saving' }, { Go: 'f.saving' }); one.after.asks = { 'button:Go': ['asks “Sure?”'] };
  assert.match(verdictOf({ phone: one }).says, /^Press “Go” with a finger at 390 × 620: today the browser says nothing, in the proposal the browser asks “Sure\?”\. The two/);
  const two = pressed({ Go: 'stays' }, { Go: 'nothing' }); two.before.asks = { 'button:Go': ['says “Done”'] };
  assert.match(verdictOf({ phone: two }).says, /today the browser says “Done”, in the proposal the browser says nothing; after that, today it changes something but leads to no other state, in the proposal it does nothing/);
});
test('of a very long list the first 200 are pressed, and it is said how many there are', () => {
  const list = Array.from({ length: 230 }, (_, i) => `button:${i}`); const { keys, gaps } = firstOf(list); assert.equal(keys.length, 200); assert.equal(keys.at(-1), 'button:199');
  assert.deepEqual(gaps, ['a press on any but the first 200 of 230 things']); assert.deepEqual(firstOf(list.slice(0, 200)), { keys: list.slice(0, 200), gaps: [] });
});
test('a button and a link of one name are two', () => {
  const controls = ['button:Send', 'link:Send']; const v = verdictOf({ phone: pressed({ 'button:Send': 'lost', 'link:Send': 'f.sent' }, { 'button:Send': 'f.sent', 'link:Send': 'f.sent' }, { controls }) });
  assert.match(v.says, /^Press “Send \(button\)” with a finger at 390 × 620: today the first press is lost, in the proposal it works\./);
});
test('what was not looked at is said, and is never the same', () => {
  const some = pressed(WORKS, { Cancel: 'f.closed' }); assert.equal(verdictOf({ phone: some }).verdict, 'unknown'); assert.match(verdictOf({ phone: some }).says, /Not compared: a press on “Go”, which was not tried \(in the proposal\)/);
  const gap = 'a press on “Go”, which something else lies over'; const one = pressed(WORKS, WORKS); one.before.gaps = [gap]; one.after.gaps = [gap];
  assert.deepEqual(verdictOf({ phone: one, desktop: one }), { verdict: 'unknown', says: `Nothing differs in what could be compared. Not compared: ${gap} (on both sides).` });
  const differs = verdictOf({ phone: { ...one, share: 0.5 } }); assert.equal(differs.verdict, 'differs'); assert.match(differs.says, /Not compared: a press on “Go”/);
});
test('"same" says what was held together', () => {
  assert.equal(verdictOf({ phone: pressed(WORKS, WORKS) }).says, 'The same words, elements and pictures, from top to bottom, and the same comes of a press on each of the 2 things there are to press.');
  assert.equal(verdictOf({ phone: pressed({}, {}) }).says, 'The same words, elements and pictures, from top to bottom. Nothing was pressed.');
});
// Found with a hand: at one window size a finger and a mouse lose the same presses. What
// decides is the window, so it is named, and that another can do otherwise is said.
test('what is lost in one window only is put down to that window, not to finger or mouse', () => {
  const one = pressed({ ...WORKS, Go: 'lost' }, WORKS); const two = pressed({ Cancel: 'lost', Go: 'lost' }, WORKS); const fine = pressed(WORKS, WORKS);
  assert.equal(verdictOf({ phone: one, desktop: two }).says, 'Press “Go” with a finger at 390 × 620 or a mouse at 1200 × 800: today the first press is lost, in the proposal it works. The same goes for “Cancel” with a mouse at 1200 × 800, but not with a finger at 390 × 620. At another window size, or scrolled further, that can be otherwise. The two look the same until then.');
  assert.match(verdictOf({ phone: fine, desktop: one }).says, /^Press “Go” with a mouse at 1200 × 800: today the first press is lost, in the proposal it works\. Not so with a finger at 390 × 620\. At another window size/);
  assert.match(verdictOf({ phone: one, desktop: fine }).says, /^Press “Go” with a finger at 390 × 620: .*Not so with a mouse at 1200 × 800\. At another window size/);
  assert.doesNotMatch(verdictOf({ phone: pressed({ Go: 'nothing' }, WORKS) }).says, /another window size/);
});
test('a difference at one size is a difference, and says where', () => {
  const same = { before: look(), after: look(), share: 0 };
  assert.match(verdictOf({ phone: same, desktop: { ...same, share: 0.25 } }).says, /drawn differently: 25\.0% of the picture \(on a desktop only\)\./);
  assert.equal(verdictOf({ phone: same, desktop: same }).verdict, 'same');
});
test('a page that was still changing is neither the same nor different, and says what was due', () => {
  const at = (more, page) => ({ before: look(more), after: look({ ...more, ...(page ? { page } : {}) }), share: 0 }); const due = { still: 'a timer every 3 s' };
  assert.deepEqual(verdictOf({ phone: at(due), desktop: at({}) }), { verdict: 'moving', says: 'Same when read, but this page was still changing (a timer every 3 s): look at both, and press on each to let its timers run.' });
  const apart = verdictOf({ phone: at(due, words('B')) }); assert.equal(apart.verdict, 'moving'); assert.equal(apart.apart, true); assert.equal(apart.says, 'Different when read, while still changing (a timer every 3 s): look at both, and press on each to let its timers run. When read the proposal showed “B”. When read today’s page showed “A”.');
  assert.doesNotMatch(verdictOf({ phone: at(due, [...words('A'), el('section')]) }).says, /only the proposal/i);
  const gap = verdictOf({ phone: at({ ...due, gaps: ['x'] }) }); assert.equal(gap.verdict, 'unknown'); assert.match(gap.says, /still changing \(a timer every 3 s\).*Not compared: x/);
});
test('a press after which the page still changes takes nothing from what was found at rest', () => {
  const one = (to, more) => { const l = pressed(WORKS, { ...WORKS, ...to }, more); for (const s of [l.before, l.after]) s.stills = { 'button:Go': 'a worker' }; return verdictOf({ phone: l }); };
  assert.equal(one({}).says, 'Same when read, but after a press on “Go” this page was still changing (a worker): look at both, and press on each to let its timers run.');
  const loose = one({ Go: 'nothing' }); assert.equal(loose.verdict, 'moving'); assert.match(loose.says, /^Different when read, after a press on “Go”, while still changing \(a worker\): look at both, .* timers run\. Press “Go”/);
  const sure = one({ Cancel: 'nothing' }); assert.equal(sure.verdict, 'differs'); assert.match(sure.says, /^Press “Cancel”.*it does nothing\. .*After a press on “Go” the page was still changing when read \(a worker\)/);
});
test('the sum counts what differs, what was still changing and what is the same apart', () => {
  const all = [['same'], ['same'], ['moving'], ['moving', true], ['differs'], ['unknown']].map(([verdict, apart]) => ({ verdict, apart }));
  assert.equal(sumOf(all), '1 of 6 states differs, 2 were still changing when read (1 read differently), 1 could not be compared, 2 are the same.'); assert.equal(sumOf(all.slice(0, 2)), '0 of 2 states differ, 2 are the same.');
});
test('a state that one side cannot reach is never the same', () => {
  const lost = { reached: false, why: 'it is in f.shown' };
  for (const [before, after, who] of [[look(), lost, /^The proposal could not be/], [lost, look(), /^Today’s page could not be/], [lost, lost, /^Neither page could be/]]) {
    const v = verdictOf({ phone: { before: look(), after: look(), share: 0 }, desktop: { before, after, share: null } });
    assert.equal(v.verdict, 'unknown'); assert.equal(v.missed, true); assert.match(v.says, who); assert.match(v.says, /it is in f\.shown/);
  }
});

const here = path.dirname(fileURLToPath(import.meta.url)); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sides-'));
const put = (f, text) => { const to = path.join(tmp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); return to; };
const run = (...args) => spawnSync(process.execPath, [path.join(here, '../.flowchad/skills/flow-mock/scripts/page.mjs'), ...args], { cwd: tmp, encoding: 'utf8' });
for (const s of ['b', 'a']) { put(`${s}/app.html`, s); put(`${s}/NOTICES.txt`, 'N'); }
put('flows/f.md', '# F\n\n```mermaid\nstateDiagram-v2\n    state "f.one<br/>One" as one\n    state "f.two<br/>Two" as two\n    [*] --> one\n    one --> two : Go\n```\n');
put('plan.mjs', 'export const title = "T"; export const intro = ""; export const left = ""; export const source = "S"; export const search = "What it is"; export const calls = {};');
put('report.json', JSON.stringify({ paths: { 'f.one': { scenario: 'x', steps: [] } }, findings: [] }));
const WAY = { scenario: 'x', steps: [] }; const ONE = { verdict: 'same', says: 'x', path: WAY }; const sides = (states) => put('sides.json', JSON.stringify({ builds: { before: buildId(path.join(tmp, 'b')), after: buildId(path.join(tmp, 'a')) }, states }));
const ALL = ['--flows', 'flows', '--plan', 'plan.mjs', '--report', 'report.json']; const TWO = ['--before', 'b', '--after', 'a', '--sides', 'sides.json', '--out', 'out', ...ALL];

test('the page of two builds holds both, the list and what was found', () => {
  sides({ 'f.one': ONE, 'f.two': { verdict: 'unknown', missed: true, says: 'y', path: null } });
  const r = run(...TWO); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /0 of 2 states differ, 1 could not be compared, 1 is the same/);
  assert.equal(fs.readFileSync(path.join(tmp, 'out/before/app.html'), 'utf8'), 'b'); assert.equal(fs.readFileSync(path.join(tmp, 'out/after/app.html'), 'utf8'), 'a');
  const html = fs.readFileSync(path.join(tmp, 'out/index.html'), 'utf8'); assert.match(html, /"id":"f\.two"[^}]*"verdict":"unknown"/); assert.doesNotMatch(html, /https?:\/\//);
  assert.match(html, /In the other states nothing was pressed/); // what "Same" does not say
  assert.match(html, /with a finger at 390 × 620 and with a mouse at 1200 × 800/); assert.match(html, /it is “Still changing”\. Not seen: keys, /);
});
test('one file holds both builds and their licences, and a build that loads more is refused', () => {
  sides({ 'f.one': ONE, 'f.two': { verdict: 'same', says: 'x', path: null } }); const r = run(...TWO, '--one-file', 'one.html'); assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(path.join(tmp, 'one.html'), 'utf8'); assert.match(html, /"notices":\[\["Licences",null,"N"\]\]/); assert.match(html, /"apps":\{"before":"b","after":"a"\}/);
  put('i/app.html', '<link rel="stylesheet" href="app.css"><script defer src="./app.js"></script>'); put('i/app.css', 'p{}'); put('i/app.js', "a('<!--$&</script>')"); put('i/NOTICES.txt', 'N');
  assert.equal(inline(path.join(tmp, 'i')), "<style>p{}</style><script defer>a('\\x3c!--$&\\x3c/script>')</script>");
  put('i/assets/pic.svg', ''); assert.throws(() => inline(path.join(tmp, 'i')), /cannot be one file, it also loads assets.pic\.svg/);
});
test('what was found on another way to a state, or of a state that is not listed, is refused', () => {
  const two = { verdict: 'same', says: 'x', path: null }; const refused = (states, why) => { sides(states); const r = run(...TWO); assert.equal(r.status, 2, r.stdout); assert.match(r.stderr, why); };
  sides({ 'f.one': ONE, 'f.two': two }); assert.equal(run(...TWO).status, 0);
  const report = fs.readFileSync(path.join(tmp, 'report.json'), 'utf8'); put('report.json', '{"paths":{},"findings":[]}'); refused({ 'f.one': ONE, 'f.two': two }, /f\.one was found on another way/); put('report.json', report);
  refused({ 'f.one': { ...ONE, path: { scenario: 'x', steps: [{ do: 'time' }] } }, 'f.two': two }, /another way/); refused({ 'f.one': { verdict: 'same', says: 'x' }, 'f.two': two }, /another way/);
  refused({ 'f.one': ONE, 'f.two': two, 'f.old': two }, /f\.old, which these flow files do not have/);
});
test('what was found of other builds, or not of every state, is refused', () => {
  sides({ 'f.one': ONE }); assert.match(run(...TWO).stderr, /nothing was found of f\.two/);
  sides({ 'f.one': ONE, 'f.two': { verdict: 'same', says: 'x', path: null } }); put('a/app.html', 'changed'); const r = run(...TWO); assert.equal(r.status, 2); assert.match(r.stderr, /made from another build/);
});
test('the page of one build is written as before', () => {
  const r = run('--page', 'b', ...ALL); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /2 states, 1 to go to/); assert.match(fs.readFileSync(path.join(tmp, 'b/index.html'), 'utf8'), /id="flaw"/);
  assert.equal(run('--page', 'b', '--before', 'b', ...ALL).status, 2);
});
{
  let open = 0; let most = 0; const made = []; const browser = { newContext: async () => { most = Math.max(most, ++open); const c = { newPage: async () => ({ addInitScript: async () => {} }), close: async () => { open--; } }; made.push(c); return c; } };
  const pages = pagesOf(browser, 3, 0); const done = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => pages({}, false, async () => { await new Promise((go) => setTimeout(go, 2)); if (i % 5 === 0) throw new Error('x'); })));
  test('no more pages are open at once than asked for, each in a context of its own, and all are closed', () => { assert.equal(most, 3); assert.equal(made.length, 20); assert.equal(open, 0); assert.equal(done.filter((d) => d.status === 'rejected').length, 4); });
}

console.log(failures ? `\n${failures} sides test(s) failed` : '\nall sides tests passed');
process.exitCode = failures ? 1 : 0;
