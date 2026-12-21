// gallery.spec.mjs — a flow-mock build is a gallery as Playwright's component testing has
// it (1.62 on): its own `mount` fixture opens the build at every state the report has a way
// to, with no help from flowchad. Run by gallery.config.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { test, expect } = createRequire(path.join(process.env.PLAYWRIGHT_DIR || process.cwd(), 'noop.js'))('@playwright/test');
const { paths } = JSON.parse(fs.readFileSync(process.env.FOUND, 'utf8'));
const lit = (page) => page.evaluate(async () => { await globalThis.flowMock.settled(); return Object.values(globalThis.flowMock.states()).flat(); });

for (const [state, way] of Object.entries(paths)) if (way?.steps) {
  test(`mount('${way.scenario}') with its steps is at ${state}`, async ({ mount, page }) => {
    const root = await mount(way.scenario, { steps: way.steps, still: true });
    await expect(root).toBeAttached();
    expect(await lit(page)).toContain(state);
  });
}

test('an unknown story is refused', async ({ mount }) => {
  await expect(mount('no such story')).rejects.toThrow(/Unknown story/);
});

test('a state is a fresh visit: update() is refused, and mount() again goes back to the start', async ({ mount, page }) => {
  const [story] = Object.values(paths).filter((w) => w?.steps).map((w) => w.scenario);
  const root = await mount(story, { still: true });
  await expect(root.update({ still: true })).rejects.toThrow(/one story a visit/);
  await mount(story, { still: true });
  expect(await page.evaluate(() => globalThis.flowMock.ready)).toBe(true);
});
