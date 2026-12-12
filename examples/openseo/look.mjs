// temporary
import path from 'node:path'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(path.join(process.env.PLAYWRIGHT_DIR, 'noop.js'))('playwright');
const browser = await chromium.launch(); const page = await browser.newPage();
await page.goto(pathToFileURL(path.resolve(process.argv[2], 'app.html')).href + '?' + encodeURIComponent('{"still":true}'));
await page.waitForFunction(() => globalThis.flowMock?.ready);
console.log('EARLY', JSON.stringify(await page.evaluate(() => [flowMock.early, flowMock.configuration().time])));
await browser.close();
