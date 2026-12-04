/** Изолированный стенд, а не производственный UI: подмена только сетки сепаратора. */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH');
const output = await fs.mkdtemp(path.join(os.tmpdir(), 'parts-candidate-assembly-'));
const base = pathToFileURL(path.resolve('dist/cage-assembly/index.html')).href;
const cases = [ ['6000', 'none'], ['6000', '2rs'], ['6300', '2rs'], ['6308', 'none'] ];
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const manifest = [];
  for (const [size, seal] of cases) {
    const name = `${size}-${seal}`;
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().startsWith('http')) requests.push(r.url()); });
    await page.goto(`${base}?size=${size}&seal=${seal}`);
    await page.waitForFunction(() => document.body.dataset.status, null, { timeout: 90_000 });
    assert.equal(await page.locator('body').getAttribute('data-status'), 'ok', await page.locator('#status').textContent());
    for (const kind of ['json', 'stl', 'glb']) {
      const pending = page.waitForEvent('download', { timeout: 90_000 });
      await page.locator(`#${kind}`).click();
      await (await pending).saveAs(path.join(output, `${name}.${kind}`));
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const data = JSON.parse(await fs.readFile(path.join(output, `${name}.json`), 'utf8'));
    assert.equal(data.parameters.size, size); assert.equal(data.parameters.seal, seal);
    manifest.push({ name, size, seal, mode: 'candidate-standalone' });
    console.log(`OK кандидат ${name}: ${data.bodies.length} групп тел, JSON/STL/GLB`);
    await page.close();
  }
  await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Экспорт: ${output}`);
} finally { await browser.close(); }
