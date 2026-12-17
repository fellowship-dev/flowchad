#!/usr/bin/env node
// refs.mjs — one flow-mock build of an app for each of several git refs: any branch, tag
// or commit (main, develop, staging, a feature branch, HEAD), each built from a worktree of
// its own, so the checkout itself is not changed. Every side of a comparison is a ref.
//
//   node refs.mjs --app <git checkout> --build <build.mjs> --out <folder> --ref [<name>=]<ref>...
//
// <build.mjs> is the app's own mockup build, run as every example's is:
// `node <build.mjs> --app <worktree of the ref> --out <out>/<name>`, from the folder this
// is run in, so the same build makes every side. A ref the checkout does not know is
// looked for as origin/<ref>, then fetched from origin. The name is the ref with anything
// but letters, digits, dots, dashes and underscores made a dash, unless one is given.
// Writes <out>/refs.json: { refs: [{ name, ref, sha, dir, built, why? }] }, in the order given.
// Exit: 0 every ref built, 1 some did not (refs.json says why), 2 bad input. Node built-ins only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';

export class RefError extends Error {}

const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// "[name=]ref" as given on the command line, checked before git sees it.
export function parseRef(given) {
  const [named, ref] = given.includes('=') ? given.split(/=(.*)/s) : [null, given];
  if (!REF.test(ref || '') || ref.includes('..') || ref.endsWith('.lock')) throw new RefError(`"${ref}" is not a ref this takes: a branch, tag or commit`);
  const name = named ?? ref.replace(/[^A-Za-z0-9._-]+/g, '-');
  if (!NAME.test(name)) throw new RefError(`"${name}" is not a name for a build: letters, digits, dots, dashes and underscores`);
  return { name, ref };
}

export function parseRefs(list) {
  const refs = list.map(parseRef);
  if (refs.length < 1) throw new RefError('give at least one --ref');
  const seen = new Set();
  for (const r of refs) { if (seen.has(r.name)) throw new RefError(`two refs are named ${r.name}: give one a name, --ref <name>=<ref>`); seen.add(r.name); }
  return refs;
}

const git = (app, args) => execFileSync('git', ['-C', app, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const known = (app, ref) => { try { return git(app, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]); } catch { return null; } };

// The commit a ref stands for: here, as origin's branch, or fetched from origin.
export function resolve(app, ref) {
  const here = known(app, ref) || known(app, `origin/${ref}`);
  if (here) return here;
  try { git(app, ['fetch', '--quiet', '--no-tags', 'origin', ref]); } catch (e) { throw new RefError(`${ref} is not in ${app} nor on its origin: ${String(e.stderr || e.message).trim().split('\n')[0]}`); }
  return git(app, ['rev-parse', '--verify', 'FETCH_HEAD^{commit}']);
}

export function buildRefs({ app, build, out, refs, log = () => {} }) {
  fs.mkdirSync(out, { recursive: true });
  const made = [];
  for (const { name, ref } of refs) {
    const dir = path.join(out, name); const one = { name, ref, sha: null, dir, built: false };
    let tree = null;
    try {
      one.sha = resolve(app, ref);
      fs.rmSync(dir, { recursive: true, force: true });
      tree = fs.mkdtempSync(path.join(os.tmpdir(), `flowchad-ref-${name}-`));
      git(app, ['worktree', 'add', '--detach', '--quiet', tree, one.sha]);
      const run = spawnSync(process.execPath, [build, '--app', tree, '--out', dir], { encoding: 'utf8', env: process.env });
      if (run.status !== 0) throw new RefError(`its build failed: ${(run.stderr || run.stdout).trim().split('\n').slice(-3).join(' / ')}`);
      if (!fs.existsSync(path.join(dir, 'app.html'))) throw new RefError(`its build wrote no app.html in ${dir}`);
      one.built = true;
    } catch (e) { one.why = e instanceof RefError ? e.message : String(e.stderr || e.message).trim().split('\n')[0]; }
    finally { if (tree) { try { git(app, ['worktree', 'remove', '--force', tree]); } catch { fs.rmSync(tree, { recursive: true, force: true }); } } }
    log(`${name}: ${ref}${one.sha ? ` at ${one.sha.slice(0, 7)}` : ''}${one.built ? '' : `, not built: ${one.why}`}\n`);
    made.push(one);
  }
  if (made.some((r) => r.sha)) try { git(app, ['worktree', 'prune']); } catch { /* nothing to prune */ }
  fs.writeFileSync(path.join(out, 'refs.json'), `${JSON.stringify({ refs: made }, null, 1)}\n`);
  return made;
}

async function main(argv) {
  const refs = []; let app = null; let build = null; let out = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ref') refs.push(argv[++i] || '');
    else if (argv[i] === '--app') app = argv[++i];
    else if (argv[i] === '--build') build = argv[++i];
    else if (argv[i] === '--out') out = argv[++i];
    else throw new RefError(`unknown option ${argv[i]}`);
  }
  if (!app || !build || !out) throw new RefError('usage: refs.mjs --app <git checkout> --build <build.mjs> --out <folder> --ref [<name>=]<ref>...');
  if (!fs.existsSync(build)) throw new RefError(`${build} is not there`);
  const made = buildRefs({ app: path.resolve(app), build: path.resolve(build), out: path.resolve(out), refs: parseRefs(refs), log: (t) => process.stdout.write(t) });
  if (made.some((r) => !r.built)) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`refs: ${e instanceof RefError ? e.message : e.stack}\n`); process.exitCode = 2; });
}
