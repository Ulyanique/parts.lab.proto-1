/* Research-only: compare actual experimental UI render, not a geometry conformance test. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { edgeFraction } from './scene-visibility.mjs';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH и сначала выполните npm run build:cage:integration.');
const appFile = path.resolve(process.env.CAGE_VISUAL_APP ?? 'dist/cage-integration/index.html');
const app = pathToFileURL(appFile).href;
await readFile(appFile);
const output = await mkdtemp(path.join(os.tmpdir(), 'parts-cage-visual-'));
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
const cases = [
  { name: 'cage-default', hash: '#brg_cage' },
  { name: 'cage-small', hash: '#brg_cage?dm=5&Dw=1.5&Z=5', expected: { dm: 5, Dw: 1.5, Z: 5 } },
  ...(process.env.CAGE_VISUAL_CASE_17 === '1' ? [{ name: 'cage-case-17', hash: '#brg_cage?dm=39.8782&Dw=4.60822&Z=20', expected: { dm: 39.8782, Dw: 4.60822, Z: 20 } }] : []),
  { name: 'bearing-open', hash: '#brg_6000?size=6000&seal=none', expected: { size: '6000', seal: 'none' } },
  { name: 'bearing-2rs', hash: '#brg_6000?size=6000&seal=2rs', expected: { size: '6000', seal: '2rs' } },
  { name: 'bearing-open-section', hash: '#brg_6000?size=6000&seal=none', expected: { size: '6000', seal: 'none' }, section: true },
  { name: 'bearing-2rs-section', hash: '#brg_6000?size=6000&seal=2rs', expected: { size: '6000', seal: '2rs' }, section: true },
];
function compare(a, b) {
  const first = PNG.sync.read(a), second = PNG.sync.read(b);
  assert.equal(first.width, second.width); assert.equal(first.height, second.height);
  const diff = new PNG({ width: first.width, height: first.height });
  const changed = pixelmatch(first.data, second.data, diff.data, first.width, first.height, { threshold: 0.05 });
  return { changed, fraction: changed / (first.width * first.height), width: first.width, height: first.height, diff: PNG.sync.write(diff) };
}
try {
  const results = [];
  for (const spec of cases) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ru-RU' });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', r => { if (r.url().startsWith('http')) requests.push(r.url()); });
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      window.cageVisualProbe = { created: 0, errors: 0, requests: [], responses: 0 };
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args); window.cageVisualProbe.created++;
          this.addEventListener('error', () => window.cageVisualProbe.errors++);
          this.addEventListener('messageerror', () => window.cageVisualProbe.errors++);
          this.addEventListener('message', () => window.cageVisualProbe.responses++);
        }
        postMessage(message, ...args) { window.cageVisualProbe.requests.push({ mode: message.cageMode, partId: message.partId, params: message.params }); return super.postMessage(message, ...args); }
      };
    });
    await page.goto(app + spec.hash, { waitUntil: 'load' });
    const checkbox = page.getByRole('checkbox', { name: 'Экспериментальный сепаратор Manifold' });
    await checkbox.waitFor({ timeout: 90000 });
    assert.equal(await checkbox.isChecked(), false);
    const ready = async () => page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent?.trim() === 'json' && !b.disabled), null, { timeout: 90000 });
    await ready();
    if (spec.section) {
      const section = page.getByRole('button', { name: 'Сечение', exact: true });
      await section.click();
      assert.equal(await section.getAttribute('aria-pressed'), 'true');
    }
    const canvas = page.locator('canvas').first();
    const gl = await canvas.evaluate(element => {
      const gl = element.getContext('webgl2');
      if (!gl || gl.isContextLost()) return null;
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
    assert(gl, 'Нет работающего WebGL2');
    const capture = async (stage) => {
      await page.getByRole('button', { name: 'Вид', exact: true }).click();
      await page.waitForTimeout(600);
      const box = await canvas.boundingBox(); assert(box && box.width > 100 && box.height > 100);
      const options = { clip: box, animations: 'disabled', caret: 'hide', style: '.model-title, .model-toolbar, .model-hint, .model-busy, .mobile-panel-controls { visibility: hidden !important }' };
      const image = await page.screenshot(options);
      assert(edgeFraction(image) >= 0.005, `Кадр ${spec.name}/${stage} не содержит достаточно различимой структуры`);
      await page.waitForTimeout(250);
      const repeated = await page.screenshot(options);
      assert.equal(compare(image, repeated).changed, 0, `Нестабильный кадр ${spec.name}/${stage}`);
      await writeFile(path.join(output, `${spec.name}-${stage}.png`), image);
      return image;
    };
    const hash = await page.evaluate(() => location.hash);
    const current = await capture('current');
    await checkbox.check();
    await page.waitForFunction(() => window.cageVisualProbe.responses >= 2, null, { timeout: 90000 });
    await ready();
    assert.equal(await page.getByRole('alert').count(), 0, 'Ошибка кандидата');
    assert.equal(await page.evaluate(() => location.hash), hash, 'Режим не должен изменять URL');
    const candidate = await capture('candidate');
    await checkbox.uncheck();
    await ready();
    const rollback = await capture('rollback');
    const compared = compare(current, candidate), restored = compare(current, rollback);
    await writeFile(path.join(output, `${spec.name}-diff.png`), compared.diff);
    await writeFile(path.join(output, `${spec.name}-rollback-diff.png`), restored.diff);
    const probe = await page.evaluate(() => window.cageVisualProbe);
    assert.equal(probe.created, 1); assert.equal(probe.errors, 0); assert.equal(probe.responses, 2);
    assert.deepEqual(probe.requests.map(request => request.mode), ['current', 'experimental'], 'Ожидались два режима в реальном Worker, откат из кэша');
    assert.deepEqual(probe.requests[0].params, probe.requests[1].params, 'Параметры двух режимов должны совпадать');
    for (const request of probe.requests) {
      assert.equal(request.partId, spec.hash.slice(1).split('?')[0]);
      for (const [key, value] of Object.entries(spec.expected ?? {})) assert.equal(request.params[key], value, `Worker: неверный параметр ${key} для ${spec.name}`);
    }
    assert.deepEqual(errors, [], 'Ошибки браузера'); assert.deepEqual(requests, [], 'Неожиданный сетевой запрос');
    assert.equal(restored.changed, 0, 'После сброса вида откат должен вернуть визуально идентичный кадр');
    results.push({ name: spec.name, hash, section: !!spec.section, viewport: '1440x900', canvas: `${compared.width}x${compared.height}`, renderer: gl, changed: compared.changed, fraction: compared.fraction, candidatePngIdentical: current.equals(candidate), rollbackChanged: restored.changed, rollbackPngIdentical: current.equals(rollback), probe });
    console.log(`${spec.name}: кандидат ${compared.changed} / ${compared.width * compared.height} пикселей (${(compared.fraction * 100).toFixed(5)}%), откат ${restored.changed}; ${gl}`);
    await context.close();
  }
  await writeFile(path.join(output, 'manifest.json'), JSON.stringify({ browser: browser.version(), threshold: 0.05, cases: results }, null, 2));
  console.log(`Снимки, diff и manifest: ${output}`);
} finally { await browser.close(); }
