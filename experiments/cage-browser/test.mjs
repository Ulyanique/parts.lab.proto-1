import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH с путём к Chromium');
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage();
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().startsWith('http')) requests.push(request.url()); });
  await page.goto(pathToFileURL(path.resolve('dist/cage-browser/index.html')).href);
  await page.waitForFunction(() => document.body.dataset.status, null, { timeout: 60_000 });
  const status = await page.locator('body').getAttribute('data-status');
  const result = await page.locator('#result').textContent();
  console.log(result);
  assert.equal(status, 'ok');
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
} finally { await browser.close(); }
