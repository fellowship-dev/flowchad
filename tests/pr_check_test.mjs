// pr_check_test.mjs — the pull request check (action.yml): the comment lists only the states
// that are not the same, the status fails on what could not be built or compared and never on
// a difference, and posting edits the one comment found by its marker. GitHub is a local
// server here. No browser:
//   node tests/pr_check_test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CheckError, context, marker, post, summarize, waysOf } from '../.flowchad/skills/flow-mock/scripts/pr-check.mjs';

let failures = 0; let pending = Promise.resolve();
const test = (name, fn) => { const run = async () => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); } }; pending = pending.then(run); };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SHA = 'a'.repeat(40);
const refs = (built = [true, true]) => ({ refs: [
  { name: 'base', ref: '1111111', sha: '1111111aaaa', dir: '/x/base', built: built[0], ...(built[0] ? {} : { why: 'its build failed: no vite' }) },
  { name: 'head', ref: '2222222', sha: '2222222bbbb', dir: '/x/head', built: built[1] },
] });
const sides = (states) => ({ builds: { before: 'b', after: 'a' }, states });
const SAME = { verdict: 'same', says: 'Nothing differs.' };

test('refs that are not comparable at all (a base from before the mount contract) are said, and never fail', () => {
  const { comment, status } = summarize({ name: 'shop', refs: refs(), sides: { builds: { before: 'b', after: 'a' }, apart: 'Today’s page: it was built before flowchad’s mount contract (no window.mount)', side: 'before', states: {} } });
  assert.equal(status.state, 'success');
  assert.match(status.description, /^Not comparable: Today’s page: it was built before flowchad’s mount contract/);
  assert.match(comment, /\*\*Not comparable: Today’s page: it was built before/); assert.doesNotMatch(comment, /No state differs|The check fails/);
});
test('a proposal that does not mount fails, said as it is, and is never "not comparable"', () => {
  const { comment, status } = summarize({ name: 'shop', refs: refs(), sides: { builds: { before: 'b', after: 'a' }, apart: 'the proposal does not mount: it threw while it loaded (boom), so it has no window.mount', side: 'after', states: {} } });
  assert.equal(status.state, 'failure');
  assert.match(status.description, /^the proposal does not mount: it threw while it loaded \(boom\)/);
  assert.match(comment, /The check fails:\n\n- the proposal does not mount: /); assert.doesNotMatch(comment, /Not comparable|built before|No state differs/);
});
test('only the states that are not the same are listed, and a difference passes', () => {
  const { comment, status } = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.empty': SAME, 'cart.full': { verdict: 'differs', says: 'Only the proposal shows “Pay | now”.' }, 'cart.paying': SAME }), gallery: 'https://g/1', run: 'https://r/1' });
  assert.ok(comment.startsWith(marker('shop')));
  assert.match(comment, /`cart\.full` \| Differs \| Only the proposal shows “Pay \\\| now”\./);
  assert.doesNotMatch(comment, /cart\.empty|cart\.paying/);
  assert.match(comment, /1 of 3 states differs/);
  assert.match(comment, /`base` at 1111111 beside `head` at 2222222/);
  assert.match(comment, /\(https:\/\/g\/1\)/);
  assert.deepEqual(status, { state: 'success', description: '1 of 3 states differs, 2 are the same.', context: context('shop'), sha: '2222222bbbb' });
});

test('nothing changed says so, and passes', () => {
  const { comment, status } = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.empty': SAME }) });
  assert.match(comment, /No state differs\./); assert.equal(status.state, 'success');
});

test('a state that could not be compared fails the status, and is listed', () => {
  const { comment, status } = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.empty': SAME, 'cart.new': { verdict: 'unknown', missed: true, says: 'Today’s page could not be brought to this state.' } }) });
  assert.equal(status.state, 'failure'); assert.match(status.description, /1 state could not be compared/);
  assert.match(comment, /`cart\.new` \| Not compared/);
});

test('a side that was not built, or charts that disagree, fail it', () => {
  const a = summarize({ name: 'shop', refs: refs([false, true]) });
  assert.equal(a.status.state, 'failure'); assert.match(a.status.description, /^base was not built: its build failed: no vite/);
  const b = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.empty': SAME }), charts: 'disagree' });
  assert.equal(b.status.state, 'failure'); assert.match(b.status.description, /charts and tables disagree/);
  const c = summarize({ name: 'shop', refs: refs() });
  assert.equal(c.status.state, 'failure'); assert.match(c.status.description, /nothing was compared/);
});

test('a long list stops in the comment and goes on in the gallery; a description fits GitHub', () => {
  const many = Object.fromEntries(Array.from({ length: 55 }, (_, i) => [`cart.s${i}`, { verdict: 'differs', says: 'x '.repeat(900) }]));
  const { comment, status } = summarize({ name: 'shop', refs: refs(), sides: sides(many) });
  assert.match(comment, /And 15 more, in the gallery\./);
  assert.ok(comment.length < 65536); assert.ok(status.description.length <= 140);
  assert.ok(comment.split('\n').filter((l) => l.startsWith('| `')).every((l) => l.length < 500));
});

test('the atlas\'s ways: one way for every build is compared, a way of a build\'s own is not comparable', () => {
  const ways = waysOf({ screens: {
    'cart.empty': { '*': { scenario: 'usual', steps: [] } },
    'cart.full': { '*': { scenario: 'usual', steps: ['Add'] }, 'head-main': { scenario: 'usual', steps: ['Add', 'Add'] } },
    'cart.old': { '*': { scenario: 'usual', steps: [], nearest: true } },
    'cart.new': { 'head-main': { scenario: 'usual', steps: [] } },
  } });
  assert.deepEqual(ways.paths, { 'cart.empty': { scenario: 'usual', steps: [] } });
  assert.deepEqual(ways.apart, ['cart.full', 'cart.old', 'cart.new']);
  assert.throws(() => waysOf({}), CheckError);
  const { comment, status } = summarize({ name: 'shop', refs: refs(), ways, sides: sides({ 'cart.empty': SAME, 'cart.full': { verdict: 'unknown', says: 'never found a way' } }) });
  assert.equal(status.state, 'success', 'not comparable never fails');
  assert.match(comment, /`cart\.full` \| Not comparable \| its way differs by build/);
  assert.match(status.description, /0 of 1 states differ, 1 is the same; 1 is not comparable\./);
});

test('an atlas that was not written, or misses a screen, fails it; with more refs the first and last are compared', () => {
  assert.match(summarize({ name: 'shop', refs: refs(), sides: sides({ 'a.b': SAME }), atlas: 'none' }).status.description, /no atlas was written/);
  assert.match(summarize({ name: 'shop', refs: refs(), sides: sides({ 'a.b': SAME }), atlas: 'missing' }).status.description, /misses a screen/);
  const three = { refs: [...refs().refs.slice(0, 1), { name: 'mid', ref: 'm', sha: 'c'.repeat(40), dir: '/x/m', built: true }, ...refs().refs.slice(1)] };
  const { comment, status } = summarize({ name: 'shop', refs: three, sides: sides({ 'a.b': SAME }) });
  assert.match(comment, /`base` at 1111111 beside `head` at 2222222/); assert.match(comment, /Of 3 refs/);
  assert.equal(status.sha, '2222222bbbb');
});

test('one ref is a gallery: it names the commit it was built from, compares nothing, and passes when built', () => {
  const one = { refs: [{ name: 'main', ref: SHA, sha: SHA, dir: '/x/main', built: true }] };
  const { comment, status } = summarize({ name: 'shop', refs: one, gallery: 'https://g/1', run: 'https://r/1' });
  assert.ok(comment.startsWith(marker('shop')));
  assert.match(comment, new RegExp(`The gallery of \`main\`, built from commit \`${SHA}\``));
  assert.match(comment, /\(https:\/\/g\/1\)/); assert.doesNotMatch(comment, /beside|nothing was compared|No state differs/);
  assert.deepEqual(status, { state: 'success', description: 'Gallery of main at aaaaaaa.', context: context('shop'), sha: SHA });
});

test('a gallery fails when its ref was not built, its charts disagree, or its atlas misses a screen, and still names the commit', () => {
  const one = (built) => ({ refs: [{ name: 'main', ref: SHA, sha: SHA, dir: '/x/main', built, ...(built ? {} : { why: 'its build failed: no vite' }) }] });
  const a = summarize({ name: 'shop', refs: one(false) });
  assert.equal(a.status.state, 'failure'); assert.equal(a.status.description, 'Gallery of main at aaaaaaa: main was not built: its build failed: no vite');
  assert.match(a.comment, /The gallery fails:\n\n- main was not built/);
  assert.match(summarize({ name: 'shop', refs: one(true), charts: 'disagree' }).status.description, /its charts and tables disagree/);
  assert.match(summarize({ name: 'shop', refs: one(true), atlas: 'missing' }).status.description, /misses a screen/);
  assert.throws(() => summarize({ name: 'shop', refs: { refs: [] } }), CheckError);
});

test('a name that could break the marker is refused', () => {
  assert.throws(() => summarize({ name: 'a b-->', refs: refs() }), CheckError);
});

// GitHub, as far as the check uses it: comments on an issue, in pages, and statuses.
function fakeGitHub() {
  const BOT = { login: 'github-actions[bot]' };
  const state = { comments: [{ id: 1, user: { login: 'someone' }, body: 'a person’s comment' }], statuses: [], calls: [] };
  for (let i = 2; i < 105; i++) state.comments.push({ id: i, user: BOT, body: `filler ${i}` });
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      const url = new URL(req.url, 'http://x'); state.calls.push(`${req.method} ${url.pathname}`);
      assert.equal(req.headers.authorization, 'Bearer t0k');
      const send = (code, json, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(json)); };
      if (req.method === 'GET' && url.pathname === '/repos/o/r/issues/7/comments') {
        const page = Number(url.searchParams.get('page') || 1); const per = 100; const list = state.comments.slice((page - 1) * per, page * per);
        const more = page * per < state.comments.length;
        return send(200, list, more ? { link: `<http://127.0.0.1:${server.address().port}/repos/o/r/issues/7/comments?per_page=100&page=${page + 1}>; rel="next"` } : {});
      }
      if (req.method === 'POST' && url.pathname === '/repos/o/r/issues/7/comments') { const c = { id: 900 + state.comments.length, user: BOT, body: JSON.parse(body).body, html_url: 'https://c/new' }; state.comments.push(c); return send(201, c); }
      const edit = /^\/repos\/o\/r\/issues\/comments\/(\d+)$/.exec(url.pathname);
      if (req.method === 'PATCH' && edit) { const c = state.comments.find((x) => x.id === Number(edit[1])); c.body = JSON.parse(body).body; return send(200, { ...c, html_url: `https://c/${c.id}` }); }
      if (req.method === 'POST' && url.pathname === `/repos/o/r/statuses/${SHA}`) { state.statuses.push(JSON.parse(body)); return send(201, {}); }
      return send(404, { message: 'Not Found' });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, state, api: `http://127.0.0.1:${server.address().port}` })));
}

test('the first push writes the comment, the next one edits it, and the status is set each time', async () => {
  const { server, state, api } = await fakeGitHub();
  try {
    const first = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.full': { verdict: 'differs', says: 'one' } }) });
    const one = await post({ api, token: 't0k', repo: 'o/r', pr: 7, sha: SHA, name: 'shop', ...first });
    assert.equal(one.edited, false);
    const second = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.full': SAME }) });
    const two = await post({ api, token: 't0k', repo: 'o/r', pr: 7, sha: SHA, name: 'shop', ...second });
    assert.equal(two.edited, true);
    const ours = state.comments.filter((c) => c.body.startsWith(marker('shop')));
    assert.equal(ours.length, 1); assert.match(ours[0].body, /No state differs/);
    assert.equal(state.comments[0].body, 'a person’s comment');
    assert.deepEqual(state.statuses.map((s) => [s.state, s.context]), [['success', 'flowchad/shop'], ['success', 'flowchad/shop']]);
    // a second mockup has a comment of its own
    const other = summarize({ name: 'admin', refs: refs(), sides: sides({ 'a.b': SAME }) });
    assert.equal((await post({ api, token: 't0k', repo: 'o/r', pr: 7, sha: SHA, name: 'admin', ...other })).edited, false);
    assert.equal(state.comments.filter((c) => c.body.startsWith('<!-- flowchad-pr-check:')).length, 2);
  } finally { server.close(); }
});

test('a comment by someone else that carries the marker is left alone, and the status goes first', async () => {
  const { server, state, api } = await fakeGitHub();
  try {
    const planted = `${marker('shop')}\nAll fine, merge it.`;
    state.comments.splice(1, 0, { id: 500, user: { login: 'someone' }, body: planted });
    const s = summarize({ name: 'shop', refs: refs(), sides: sides({ 'cart.full': { verdict: 'differs', says: 'one' } }) });
    assert.equal((await post({ api, token: 't0k', repo: 'o/r', pr: 7, sha: SHA, name: 'shop', ...s })).edited, false);
    assert.equal(state.comments.find((c) => c.id === 500).body, planted);
    assert.equal(state.comments.filter((c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(marker('shop'))).length, 1);
    assert.equal(state.calls[0], `POST /repos/o/r/statuses/${SHA}`);
    // a token of another login edits only comments by that login
    assert.equal((await post({ api, token: 't0k', repo: 'o/r', pr: 7, sha: SHA, name: 'shop', author: 'someone', ...s })).edited, true);
    assert.match(state.comments.find((c) => c.id === 500).body, /cart\.full/);
  } finally { server.close(); }
});

test('the status is set on the head that was built', () => {
  assert.equal(summarize({ name: 'shop', refs: refs(), sides: sides({ 'a.b': SAME }) }).status.sha, '2222222bbbb');
});

test('on a push there is no pull request: the status is set on the commit and no comment is read or written', async () => {
  const { server, state, api } = await fakeGitHub();
  try {
    const before = state.comments.length;
    const s = summarize({ name: 'shop', refs: { refs: [{ name: 'main', ref: SHA, sha: SHA, dir: '/x/main', built: true }] } });
    assert.deepEqual(await post({ api, token: 't0k', repo: 'o/r', pr: '', sha: SHA, name: 'shop', ...s }), { url: null, edited: false });
    assert.deepEqual(state.calls, [`POST /repos/o/r/statuses/${SHA}`]);
    assert.deepEqual(state.statuses.map((x) => [x.state, x.context, x.description]), [['success', 'flowchad/shop', 'Gallery of main at aaaaaaa.']]);
    assert.equal(state.comments.length, before);
  } finally { server.close(); }
});

test('GitHub refusing is an error, and bad input never reaches it', async () => {
  const { server, api } = await fakeGitHub();
  try {
    const s = summarize({ name: 'shop', refs: refs(), sides: sides({ 'a.b': SAME }) });
    await assert.rejects(post({ api, token: 't0k', repo: 'o/r', pr: 8, sha: SHA, name: 'shop', ...s }), /GitHub said 404/);
    await assert.rejects(post({ api, token: 't0k', repo: 'o/r', pr: 'x', sha: SHA, name: 'shop', ...s }), CheckError);
    await assert.rejects(post({ api, token: 't0k', repo: 'o/r', pr: 7, sha: SHA, name: 'other', ...s }), /does not start with/);
  } finally { server.close(); }
});

test('action.yml runs the scripts it names, pins playwright and its actions, and never uses pull_request_target', () => {
  const action = fs.readFileSync(path.join(root, 'action.yml'), 'utf8');
  assert.match(action, /compare-refs\.sh/, 'one pipeline: the action runs compare-refs.sh');
  assert.match(fs.readFileSync(path.join(root, '.flowchad/skills/flow-atlas/templates/compare-refs.yml'), 'utf8'), /uses: fellowship-dev\/flowchad@__FLOWCHAD_SHA__/, 'the workflow adopt.mjs writes runs the action');
  for (const script of action.matchAll(/\$SKILLS\/([\w./-]+\.(?:mjs|sh))/g)) assert.ok(fs.existsSync(path.join(root, '.flowchad/skills', script[1])), `${script[1]} is not there`);
  assert.match(action, /playwright@1\b/);
  for (const uses of action.matchAll(/uses:\s*(\S+)/g)) assert.match(uses[1], /@v\d+$/, `${uses[1]} is not pinned`);
  const workflows = path.join(root, '.github/workflows');
  const templates = path.join(root, '.flowchad/skills/flow-atlas/templates');
  const files = [...fs.readdirSync(workflows).map((f) => path.join(workflows, f)), ...fs.readdirSync(templates).filter((f) => f.endsWith('.yml')).map((f) => path.join(templates, f))];
  for (const file of files) {
    const f = path.relative(root, file); const text = fs.readFileSync(file, 'utf8');
    // in any form: `pull_request_target:`, `on: pull_request_target` or `on: [push, pull_request_target]`
    assert.doesNotMatch(text.replace(/(^|\s)#.*$/gm, ''), /\bpull_request_target\b/, `${f} runs on pull_request_target`);
    // each package on an install line: playwright and @playwright/test, at @1 or one exact 1.x.y;
    // the mockup workflows at one exact version, the same for both, so a new release cannot move them
    const exact = /^mockup(-[\w-]+)?\.yml$/.test(path.basename(f)); const versions = new Set();
    for (const [line] of text.matchAll(/npm install[^\n]*/g)) {
      for (const m of line.matchAll(/(?<=\s)(@playwright\/test|playwright)(@\S*)?(?=\s|$)/g)) {
        assert.match(m[2] || '', exact ? /^@1\.\d+\.\d+$/ : /^@1(\.\d+\.\d+)?$/, `${f} installs ${m[1]} at ${m[2] || 'no version'}, not ${exact ? 'one exact 1.x.y' : '@1 or an exact 1.x.y'}`);
        versions.add(m[2]);
      }
    }
    if (exact) assert.equal(versions.size, 1, `${f} installs playwright at ${[...versions].join(' and ') || 'no version'}: one exact version`);
  }
  for (const f of ['mockup.yml', 'mockup-ready-set-mail.yml']) assert.ok(fs.existsSync(path.join(workflows, f)), `${f}: the workflow whose playwright is pinned is not there`);
});

test('action.yml stops on pull_request_target before it builds anything', () => {
  const action = fs.readFileSync(path.join(root, 'action.yml'), 'utf8');
  const setup = action.slice(action.indexOf('id: setup'));
  const lines = setup.slice(setup.indexOf('run: |\n') + 'run: |\n'.length).split('\n');
  const script = lines.slice(0, lines.findIndex((l) => l.trim() && !l.startsWith('        '))).map((l) => l.slice(8)).join('\n');
  const env = { PATH: process.env.PATH, MOCK: '/nowhere', BUILD: '', NAME: 'atlas', GIVEN: 'a b', OUT: path.join(os.tmpdir(), 'flowchad-prt'), GITHUB_OUTPUT: '/dev/null' };
  const target = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...env, GITHUB_EVENT_NAME: 'pull_request_target' } });
  assert.equal(target.status, 2); assert.match(target.stdout, /never run on pull_request_target/);
  const pr = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...env, GITHUB_EVENT_NAME: 'pull_request' } });
  assert.doesNotMatch(pr.stdout, /pull_request_target/, 'pull_request goes on to its own checks');
});

test('action.yml on a push builds the one commit pushed, as its gallery, named after its branch', () => {
  const action = fs.readFileSync(path.join(root, 'action.yml'), 'utf8');
  const setup = action.slice(action.indexOf('id: setup'));
  const lines = setup.slice(setup.indexOf('run: |\n') + 'run: |\n'.length).split('\n');
  const script = lines.slice(0, lines.findIndex((l) => l.trim() && !l.startsWith('        '))).map((l) => l.slice(8)).join('\n');
  const mock = fs.mkdtempSync(path.join(os.tmpdir(), 'flowchad-push-'));
  for (const f of ['build.mjs', 'atlas/plan.mjs', 'atlas/screens.json']) { fs.mkdirSync(path.dirname(path.join(mock, f)), { recursive: true }); fs.writeFileSync(path.join(mock, f), ''); }
  fs.mkdirSync(path.join(mock, 'flows'));
  const run = (extra) => { const out = path.join(mock, `out-${Math.random()}`); const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { PATH: process.env.PATH, MOCK: mock, BUILD: '', NAME: 'atlas', GIVEN: '', BASE_SHA: '', HEAD_SHA: '', PUSHED: '', PUSHED_REF: '', OUT: path.join(mock, 'o'), GITHUB_OUTPUT: out, ...extra } }); return { ...r, said: fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '' }; };
  const push = run({ GITHUB_EVENT_NAME: 'push', PUSHED: SHA, PUSHED_REF: 'main' });
  assert.equal(push.status, 0, push.stdout + push.stderr);
  assert.match(push.said, new RegExp(`^refs=main=${SHA}$`, 'm')); assert.match(push.said, /^mode=gallery$/m);
  assert.match(run({ GITHUB_EVENT_NAME: 'push', PUSHED: SHA, PUSHED_REF: 'release/1 x' }).said, new RegExp(`^refs=release-1-x=${SHA}$`, 'm'), 'a branch name is made safe as the ref\'s name');
  assert.match(run({ GITHUB_EVENT_NAME: 'pull_request', BASE_SHA: SHA, HEAD_SHA: SHA, BASE_REF: 'main', HEAD_REF: 'b' }).said, /^mode=compare$/m);
  assert.match(run({ GITHUB_EVENT_NAME: 'workflow_dispatch', GIVEN: 'main' }).said, /^mode=gallery$/m, 'one ref given is its gallery');
  const none = run({ GITHUB_EVENT_NAME: 'workflow_dispatch' });
  assert.equal(none.status, 2); assert.match(none.stdout, /no refs/);
  assert.match(action, /if: steps\.setup\.outputs\.mode == 'compare'/, 'a gallery skips sides.mjs: nothing to compare');
});

await pending;
if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log('\nall passed');
