#!/usr/bin/env node
// adopt.mjs — start an app's own mockup from one that works: copy a flowchad example (or
// another app's .flowchad/mock) into the app's .flowchad/mock/, with its imports of
// flowchad pointed at the pinned copy CI fetches into .flowchad/flowchad/, add the atlas's
// plan and screens, and the workflow that puts any refs side by side on a pull request and
// publishes main's gallery on every push.
// Nothing the app has is overwritten: a file already there is kept, and said.
//
//   node adopt.mjs --from <example folder> --app <the app's checkout> [--sha <flowchad commit>]
//
// --sha is the flowchad commit the workflow pins: by default the one this file is in.
// Then follow the list it prints: the lines to adapt, in the order to adapt them.
// Exit: 0 done, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';

export class AdoptError extends Error {}

const here = path.dirname(fileURLToPath(import.meta.url));
const skills = path.resolve(here, '../..');
const flowchad = path.resolve(skills, '../..');

// flowchad, as an example in flowchad's repository reaches it, and as the app's copy does.
export const PINNED = '.flowchad/flowchad';
// depth: how many folders below .flowchad/mock/ the file is.
export function repoint(text, depth = 0) {
  const up = '../'.repeat(depth + 1);
  return text.replace(/(['"])(?:\.\.\/)+\.flowchad\/skills\//g, `$1${up}flowchad/.flowchad/skills/`).replace(/(['"])(?:\.\.\/)+LICENSE\1/g, `$1${up}flowchad/LICENSE$1`);
}

const TEXT = /\.(m?js|json|md|txt|patch)$/;

// What goes where: every file of the example, flows and licences with it; its own proposal
// (proposal.mjs and its patches), its atlas, outputs and folders of builds stay out: the app
// starts from the atlas files below.
export function plan(from) {
  const files = [];
  for (const rel of fs.readdirSync(from, { recursive: true }).map(String).sort()) {
    const file = path.join(from, rel);
    if (!fs.statSync(file).isFile() || /(^|\/)(node_modules|built|out|atlas)\//.test(rel) || rel.endsWith('.patch') || /(^|\/)proposal\.mjs$/.test(rel)) continue;
    files.push(rel.split(path.sep).join('/'));
  }
  if (!files.includes('build.mjs')) throw new AdoptError(`${from} has no build.mjs: copy from a mockup (examples/* in flowchad, or an app's .flowchad/mock)`);
  return files;
}

export function workflow(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new AdoptError(`${sha} is not a whole commit id of flowchad`);
  return fs.readFileSync(path.join(skills, 'flow-atlas/templates/compare-refs.yml'), 'utf8').replaceAll('__FLOWCHAD_SHA__', sha);
}

// The atlas's plan for refs: every ref is a build by its name, so it names none.
export function atlasPlan() {
  return `// The words of the atlas of this app's mockup (flowchad's flow-atlas, --mockups). The
// builds are the git refs compare-refs.sh is given, each by its name; the plan names none.
export const title = 'ADAPT: the app, on a phone';
export const intro = 'Each screen is the app’s own components at the ref named above it, around made-up data.';
export const source = 'ADAPT: whose parts these are, under which licence, and where the source is.';
// Flows by the names of their files in ../flows, without .md; any not named come last.
export const order = [];
// Up to five lines a reader needs to catch up: where it stands, what was decided, what is asked.
export const catchup = [];
// The screen of each option of each open decision: { 'D-1': { A: { build: '<ref name>', state: '<id>' }, B: { … } } }.
export const cards = {};
// What the page does not show, and why.
export const gaps = [];
`;
}

export function screens() {
  return `${JSON.stringify({ from: 'ADAPT: the way to each state of the flow files in each build, as flow-mock writes it in found.json. "*" is every build the state does not name.', screens: { 'flow.state': { '*': { scenario: 'usual', steps: [] } } } }, null, 1)}\n`;
}

export function adopt({ from, app, sha, log = () => {} }) {
  const mock = path.join(app, '.flowchad/mock'); const wrote = []; const kept = [];
  const put = (to, text) => {
    if (fs.existsSync(to)) { kept.push(path.relative(app, to)); return; }
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); wrote.push(path.relative(app, to));
  };
  for (const rel of plan(from)) {
    const source = path.join(from, rel); const raw = fs.readFileSync(source);
    put(path.join(mock, rel), TEXT.test(rel) ? repoint(raw.toString('utf8'), rel.split('/').length - 1) : raw);
  }
  put(path.join(mock, 'atlas/plan.mjs'), atlasPlan());
  put(path.join(mock, 'atlas/screens.json'), screens());
  put(path.join(app, '.github/workflows/flowchad.yml'), workflow(sha));
  const ignore = path.join(app, '.gitignore'); const has = fs.existsSync(ignore) ? fs.readFileSync(ignore, 'utf8') : '';
  if (!has.split('\n').includes(`${PINNED}/`)) { fs.writeFileSync(ignore, `${has}${has && !has.endsWith('\n') ? '\n' : ''}${PINNED}/\n`); wrote.push('.gitignore'); }
  for (const w of wrote) log(`  wrote ${w}\n`);
  for (const k of kept) log(`  kept  ${k} (it was there)\n`);
  log(`
Now adapt, in this order (flow-mock/references/setup.md, "In the app's repository"):
  1. .flowchad/mock/build.mjs: the app's own build of its screens, around entry.js. Run with --app <checkout> --out <folder>.
  2. .flowchad/mock/server.js and states.js: the app's calls, its made-up data, and how to tell each state on screen.
  3. .flowchad/mock/flows/: one flow file per flow, each state's id first in its label.
  4. .flowchad/mock/atlas/screens.json: the way to each state; atlas/plan.mjs: title, order, catch up, cards, gaps.
  5. .github/workflows/flowchad.yml: the ADAPT lines, the paths of the screens and what build.mjs needs installed.
     It runs flowchad's action: the atlas, one comment with the states that changed, and the status flowchad/atlas.
     On every push to main it keeps that commit's gallery as the artifact flowchad-atlas, and the status names the commit.
Try it where builds may run (CI, a devbox), with flowchad at the pinned commit in ${PINNED}/:
  bash ${PINNED}/.flowchad/skills/flow-atlas/scripts/compare-refs.sh --app . --mock .flowchad/mock --out out main HEAD
`);
  return { wrote, kept };
}

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  const from = given('from'); const app = given('app');
  if (!from || !app) throw new AdoptError('usage: adopt.mjs --from <example folder> --app <the app\'s checkout> [--sha <flowchad commit>]');
  if (!fs.existsSync(from)) throw new AdoptError(`${from} is not there`);
  if (!fs.existsSync(path.join(app, '.git'))) throw new AdoptError(`${app} is not a git checkout`);
  const sha = given('sha') || execFileSync('git', ['-C', flowchad, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  adopt({ from: path.resolve(from), app: path.resolve(app), sha, log: (t) => process.stdout.write(t) });
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`adopt: ${e instanceof AdoptError ? e.message : e.stack}\n`); process.exitCode = 2; });
}
