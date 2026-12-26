#!/usr/bin/env node
// pr-check.mjs — what a pull request's check says of a mockup at its base and its head:
// one comment that lists only the states that are not the same, and a commit status. Of one
// ref (a push to main), what its gallery says: the commit it was built from, and a status.
// The repository's action.yml runs it after flow-atlas's compare-refs.sh and sides.mjs.
//
//   node pr-check.mjs ways --screens <atlas/screens.json> --out <ways.json>
//   node pr-check.mjs summary --name <name> --refs <refs.json> [--sides <sides.json>]
//                     [--ways <ways.json>] [--charts ok|disagree] [--atlas ok|missing|none]
//                     [--gallery <url>] [--run <url>] [--flows-before <folder> --flows-after <folder>]
//                     --out <folder>
//   node pr-check.mjs post --name <name> --comment <comment.md> --status <status.json>
//
// ways turns the atlas's screens.json into what sides.mjs reads: the way under "*" of each
// state, the same in every build. A state with a way of a build's own cannot be compared
// by one way, and is listed as not comparable (ways.json: { paths, apart }).
// summary writes comment.md and status.json ({ state, description, sha }). Of one ref it is
// a gallery: nothing is compared, the comment (the run's summary) names the commit, and the
// status fails only when the ref was not built, its charts and tables disagree, or the atlas
// was not written or misses a screen. Of two or more refs, the first ref
// is the base and the last the head. The status fails when a ref was not built, the
// head's charts and tables disagree, the atlas was not written or misses a screen, or a
// state could not be compared; a state that differs, or is not comparable, never fails it,
// and nor do two refs that are not comparable at all (sides.json's `apart` with side
// "before": a base built before flowchad's mount contract, when the pull request moves
// flowchad's pin). A proposal that does not mount (`apart` of any other side) fails it.
// With the flow files of the first and the last ref (--flows-before, --flows-after), a
// comparison's comment also shows each flow that changed as one colored state diagram, with
// the shortest path to its value moment before and after (flow-diff's chart-diff.mjs). It
// never fails the status, and a gallery leaves it out.
// post sets the commit status on the head's commit (status.json's sha, or HEAD_SHA), then
// finds this check's comment by its marker and its author and edits it, or writes it once.
// Without PR_NUMBER (a push) it sets the status only.
// It reads GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN, PR_NUMBER, COMMENT_AUTHOR
// (default github-actions[bot]) and HEAD_SHA, and prints the comment's address.
// Exit: 0 done (whatever the status says), 1 GitHub refused, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { given, isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { sumOf } from './page.mjs';
import { sectionOf } from '../../flow-diff/scripts/chart-diff.mjs';

export class CheckError extends Error {}

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const marker = (name) => `<!-- flowchad-pr-check:${name} -->`;
export const context = (name) => `flowchad/${name}`;

// A comment holds at most 65536 characters: rows past these are left to the gallery.
const ROWS = 40;
const SAYS = 400;
const VERDICT = { differs: 'Differs', moving: 'Still changing', unknown: 'Not compared', apart: 'Not comparable' };
const APART = 'its way differs by build in atlas/screens.json, so one way cannot bring both sides to it';

// The way to each state that is the same in every build, as sides.mjs reads a report.
export function waysOf(screens) {
  const all = screens?.screens; if (!all || typeof all !== 'object') throw new CheckError('screens.json has no screens: see flow-atlas, "Any refs side by side"');
  const paths = {}; const apart = [];
  for (const [id, by] of Object.entries(all)) {
    const { nearest, ...way } = by?.['*'] || {};
    if (Object.keys(by || {}).length === 1 && by['*'] && !nearest) paths[id] = way; else apart.push(id);
  }
  return { paths, apart };
}

const cell = (text) => String(text ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').replace(/</g, '&lt;').trim();
const cut = (text, most) => (text.length > most ? `${text.slice(0, most).replace(/\s+\S*$/, '')}…` : text);
const short = (sha) => (sha ? String(sha).slice(0, 7) : 'unknown');

// What fails a gallery and a comparison alike: a ref not built, the last ref's charts and
// tables that disagree, an atlas not written or that misses a screen.
function faults(list, charts, atlas) {
  const fails = list.filter((x) => !x.built).map((r) => `${r.name} was not built: ${r.why || 'no reason given'}`);
  if (charts !== 'ok') fails.push(`${list.length === 1 ? 'its' : 'the head’s'} charts and tables disagree (flowfile.mjs --check)`);
  else if (atlas === 'none') fails.push('no atlas was written (compare-refs.sh, in the run)');
  else if (atlas !== 'ok') fails.push('the atlas misses a screen or does not read right (its end, and the run, say what)');
  return fails;
}

// One ref, as a push publishes it: the gallery of that commit, with nothing to compare.
function galleryOf({ name, ref, charts, atlas, gallery, run }) {
  const fails = faults([ref], charts, atlas);
  const state = fails.length ? 'failure' : 'success';
  const said = `Gallery of ${ref.name} at ${short(ref.sha)}`;
  const description = cut(state === 'success' ? `${said}.` : `${said}: ${fails[0]}${fails.length > 1 ? `, and ${fails.length - 1} more` : ''}`, 139);
  const lines = [marker(name), `### Flowchad: ${name}`, '', `The gallery of \`${cell(ref.name)}\`, built from commit \`${ref.sha || 'unknown'}\`.`, ''];
  if (fails.length) lines.push('The gallery fails:', '', ...fails.map((f) => `- ${cell(f)}`), '');
  const links = [gallery && `[the atlas, every state of this commit](${gallery}) (open \`atlas.html\`)`, run && `[the run](${run})`].filter(Boolean);
  if (links.length) lines.push(`See ${links.join(' and ')}.`, '');
  lines.push('<sub>A mockup of the app’s own components around a made-up server, built from one commit. When that commit is not the head of its branch, the gallery lags it.</sub>');
  return { comment: `${lines.join('\n')}\n`, status: { state, description, context: context(name), sha: ref.sha || null } };
}

export function summarize({ name, refs, sides = null, ways = null, charts = 'ok', atlas = 'ok', gallery = null, run = null, flows = '' }) {
  if (!NAME.test(name || '')) throw new CheckError(`"${name}" is not a name for the check: letters, digits, dots, dashes and underscores`);
  const list = refs?.refs; if (!Array.isArray(list) || !list.length) throw new CheckError('refs.json has no refs: make it with refs.mjs');
  if (list.length === 1) return galleryOf({ name, ref: list[0], charts, atlas, gallery, run });
  const lines = [marker(name), `### Flowchad: ${name}`, ''];
  const sidesOf = [list[0], list[list.length - 1]].filter(Boolean).map((r) => `\`${cell(r.name)}\` at ${short(r.sha)}`).join(' beside ');
  const fails = faults(list, charts, atlas);
  let states = []; let sum = null;
  if (sides?.apart && sides.side === 'before') sum = `Not comparable: ${sides.apart}`;
  else if (sides?.apart) fails.push(sides.apart); // only the base may be apart: a proposal that does not mount is a fault
  else if (sides) {
    const apart = new Set(ways?.apart || []);
    states = Object.entries(sides.states || {}).map(([id, s]) => (apart.has(id) ? { id, verdict: 'apart', says: APART } : { id, ...s }));
    const off = states.filter((s) => s.verdict === 'apart').length;
    sum = sumOf(states.filter((s) => s.verdict !== 'apart'));
    if (off) sum = `${sum.replace(/\.$/, '')}; ${off} ${off === 1 ? 'is' : 'are'} not comparable.`;
    const unknown = states.filter((s) => s.verdict === 'unknown').length;
    if (unknown) fails.push(`${unknown} ${unknown === 1 ? 'state' : 'states'} could not be compared`);
  } else if (!fails.length) fails.push('nothing was compared: sides.mjs wrote no sides.json');
  const state = fails.length ? 'failure' : 'success';
  const description = cut(state === 'success' ? sum : `${fails[0]}${fails.length > 1 ? `, and ${fails.length - 1} more` : ''}`, 139);

  lines.push(`${sidesOf}.`, '');
  if (list.length > 2) lines.push(`Of ${list.length} refs, the first and the last are compared; the atlas has them all.`, '');
  if (sum) lines.push(`**${sum}**`, '');
  if (fails.length) lines.push('The check fails:', '', ...fails.map((f) => `- ${cell(f)}`), '');
  const shown = states.filter((s) => s.verdict !== 'same');
  if (shown.length) {
    lines.push('| State | | What |', '|---|---|---|');
    for (const s of shown.slice(0, ROWS)) lines.push(`| \`${cell(s.id)}\` | ${VERDICT[s.verdict] || cell(s.verdict)} | ${cell(cut(String(s.says || ''), SAYS))} |`);
    if (shown.length > ROWS) lines.push('', `And ${shown.length - ROWS} more, in the gallery.`);
    lines.push('');
  } else if (sides && !sides.apart) lines.push('No state differs.', '');
  if (flows) lines.push(flows.trimEnd(), '');
  const links = [gallery && `[the atlas, every state of each ref](${gallery}) (open \`atlas.html\`)`, run && `[the run](${run})`].filter(Boolean);
  if (links.length) lines.push(`See ${links.join(' and ')}.`, '');
  lines.push('<sub>A mockup of the app’s own components around a made-up server, at the base and the head of this pull request. This comment is edited on every push.</sub>');
  const head = list[list.length - 1];
  return { comment: `${lines.join('\n')}\n`, status: { state, description, context: context(name), sha: head?.sha || null } };
}

// GitHub's REST API with the token of the run. `api` is where it is, for a test's own server.
async function call(api, token, method, url, body) {
  const res = await fetch(url.startsWith('http') ? url : `${api}${url}`, {
    method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'flowchad-pr-check' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new CheckError(`GitHub said ${res.status} to ${method} ${url.replace(api, '')}: ${text.slice(0, 200)}`);
  return { json: text ? JSON.parse(text) : null, next: /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || '')?.[1] || null };
}

// The status goes first, so a comment GitHub refuses never leaves the commit without one.
// Only a comment by `author` (the token's own login) is edited: anyone can write the marker.
export async function post({ api, token, repo, pr, sha, name, author = 'github-actions[bot]', comment, status }) {
  const push = pr === null || pr === undefined || pr === '';
  if (!token || !repo || (!push && !/^\d+$/.test(String(pr))) || !/^[0-9a-f]{40}$/.test(sha || '')) throw new CheckError('post needs GITHUB_TOKEN, GITHUB_REPOSITORY, the commit\'s 40-letter id, and PR_NUMBER on a pull request');
  if (!author) throw new CheckError('post needs the author of its comment');
  if (!comment.startsWith(marker(name))) throw new CheckError(`the comment does not start with ${marker(name)}`);
  await call(api, token, 'POST', `/repos/${repo}/statuses/${sha}`, { state: status.state, description: status.description, context: status.context, ...(status.target ? { target_url: status.target } : {}) });
  if (push) return { url: null, edited: false };
  let found = null; let url = `/repos/${repo}/issues/${pr}/comments?per_page=100`;
  while (url && !found) { const page = await call(api, token, 'GET', url); found = page.json.find((c) => c.user?.login === author && typeof c.body === 'string' && c.body.startsWith(marker(name))) || null; url = page.next; }
  const made = found
    ? await call(api, token, 'PATCH', `/repos/${repo}/issues/comments/${found.id}`, { body: comment })
    : await call(api, token, 'POST', `/repos/${repo}/issues/${pr}/comments`, { body: comment });
  return { url: made.json.html_url, edited: !!found };
}

async function main([command, ...argv]) {
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  if (command === 'ways') {
    if (!given('screens', argv) || !given('out', argv)) throw new CheckError('usage: pr-check.mjs ways --screens <atlas/screens.json> --out <ways.json>');
    const ways = waysOf(read(given('screens', argv)));
    fs.writeFileSync(given('out', argv), `${JSON.stringify(ways, null, 1)}\n`);
    process.stdout.write(`${Object.keys(ways.paths).length} states by one way${ways.apart.length ? `; not comparable, a way of a build's own: ${ways.apart.join(', ')}` : ''}\n`);
    return;
  }
  if (command === 'summary') {
    const out = given('out', argv); if (!out || !given('refs', argv)) throw new CheckError('usage: pr-check.mjs summary --name <name> --refs <refs.json> [--sides <sides.json>] [--ways <ways.json>] [--charts ok|disagree] [--atlas ok|missing|none] [--gallery <url>] [--run <url>] [--flows-before <folder> --flows-after <folder>] --out <folder>');
    const maybe = (file) => (file && fs.existsSync(file) ? read(file) : null);
    const { comment, status } = summarize({ name: given('name', argv), refs: read(given('refs', argv)), sides: maybe(given('sides', argv)), ways: maybe(given('ways', argv)), charts: given('charts', argv) || 'ok', atlas: given('atlas', argv) || 'ok', gallery: given('gallery', argv) || null, run: given('run', argv) || null, flows: given('flows-after', argv) ? sectionOf(given('flows-before', argv), given('flows-after', argv)) : '' });
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'comment.md'), comment);
    fs.writeFileSync(path.join(out, 'status.json'), `${JSON.stringify({ ...status, ...(given('run', argv) ? { target: given('run', argv) } : {}) }, null, 1)}\n`);
    process.stdout.write(`${status.state}: ${status.description}\n`);
    return;
  }
  if (command === 'post') {
    const e = process.env;
    const done = await post({ api: e.GITHUB_API_URL || 'https://api.github.com', token: e.GITHUB_TOKEN, repo: e.GITHUB_REPOSITORY, pr: e.PR_NUMBER, sha: read(given('status', argv)).sha || e.HEAD_SHA, name: given('name', argv), author: e.COMMENT_AUTHOR || 'github-actions[bot]', comment: fs.readFileSync(given('comment', argv), 'utf8'), status: read(given('status', argv)) });
    process.stdout.write(done.url ? `${done.edited ? 'edited' : 'wrote'} ${done.url}\n` : 'status only: no pull request\n');
    return;
  }
  throw new CheckError('usage: pr-check.mjs ways|summary|post …');
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`pr-check: ${e.message}\n`); process.exitCode = e instanceof CheckError && /^GitHub said/.test(e.message) ? 1 : 2; });
}
