#!/usr/bin/env node
// build.mjs — build Ready Set Mail's dashboard around the made-up server, into one
// folder that needs no server of its own. Run it where its packages are installed and
// its own packages/ui is built:
//
//   node build.mjs --app <checkout of fellowship-dev/ready-set-mail> --out <folder>
//
// It writes app.html, app.js and NOTICES.txt. The checkout is not changed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMock, given } from '../../.flowchad/skills/flow-mock/scripts/build.mjs';

// A page in a folder, or in one file, has no address bar to work with: what the app and its
// router read and change there is kept in memory (runtime/address.js, set up in mock.js).
const define = { 'window.location': 'globalThis.flowWindow.location', 'window.history': 'globalThis.flowWindow.history', 'document.defaultView': 'globalThis.flowWindow' };

if (!given('app') || !given('out')) { process.stderr.write('usage: build.mjs --app <checkout> --out <folder>\n'); process.exit(2); }
const app = fs.realpathSync(given('app'));
// Its own packages/ui is under its own licence. The other leaves the text out of the
// package; it was copied from theKashey/react-remove-scroll-bar.
const text = (file) => fs.readFileSync(file, 'utf8').trim();
const texts = { '@ready-set-mail/ui': text(path.join(app, 'LICENSE')), 'react-remove-scroll-bar': text(new URL('licences/react-remove-scroll-bar.txt', import.meta.url)) };
await buildMock({
  app, out: path.resolve(given('out')), name: 'Ready Set Mail',
  entry: fileURLToPath(new URL('entry.js', import.meta.url)),
  boundary: { entry: 'web/src/main.tsx' },
  notices: { app: 'Ready Set Mail (MIT)', texts },
  vite: {
    root: path.join(app, 'web'), define, resolve: { alias: [{ find: /^@web\//, replacement: `${app}/web/src/` }] },
    // a frame without an origin may not load a font from beside the page
    build: { assetsInlineLimit: (file) => /\.woff2$/.test(file) },
  },
});
