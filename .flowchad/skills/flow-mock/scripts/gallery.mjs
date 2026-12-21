// gallery.mjs — the one way a script opens a mockup in a state. A built app.html is a
// gallery as Playwright's component testing has it (version 1.62 on): the page shows
// nothing until `window.mount({ story, props })` is called (runtime/mock.js). Playwright's
// own `mount` fixture goes there the same way, so a test of the app can use the build too.
//
//   const trouble = await mountStory(page, url, { story: 'usual', props: { steps, still: true } });
//
// It resolves with '' once the story is on screen and its steps are done, or with why not.
// Under sides.mjs's clock (clock.mjs) the page's time is moved on until the mount is done.

// A build made before this contract (an older flowchad, such as a pull request's base in
// a repository that moves its pin) has no window.mount, and cannot be brought to a state.
// Such a build is not comparable with one that has it: said with this reason, never a fault.
export const UNMOUNTABLE = 'it was built before flowchad’s mount contract (no window.mount), so no state can be asked of it: build it again with this flowchad to compare it';

// Whether the build at `url` (its app.html) can be mounted: one visit that mounts nothing.
export async function canMount(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page.evaluate(() => typeof window.mount === 'function');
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
  try { return (await Promise.race([mounting.catch((e) => e.message.split('\n')[0]), late])) ?? UNMOUNTABLE; } finally { clearTimeout(timer); }
}
