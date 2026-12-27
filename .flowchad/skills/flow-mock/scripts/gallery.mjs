// gallery.mjs — the one way a script opens a mockup in a state. A built app.html is a
// gallery as Playwright's component testing has it (version 1.62 on): the page shows
// nothing until `window.mount({ story, props })` is called (runtime/mock.js). Playwright's
// own `mount` fixture goes there the same way, so a test of the app can use the build too.
//
//   const trouble = await mountStory(page, url, { story: 'usual', props: { steps, still: true } });
//
// It resolves with '' once the story is on screen and its steps are done, or with why not.
// Under sides.mjs's clock (clock.mjs) the page's time is moved on until the mount is done.

import fs from 'node:fs';

// The runtime has the one copy of this sentence. It is read, not imported: Node warns about
// a .js module outside a package that says it is one, and the runtime is for the page.
const UPGRADE = fs.readFileSync(new URL('../runtime/mock.js', import.meta.url), 'utf8').match(/^const UPGRADE = '(.*)';$/m)[1];

// A build made before this contract (an older flowchad, such as a pull request's base in
// a repository that moves its pin) has no window.mount, and cannot be brought to a state.
// Such a base is not comparable with a head that has it: said with this reason, never a
// fault. The proposal is built by this flowchad, so it must mount: one that does not is
// a fault, said as it is (the proposal does not mount: …), never "built before",
// and with what to change when the app was written before mock.gallery.
export const UNMOUNTABLE = 'it was built before flowchad’s mount contract (no window.mount), so no state can be asked of it: build it again with this flowchad to compare it';
export const NO_MOUNT = 'it has no window.mount: its app never called mock.gallery';
export const proposalFails = (why) => `the proposal does not mount: ${why}. ${UPGRADE}`;

// Why the build at `url` (its app.html) cannot be mounted, or '' when it can: one visit
// that mounts nothing. A page that throws while it loads says what it threw; one that
// loads quietly without window.mount is a build of an older flowchad, unless it is the
// proposal (`proposal`), which is this flowchad's own build.
export async function unmountable(page, url, { proposal = false } = {}) {
  const thrown = []; const heard = (e) => thrown.push(e.message.split('\n')[0]); page.on('pageerror', heard);
  try {
    await page.goto(url, { waitUntil: 'load' });
    if (await page.evaluate(() => typeof window.mount === 'function')) return '';
    if (thrown.length) return `it threw while it loaded (${thrown[0]}), so it has no window.mount`;
    return proposal ? NO_MOUNT : UNMOUNTABLE;
  } finally { page.off('pageerror', heard); }
}

export const storyOf = (way) => ({ story: way.scenario, props: { steps: way.steps } }); // a path, as explore.mjs found it

export async function mountStory(page, url, { story, props = {} }, { timeout = 20_000 } = {}) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const mounting = page.evaluate(async ([story, props]) => {
    if (typeof window.mount !== 'function') return null;
    let said = null; const done = window.mount({ story, props }).then(() => '', (e) => e?.message || String(e)); done.then((t) => { said = t; });
    if (globalThis.flowTime) return (await globalThis.flowTime.started(() => said !== null)) ? said : 'the page did not start';
    return done;
  }, [story, props]);
  let timer;
  const late = new Promise((go) => { timer = setTimeout(() => go(`the page did not come to rest in ${timeout / 1000} seconds`), timeout); });
  try { return (await Promise.race([mounting.catch((e) => e.message.split('\n')[0]), late])) ?? NO_MOUNT; } finally { clearTimeout(timer); }
}
