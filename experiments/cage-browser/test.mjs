import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH с путём к Chromium');
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const results = [];
  for (const mode of ['normal', 'startup-error']) {
    const page = await browser.newPage();
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.url().startsWith('http')) requests.push(request.url()); });
    await page.addInitScript(({ mode }) => {
      const NativeWorker = window.Worker;
      window.workerProbe = { created: 0, posted: 0, errors: 0, terminated: 0 };
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          // Worker действительно создаётся браузером, но его скрипт содержит синтаксическую ошибку.
          const broken = mode === 'startup-error' ? URL.createObjectURL(new Blob(['const = ;'], { type: 'text/javascript' })) : null;
          super(broken ?? url, options);
          window.workerProbe.created++;
          this.addEventListener('error', event => {
            window.workerProbe.errors++;
            if (broken) URL.revokeObjectURL(broken);
            event.preventDefault();
          });
        }
        postMessage(...args) { window.workerProbe.posted++; return super.postMessage(...args); }
        terminate() { window.workerProbe.terminated++; return super.terminate(); }
      };
    }, { mode });
    await page.goto(pathToFileURL(path.resolve('dist/cage-browser/index.html')).href);
    await page.waitForFunction(() => document.body.dataset.status, null, { timeout: 60_000 });
    const status = await page.locator('body').getAttribute('data-status');
    const text = await page.locator('#result').textContent();
    assert.equal(status, 'ok', text);
    const result = JSON.parse(text), probe = await page.evaluate(() => window.workerProbe);
    assert.equal(probe.created, 1);
    assert.equal(probe.posted, 1);
    assert.equal(probe.terminated, 1);
    assert.equal(probe.errors, mode === 'startup-error' ? 1 : 0);
    assert.equal(result.fallbackUsed, mode === 'startup-error');
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    results.push(result);
    console.log(`OK ${mode}: ${JSON.stringify({ probe, ...result })}`);
    await page.close();
  }
  assert(Math.abs(results[0].volumes[0] - results[1].volumes[0]) < 0.001, 'Worker и fallback различаются по объёму');
} finally { await browser.close(); }
