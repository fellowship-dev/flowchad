#!/usr/bin/env node
// build-ref.mjs — one example's mockup as it was at a ref of flowchad, around one checkout of
// its app. In flowchad's repository the mockup changes and the app stays put, so the refs the
// action builds are refs of flowchad; the action's refs.mjs gives each as --app:
//
//   EXAMPLE=<folder in examples/> EXAMPLE_APP=<installed checkout> node build-ref.mjs --app <flowchad at a ref> --out <folder>
//
// An app that keeps its mockup in its own repository passes its build.mjs straight to the action.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { given } from '../.flowchad/skills/flow-mock/scripts/build.mjs';

const { EXAMPLE: example, EXAMPLE_APP: app } = process.env;
if (!given('app') || !given('out') || !app || !/^[\w-]+$/.test(example || '')) { process.stderr.write('usage: EXAMPLE=<folder in examples/> EXAMPLE_APP=<checkout> build-ref.mjs --app <flowchad at a ref> --out <folder>\n'); process.exit(2); }
const build = path.join(given('app'), 'examples', example, 'build.mjs');
if (!fs.existsSync(build)) { process.stderr.write(`there is no mockup ${example} at that ref (${build})\n`); process.exit(1); }
const run = spawnSync(process.execPath, [build, '--app', app, '--out', given('out')], { stdio: 'inherit' });
process.exit(run.status ?? 1);
