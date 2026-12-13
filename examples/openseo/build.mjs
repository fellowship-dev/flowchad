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
import { boundary } from '../../.flowchad/skills/flow-mock/scripts/boundary.mjs';
import { notices } from '../../.flowchad/skills/flow-mock/scripts/notices.mjs';
import { texts } from './licences.mjs';

// The sign-in client refuses to start without an http address, and a page opened
// from a folder has none. Its requests are answered in the page anyway.
const EDITS = [{ file: 'src/lib/auth-client.ts', find: 'window.location.origin', replace: '"https://app.invalid"' }];

const here = path.dirname(fileURLToPath(import.meta.url));
const given = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1]; };
if (!given('app') || !given('out')) { process.stderr.write('usage: build.mjs --app <checkout> --out <folder> [--plants <file>]\n'); process.exit(2); }
const root = fs.realpathSync(given('app'));
const outDir = path.resolve(given('out'));
const plants = given('plants') ? (await import(pathToFileURL(path.resolve(given('plants'))).href)).plants : [];

// an ES module of the app's, found the way the app finds it
const load = async (name) => {
  const dir = path.join(root, 'node_modules', name);
  const { exports: e, module, main } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const pick = (x) => (typeof x === 'string' ? x : x && pick(x.import ?? x.default));
  return import(pathToFileURL(path.join(dir, pick(e?.['.'] ?? e) ?? module ?? main)).href);
};
const { build } = await load('vite');
const { default: react } = await load('@vitejs/plugin-react');
const { default: tailwind } = await load('@tailwindcss/vite');

process.env.AUTH_MODE = 'local_noauth'; // no sign-in: the app goes straight to its pages
await build({
  root, configFile: false, envFile: false, base: './', mode: 'production', publicDir: false,
  envPrefix: ['VITE_', 'AUTH_MODE'],
  resolve: { tsconfigPaths: true },
  plugins: [boundary({ root, entry: 'src/router.tsx', serverFunctions: 'src/serverFunctions', routes: 'src/routes', edits: [...EDITS, ...plants] }), react(), tailwind(), notices({ root, app: 'OpenSEO (MIT)', texts })],
  build: {
    outDir, emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1e6,
    // one classic script: a sandboxed frame without an origin may not load modules
    rolldownOptions: {
      input: path.join(here, 'entry.js'),
      output: { format: 'iife', codeSplitting: false, entryFileNames: 'app.js', assetFileNames: 'assets/[name]-[hash][extname]', charset: 'ascii' },
    },
  },
});

fs.writeFileSync(path.join(outDir, 'app.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="connect-src 'none'">
<title>OpenSEO, a mockup</title>
</head>
<body><script src="app.js"></script></body>
</html>
`);
