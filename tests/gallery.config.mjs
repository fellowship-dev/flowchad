// gallery.config.mjs — runs gallery.spec.mjs with Playwright's own test runner against one
// flow-mock build. GALLERY is the built folder, FOUND the report with a way to each state.
//
//   GALLERY=built/today FOUND=examples/ready-set-mail/found.json \
//     "$PLAYWRIGHT_DIR/node_modules/.bin/playwright" test -c tests/gallery.config.mjs
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export default {
  testDir: '.',
  testMatch: 'gallery.spec.mjs',
  reporter: 'list',
  workers: 4,
  timeout: 60_000,
  // the fixture `mount` goes to baseURL: the gallery is the build's app.html
  use: { baseURL: pathToFileURL(path.resolve(process.env.GALLERY || '.', 'app.html')).href, viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce' },
};
