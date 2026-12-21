#!/usr/bin/env node
// build-ref.mjs — this mockup as it was at a ref of flowchad, around one checkout of Ready Set
// Mail. In flowchad's repository the mockup changes and the app stays put, so a pull request's
// base and head are refs of flowchad; the action's refs.mjs gives each as --app:
//
//   READY_SET_MAIL=<installed checkout> node build-ref.mjs --app <flowchad at a ref> --out <folder>
//
// An app that keeps its mockup in its own repository passes its build.mjs straight to the action.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { given } from '../../.flowchad/skills/flow-mock/scripts/build.mjs';

const app = process.env.READY_SET_MAIL;
if (!given('app') || !given('out') || !app) { process.stderr.write('usage: READY_SET_MAIL=<checkout> build-ref.mjs --app <flowchad at a ref> --out <folder>\n'); process.exit(2); }
const build = path.join(given('app'), 'examples/ready-set-mail/build.mjs');
if (!fs.existsSync(build)) { process.stderr.write(`there is no mockup of Ready Set Mail at that ref (${build})\n`); process.exit(1); }
const run = spawnSync(process.execPath, [build, '--app', app, '--out', given('out')], { stdio: 'inherit' });
process.exit(run.status ?? 1);
