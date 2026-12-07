/** Real infinite-loop Worker: deadline, explicit retry, queue and experimental mode isolation. */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH; сначала соберите production и cage-integration');
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
const app = dir => pathToFileURL(path.resolve(dir, 'index.html')).href;
const installHang = async (page, realDeadline = false) => page.addInitScript(({ realDeadline }) => {
  const NativeWorker = window.Worker;
  const nativeSetTimeout = window.setTimeout;
  window.timeoutProbe = { created: 0, terminated: 0, requests: [], shortened: 0 };
  // Only the first real 60-second deadline is shortened. All other timers remain unchanged.
  window.setTimeout = function (fn, delay, ...args) {
    if (!realDeadline && delay === 60_000 && window.timeoutProbe.shortened === 0) {
      window.timeoutProbe.shortened++;
      return nativeSetTimeout(fn, 2500, ...args);
    }
    return nativeSetTimeout(fn, delay, ...args);
  };
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      const hang = window.timeoutProbe.created === 0;
      const substitute = hang ? URL.createObjectURL(new Blob(['self.onmessage = () => { while (true) {} };'], { type: 'text/javascript' })) : null;
      super(substitute ?? url, options);
      this.substitute = substitute;
      window.timeoutProbe.created++;
    }
    postMessage(message, ...args) {
      window.timeoutProbe.requests.push({ id: message.id, partId: message.partId, mode: message.cageMode });
      return super.postMessage(message, ...args);
    }
    terminate() { window.timeoutProbe.terminated++; if (this.substitute) URL.revokeObjectURL(this.substitute); return super.terminate(); }
  };
}, { realDeadline });
const waitBuilt = page => page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
const readJsonDownload = async page => {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'json', exact: true }).click();
  const chunks = [];
  for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};
try {
  // The first real worker is stuck in an infinite loop; an explicit user retry uses a new worker.
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const realDeadline = process.env.WORKER_TIMEOUT_TEST_REAL === '1';
  await installHang(page, realDeadline);
  const started = Date.now();
  await page.goto(`${app('dist')}#brg_cage`);
  const alert = page.getByRole('alert');
  await alert.waitFor({ timeout: realDeadline ? 90_000 : 20_000 });
  const elapsed = Date.now() - started;
  if (realDeadline) assert(elapsed >= 59_000, `Тайм-аут раньше срока: ${elapsed} мс`);
  assert.match(await alert.textContent(), /Превышено время сборки/);
  assert.equal(await page.getByRole('button', { name: 'json', exact: true }).isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => window.timeoutProbe), { created: 1, terminated: 1, requests: [{ id: 1, partId: 'brg_cage', mode: 'current' }], shortened: realDeadline ? 0 : 1 });
  await page.getByRole('button', { name: 'Повторить сборку' }).click();
  await waitBuilt(page);
  assert.equal(await alert.count(), 0);
  assert.equal(await page.locator('#quality-warning').isVisible(), true);
  const retried = await readJsonDownload(page);
  assert.equal(retried.part, 'brg_cage');
  const probe = await page.evaluate(() => window.timeoutProbe);
  assert.equal(probe.created, 2); assert.equal(probe.terminated, 1);
  assert.deepEqual(probe.requests.map(r => r.mode), ['current', 'current']);
  assert.deepEqual(errors, []);
  await page.close();

  const baseline = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await baseline.goto(`${app('dist')}#brg_cage`); await waitBuilt(baseline);
  assert.deepEqual(await readJsonDownload(baseline), retried);
  await baseline.close();
  console.log(`OK production: бесконечный Worker остановлен через ${elapsed} мс (${realDeadline ? 'реальный порог' : 'сокращённый тестовый таймер'}), ошибка видна, экспорт заблокирован, повторная попытка равна обычному JSON.`);

  // A mode change is queued while the first worker hangs. Timeout discards the old request;
  // the new worker must build the selected experimental mode, not silently use current.
  const testPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const testErrors = []; testPage.on('pageerror', error => testErrors.push(error.message));
  await installHang(testPage);
  await testPage.goto(`${app('dist/cage-integration')}#brg_cage`);
  const checkbox = testPage.getByRole('checkbox', { name: 'Экспериментальный сепаратор Manifold' });
  await checkbox.waitFor({ state: 'visible' });
  await checkbox.check();
  await waitBuilt(testPage);
  const modeProbe = await testPage.evaluate(() => window.timeoutProbe);
  assert.equal(modeProbe.created, 2); assert.equal(modeProbe.terminated, 1); assert.equal(modeProbe.shortened, 1);
  assert.deepEqual(modeProbe.requests.map(r => r.mode), ['current', 'experimental']);
  assert.equal(await checkbox.isChecked(), true);
  assert.equal(await testPage.locator('#quality-warning').count(), 0);
  assert.equal(await testPage.getByRole('alert').count(), 0);
  assert.equal((await readJsonDownload(testPage)).part, 'brg_cage');
  assert.deepEqual(testErrors, []);
  await checkbox.uncheck(); await waitBuilt(testPage);
  assert.equal(await testPage.locator('#quality-warning').isVisible(), true);
  const rolledBack = await readJsonDownload(testPage);
  assert.deepEqual(rolledBack, retried);
  await testPage.close();
  console.log('OK эксперимент: очередь пережила тайм-аут, выбранный режим построен в новом Worker, откат соответствует production.');
} finally { await browser.close(); }
