#!/usr/bin/env node
// build.mjs — build OpenSEO's client around the made-up server, into one folder
// that needs no server of its own. Run it where OpenSEO's packages are installed:
//
//   node build.mjs --app <checkout of every-app/open-seo> --out <folder> [--plants plants.mjs]
//
// It writes app.html, app.js, their assets and NOTICES.txt. The checkout is not changed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildMock, given } from '../../.flowchad/skills/flow-mock/scripts/build.mjs';
import { texts } from './licences.mjs';

// The sign-in client refuses to start without an http address, and a page opened
// from a folder has none. Its requests are answered in the page anyway.
const EDITS = [{ file: 'src/lib/auth-client.ts', find: 'window.location.origin', replace: '"https://app.invalid"' }];

if (!given('app') || !given('out')) { process.stderr.write('usage: build.mjs --app <checkout> --out <folder> [--plants <file>]\n'); process.exit(2); }
const plants = given('plants') ? (await import(pathToFileURL(path.resolve(given('plants'))).href)).plants : [];

process.env.AUTH_MODE = 'local_noauth'; // no sign-in: the app goes straight to its pages
await buildMock({
  app: fs.realpathSync(given('app')), out: path.resolve(given('out')), name: 'OpenSEO',
  entry: fileURLToPath(new URL('entry.js', import.meta.url)),
  boundary: { entry: 'src/router.tsx', serverFunctions: 'src/serverFunctions', routes: 'src/routes', edits: [...EDITS, ...plants] },
  notices: { app: 'OpenSEO (MIT)', texts },
  vite: { envPrefix: ['VITE_', 'AUTH_MODE'], resolve: { tsconfigPaths: true } },
});
