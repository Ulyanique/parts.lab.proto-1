/* UI-only pixel regression on a locally built app. Never updates snapshots implicitly. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { comparePng } from './visual-diff.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const baselineDir = path.join(root, 'tests/visual/baselines');
const update = process.argv.includes('--update');
if (process.argv.slice(2).some(arg => arg !== '--update')) throw new Error('Допустим только --update.');
if (update && process.env.CI) throw new Error('В CI обновление эталонов запрещено.');
if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH; см. docs/labs/BROWSER-TESTING.md.');
const outputDir = path.resolve(process.env.VISUAL_DIFF_DIR ?? path.join(os.tmpdir(), 'parts-visual-diff'));
const scenarios = [
  { name: 'desktop-bolt', width: 1440, height: 900, panel: null },
  { name: 'mobile-bolt', width: 360, height: 800, panel: null },
  { name: 'mobile-catalog', width: 360, height: 800, panel: 'catalog' },
  { name: 'mobile-inspector', width: 360, height: 800, panel: 'inspector' },
];
// The build must already exist. A private loopback server is used only by this Node test.
await readFile(path.join(root, 'dist/index.html'));
const server = await preview({ root, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
let browser;
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/`;
  browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
  const metadata = { browser: browser.version(), platform: process.platform, arch: process.arch, dpr: 1, pixelThreshold: 0.1, maxChangedFraction: 0.002, scenarios: scenarios.map(s => s.name) };
  if (!update) {
    let expected;
    try { expected = JSON.parse(await readFile(path.join(baselineDir, 'metadata.json'), 'utf8')); }
    catch { throw new Error('Нет читаемых метаданных эталона: обновление выполняется только явным --update и требует ревью.'); }
    assert.deepEqual(metadata, expected, 'Окружение или набор сценариев отличается от эталона.');
  }
  const captures = [];
  for (const scenario of scenarios) {
    const context = await browser.newContext({ viewport: { width: scenario.width, height: scenario.height }, deviceScaleFactor: 1, locale: 'ru-RU', colorScheme: 'dark', reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${base}#iso4017`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('#inspector-panel button')].find(button => button.textContent?.trim() === 'json');
      return b && !b.disabled;
    }, null, { timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);
    if (scenario.panel === 'catalog') await page.getByRole('button', { name: 'Каталог', exact: true }).click();
    if (scenario.panel === 'inspector') await page.getByRole('button', { name: 'Параметры', exact: true }).click();
    // Keep the layout, but remove changing build duration and GPU-specific canvas pixels.
    await page.addStyleTag({ content: 'canvas { visibility: hidden !important } .viewport-bg { background: #101112 !important } #inspector-panel aside > div:last-child > div:first-child > div:last-child { visibility: hidden !important } *, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important }' });
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    const image = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    assert.deepEqual(errors, [], `Ошибки браузера: ${scenario.name}`);
    captures.push({ name: scenario.name, image });
    await context.close();
  }
  if (update) {
    await mkdir(baselineDir, { recursive: true });
    for (const capture of captures) await writeFile(path.join(baselineDir, `${capture.name}.png`), capture.image);
    await writeFile(path.join(baselineDir, 'metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`);
    console.log('Эталоны обновлены явно; проверьте каждый снимок и diff перед коммитом.');
  } else {
    let failed = false;
    for (const capture of captures) {
      let expected;
      try { expected = await readFile(path.join(baselineDir, `${capture.name}.png`)); }
      catch { console.error(`FAIL ${capture.name}: эталон отсутствует`); failed = true; continue; }
      const result = comparePng(expected, capture.image);
      if (!result.ok) {
        failed = true;
        await mkdir(outputDir, { recursive: true });
        await writeFile(path.join(outputDir, `${capture.name}-actual.png`), capture.image);
        if (result.diff) await writeFile(path.join(outputDir, `${capture.name}-diff.png`), result.diff);
      }
      console.log(`${result.ok ? 'OK' : 'FAIL'} ${capture.name}: ${result.reason ?? `${result.changed} пикселей (${(result.fraction * 100).toFixed(4)}%)`}`);
    }
    if (failed) { console.error(`Артефакты расхождений: ${outputDir}`); process.exitCode = 1; }
  }
} finally {
  await browser?.close();
  await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
}
