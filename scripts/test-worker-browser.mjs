/** Производственное приложение: реальный синтаксический сбой запуска Worker и fallback. */
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH и сначала выполните npm run build');
const appUrl = process.env.WORKER_TEST_URL ?? pathToFileURL(path.resolve('dist/index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
try {
  const results = [];
  for (const mode of ['normal', 'startup-error']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ mode }) => {
      const NativeWorker = window.Worker;
      window.workerProbe = { created: 0, posted: 0, errors: 0, terminated: 0 };
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          // Создаётся настоящий браузерный Worker; его скрипт не компилируется.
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
    await page.goto(`${appUrl}#brg_cage`, { waitUntil: 'load' });
    const json = page.getByRole('button', { name: 'json', exact: true });
    await json.waitFor({ state: 'visible', timeout: 60_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 60_000 });
    assert.equal(await json.isEnabled(), true, `${mode}: сборка не завершилась`);
    assert.equal(await page.locator('#quality-warning').isVisible(), true, `${mode}: предупреждение о качестве отсутствует`);
    const probe = await page.evaluate(() => window.workerProbe);
    assert.equal(probe.created, 1);
    assert(probe.posted >= 1);
    if (mode === 'startup-error') { assert.equal(probe.errors, 1); assert.equal(probe.terminated, 1); }
    else { assert.equal(probe.errors, 0); assert.equal(probe.terminated, 0); }
    const pending = page.waitForEvent('download');
    await json.click();
    const download = await pending, chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const doc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    assert.equal(doc.part, 'brg_cage');
    assert.deepEqual([doc.parameters.dm, doc.parameters.Dw, doc.parameters.Z], [33.5, 7.938, 8]);
    assert.equal(typeof doc.volume_mm3, 'number');
    assert.deepEqual(errors, []);
    results.push({ volume: doc.volume_mm3, size: doc.bounding_box_mm });
    console.log(`OK: ${mode}, Worker: ${JSON.stringify(probe)}, экспорт JSON`);
    await page.close();
  }
  assert.deepEqual(results[0], results[1], 'Worker и fallback отличаются по объёму/габаритам');

  // Проверка пользовательской ошибки на production-сборке и восстановления.
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${appUrl}#brg_cage?dm=5&Dw=30&Z=5`, { waitUntil: 'load' });
  await page.getByText('Сепаратор: внутренний радиус кольца', { exact: false }).waitFor({ timeout: 60_000 });
  assert.equal(await page.getByRole('button', { name: 'json', exact: true }).isDisabled(), true);
  const dm = page.getByLabel('Диаметр центров шариков dm', { exact: true });
  await dm.fill('33.5'); await dm.blur();
  await page.getByText('Сепаратор: шарики соприкасаются или пересекаются', { exact: false }).waitFor({ timeout: 60_000 });
  assert.equal(await page.getByRole('button', { name: 'json', exact: true }).isDisabled(), true);
  const dw = page.getByLabel('Диаметр шарика Dw', { exact: true });
  await dw.fill('7.938'); await dw.blur();
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 60_000 });
  console.log('OK: некорректные параметры блокируют экспорт, корректное значение восстанавливает сборку');
  await page.goto(`${appUrl}#brg_cage?Z=7.5`, { waitUntil: 'load' });
  await page.getByText('Сепаратор: Z должно быть целым числом', { exact: false }).waitFor({ timeout: 60_000 });
  assert.equal(await page.getByRole('button', { name: 'json', exact: true }).isDisabled(), true);
  console.log('OK: дробное Z из ссылки отклоняется без экспорта');
  await page.goto(`${appUrl}#brg_cage?dm=40&Dw=5.215826641113261&Z=24`, { waitUntil: 'load' });
  await page.getByText('Сепаратор: сетка распалась на 25 компонентов', { exact: false }).waitFor({ timeout: 60_000 });
  assert.equal(await page.getByRole('button', { name: 'json', exact: true }).isDisabled(), true);
  console.log('OK: распавшаяся сетка отклоняется без экспорта');
  await page.close();
} finally { await browser.close(); }
