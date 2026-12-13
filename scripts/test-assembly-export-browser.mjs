/** Downloads real production UI exports for independent analysis (not Manifold integration). */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH и сначала выполните npm run build');
const base = process.env.ASSEMBLY_TEST_URL ?? pathToFileURL(path.resolve('dist/index.html')).href;
const output = await fs.mkdtemp(path.join(os.tmpdir(), 'parts-assembly-export-'));
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
try {
  const cases = [
    { name: '6000-none', size: '6000', seal: 'none', mode: 'normal' },
    { name: '6000-2rs', size: '6000', seal: '2rs', mode: 'normal' },
    { name: '6300-2rs', size: '6300', seal: '2rs', mode: 'normal' },
    { name: '6308-none', size: '6308', seal: 'none', mode: 'normal' },
    { name: '6000-2rs-fallback', size: '6000', seal: '2rs', mode: 'startup-error' },
    { name: '6000-2rs-csp', size: '6000', seal: '2rs', mode: 'csp-error' },
  ];
  const manifest = [];
  for (const spec of cases) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ mode }) => {
      const NativeWorker = window.Worker;
      window.workerProbe = { created: 0, posted: 0, errors: 0, terminated: 0 };
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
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
    }, spec);
    // A real browser CSP, served by a deterministic intercepted response; it blocks Worker,
    // but intentionally allows the app's inline single-file JavaScript and styles.
    let appUrl = base;
    if (spec.mode === 'csp-error') {
      appUrl = 'https://parts.test/';
      const html = await fs.readFile(path.resolve('dist/index.html'), 'utf8');
      await page.route('https://parts.test/', route => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'Content-Security-Policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; worker-src 'none'" }, body: html }));
    }
    await page.goto(`${appUrl}#brg_6000?size=${spec.size}&seal=${spec.seal}`, { waitUntil: 'load' });
    assert.equal(await page.getByRole('checkbox', { name: 'Экспериментальный сепаратор Manifold' }).count(), 0, 'Production UI не должен показывать эксперимент');
    assert.equal(await page.getByLabel('Ограниченный испытательный стенд').count(), 0);
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    for (const kind of ['json', 'stl', 'glb']) {
      const pending = page.waitForEvent('download', { timeout: 90_000 });
      await page.getByRole('button', { name: kind, exact: true }).click();
      const download = await pending;
      const file = `${spec.name}.${kind}`;
      await download.saveAs(path.join(output, file));
    }
    const json = JSON.parse(await fs.readFile(path.join(output, `${spec.name}.json`), 'utf8'));
    assert.equal(json.part, 'brg_6000');
    assert.equal(json.parameters.size, spec.size);
    assert.equal(json.parameters.seal, spec.seal);
    assert.equal(json.units, 'mm');
    const probe = await page.evaluate(() => window.workerProbe);
    assert.equal(probe.created, 1);
    // With CSP the preloaded Worker can fail before the first build is queued.
    if (spec.mode !== 'csp-error') assert(probe.posted >= 1);
    assert.equal(probe.errors, spec.mode === 'normal' ? 0 : 1);
    assert.equal(probe.terminated, spec.mode === 'normal' ? 0 : 1);
    assert.deepEqual(errors, []);
    manifest.push({ ...spec, probe, bounding_box_mm: json.bounding_box_mm, bodies: json.bodies });
    console.log(`OK ${spec.name}: ${JSON.stringify(probe)}, JSON/STL/GLB`);
    await page.close();
  }
  await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Экспорт: ${output}`);
} finally { await browser.close(); }
