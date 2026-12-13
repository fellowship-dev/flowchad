// build.mjs — build an app's own client around the made-up server, with the app's
// own build tools, into one folder that needs no server: app.html, app.js, what
// they load and NOTICES.txt. An app's build.mjs calls it:
//
//   await buildMock({ app, out, entry, name, boundary: { … }, notices: { … }, vite: { … } })
//
//   app        the app's checkout, where its packages are installed. Not changed
//   out        the folder to write
//   entry      the mockup's entry.js
//   name       the app's name, for the page's title
//   boundary   for boundary.mjs, without `root`
//   notices    for notices.mjs, without `root`
//   vite       what this app needs on top, such as another root, aliases or env
//
// Run it only where the app's packages may be installed. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { boundary } from './boundary.mjs';
import { notices } from './notices.mjs';

// --app and --out, and whatever else the app's build takes: a folder or file each, or null.
export const given = (name, argv = process.argv) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };

// an ES module of the app's, found the way the app finds it
async function load(app, name) {
  const dir = path.join(app, 'node_modules', name);
  const { exports: e, module, main } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const pick = (x) => (typeof x === 'string' ? x : x && pick(x.import ?? x.default));
  return import(pathToFileURL(path.join(dir, pick(e?.['.'] ?? e) ?? module ?? main)).href);
}

export async function buildMock({ app, out, entry, name, boundary: swap, notices: own, vite: { build: more, ...config } = {} }) {
  const { build } = await load(app, 'vite');
  const { default: react } = await load(app, '@vitejs/plugin-react');
  const { default: tailwind } = await load(app, '@tailwindcss/vite');
  await build({
    root: app, configFile: false, envFile: false, base: './', mode: 'production', publicDir: false, ...config,
    plugins: [boundary({ root: app, ...swap }), react(), tailwind(), notices({ root: app, ...own })],
    build: {
      outDir: out, emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1e6, ...more,
      // one classic script: a sandboxed frame without an origin may not load modules
      rolldownOptions: {
        input: entry,
        output: { format: 'iife', codeSplitting: false, entryFileNames: 'app.js', assetFileNames: 'assets/[name]-[hash][extname]', charset: 'ascii' },
      },
    },
  });
  fs.writeFileSync(path.join(out, 'app.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="connect-src 'none'">
<title>${name}, a mockup</title>
</head>
<body><script src="app.js"></script></body>
</html>
`);
}
