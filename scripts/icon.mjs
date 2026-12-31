// Draws public/icon.png (48 x 48, the size Free4Talk asks for) from icon.svg. Needs Google Chrome.
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const svg = readFileSync(new URL('icon.svg', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 48, height: 48 } });
await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${svg}`);
await page.screenshot({
  path: new URL('../public/icon.png', import.meta.url).pathname,
  omitBackground: true,
});
await browser.close();
