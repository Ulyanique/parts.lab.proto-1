/* Actual production canvas, with real Worker held briefly for an empty-scene negative control. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { edgeFraction, passesVisibility } from './scene-visibility.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH и сначала выполните npm run build.');
await readFile(path.join(root, 'dist/index.html'));
const out = process.env.SCENE_VISUAL_DIR;
if (out) await mkdir(out, { recursive: true });
const server = await preview({ root, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
let browser;
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
  console.log(`Chromium ${browser.version()}, рендеринг без сравнения с изображением-эталоном`);
  const cases = [
    { part: 'brg_cage', width: 1440, height: 900 },
    { part: 'brg_6000', width: 1440, height: 900 },
    { part: 'brg_cage', width: 360, height: 800 },
    { part: 'brg_6000', width: 360, height: 800 },
  ];
  for (const item of cases) {
    const context = await browser.newContext({ viewport: { width: item.width, height: item.height }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      window.sceneProbe = { created: 0, queued: 0, released: 0, replies: 0, errors: 0 };
      const pending = [];
      window.releaseSceneBuild = () => {
        if (pending.length !== 1) throw new Error(`Expected one Worker job, got ${pending.length}`);
        for (const { worker, args } of pending.splice(0)) {
          NativeWorker.prototype.postMessage.apply(worker, args);
          window.sceneProbe.released++;
        }
      };
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          window.sceneProbe.created++;
          this.addEventListener('message', () => window.sceneProbe.replies++);
          this.addEventListener('error', () => window.sceneProbe.errors++);
          this.addEventListener('messageerror', () => window.sceneProbe.errors++);
        }
        postMessage(...args) { pending.push({ worker: this, args }); window.sceneProbe.queued++; }
      };
    });
    await page.goto(`http://127.0.0.1:${address.port}/#${item.part}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.sceneProbe?.queued === 1, null, { timeout: 30000 });
    const canvas = page.locator('canvas').first();
    await canvas.waitFor({ state: 'visible' });
    const gl = await canvas.evaluate(element => {
      const context = element.getContext('webgl2');
      if (!context || context.isContextLost()) return null;
      const debug = context.getExtension('WEBGL_debug_renderer_info');
      return { version: context.getParameter(context.VERSION), renderer: debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER) };
    });
    assert(gl, 'Нет работающего WebGL2-контекста');
    const box = await canvas.boundingBox();
    assert(box && box.width > 100 && box.height > 100, 'Невалидные размеры canvas');
    const clip = { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25, width: box.width * 0.5, height: box.height * 0.5 };
    // The Worker is held, so the initial scene cannot contain a built model.
    await page.waitForTimeout(300);
    const blank = await page.screenshot({ clip });
    const emptyEdge = edgeFraction(blank);
    const disabled = await page.locator('#inspector-panel button').filter({ hasText: /^json$/ }).isDisabled();
    assert(disabled, 'Пустая сцена: экспорт должен быть недоступен');
    await page.evaluate(() => window.releaseSceneBuild());
    await page.waitForFunction(() => [...document.querySelectorAll('#inspector-panel button')].some(button => button.textContent?.trim() === 'json' && !button.disabled), null, { timeout: 45000 });
    await page.waitForTimeout(500);
    const visible = await page.screenshot({ clip });
    const modelEdge = edgeFraction(visible);
    assert.deepEqual(await page.evaluate(() => window.sceneProbe), { created: 1, queued: 1, released: 1, replies: 1, errors: 0 }, 'Сборка должна успешно завершиться в реальном Worker');
    assert.deepEqual(errors, [], `${item.part}/${item.width}: ошибки браузера`);
    if (out) {
      await writeFile(path.join(out, `${item.part}-${item.width}-empty.png`), blank);
      await writeFile(path.join(out, `${item.part}-${item.width}-model.png`), visible);
    }
    console.log(`${item.part} ${item.width}×${item.height}: пустая ${(emptyEdge * 100).toFixed(3)}%, модель ${(modelEdge * 100).toFixed(3)}%, ${gl.renderer}`);
    // Reject an empty control and require visible structure well above its background.
    assert.equal(passesVisibility(emptyEdge, emptyEdge), false, 'Пустая сцена ошибочно проходит проверку');
    assert(emptyEdge < 0.01, 'Пустая сцена ошибочно проходит порог видимости');
    assert(passesVisibility(emptyEdge, modelEdge), 'Недостаточно отличимых деталей в центре кадра');
    await context.close();
  }
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
