/** Browser smoke/visual captures. Запустите dev-сервер; задайте BROWSER_PATH и при желании VISUAL_DIR. */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const executablePath = process.env.BROWSER_PATH;
if (!executablePath) throw new Error('Задайте BROWSER_PATH с путём к Chromium. Сервер должен быть запущен отдельно.');
const base = process.env.VISUAL_BASE_URL ?? 'http://127.0.0.1:5173';
const directory = process.env.VISUAL_DIR;
if (directory) await fs.mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
try {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 800 }]) {
    const page = await browser.newPage({ viewport, acceptDownloads: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/#brg_6000`, { waitUntil: 'networkidle' });
    await page.getByText('Подшипник 6000', { exact: true }).first().waitFor();
    await page.locator('canvas').waitFor();
    await page.waitForTimeout(1200);
    const canvas = page.locator('canvas');
    const before = await canvas.screenshot();
    const button = page.getByRole('button', { name: 'AO', exact: true });
    await button.click();
    await page.waitForTimeout(1200);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    const after = await canvas.screenshot();
    assert(!before.equals(after), 'AO не изменил изображение');
    if (directory) await fs.writeFile(path.join(directory, `bearing-ao-${viewport.width}.png`), after);
    if (viewport.width > 1000) {
      const pendingSnapshot = page.waitForEvent('download');
      await page.getByRole('button', { name: 'png', exact: true }).click();
      const snapshot = await pendingSnapshot;
      const chunks = [];
      for await (const chunk of await snapshot.createReadStream()) chunks.push(chunk);
      assert.equal(Buffer.concat(chunks).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    }
    await page.getByRole('button', { name: 'Сечение', exact: true }).first().click();
    await page.waitForTimeout(300);
    assert.equal(await button.getAttribute('aria-pressed'), 'true'); // настройки сохраняются; проход временно приостановлен
    await page.getByRole('button', { name: 'Сечение', exact: true }).first().click();
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, [], `Ошибки браузера ${viewport.width}`);
    console.log(`OK: ${viewport.width}×${viewport.height}, AO и сечение`);
    await page.goto(`${base}/#brg_cage`, { waitUntil: 'networkidle' });
    if (viewport.width < 1280) await page.getByRole('button', { name: 'Параметры', exact: true }).click();
    const input = page.getByLabel('Диаметр центров шариков dm', { exact: true });
    assert.equal(await input.count(), 1);
    assert.equal(await input.getAttribute('type'), 'number');
    const unitId = await input.getAttribute('aria-describedby');
    assert(unitId, 'У числового параметра должна быть доступная единица измерения');
    assert.equal(await page.evaluate(id => document.getElementById(id)?.textContent, unitId), 'мм');
    assert.equal(await page.getByRole('spinbutton', { name: 'Диаметр центров шариков dm', exact: true }).count(), 1);
    assert.equal(await page.getByRole('combobox', { name: 'Материал', exact: true }).count(), 1);
    await page.locator('label').filter({ hasText: 'Диаметр центров шариков dm' }).click();
    assert.equal(await input.evaluate(el => document.activeElement === el), true, 'Подпись должна передавать фокус полю');
    assert.deepEqual(errors, [], `Ошибки полей ${viewport.width}`);
    console.log(`OK: ${viewport.width}×${viewport.height}, подписи и единицы параметров`);
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}/#iso4017?size=M8&length=30`, { waitUntil: 'networkidle' });
  assert.equal(await page.getByLabel('Резьба d', { exact: true }).count(), 1);
  const length = page.getByLabel('Длина l', { exact: true });
  assert.equal(await length.count(), 1);
  const lengthUnit = await length.getAttribute('aria-describedby');
  assert.equal(await page.evaluate(id => document.getElementById(id)?.textContent, lengthUnit), 'мм');
  await page.getByLabel('Материал', { exact: true }).selectOption('steel_yzinc');
  await page.waitForTimeout(1500);
  if (directory) await page.locator('canvas').screenshot({ path: path.join(directory, 'yellow-zinc.png') });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'glb', exact: true }).click();
  const download = await pending;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const glb = Buffer.concat(chunks);
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  const data = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  const material = data.materials.find(m => m.name === 'steel_yzinc');
  assert.equal(material.extensions.KHR_materials_iridescence.iridescenceFactor, 0.5);
  assert.equal(material.extensions.KHR_materials_clearcoat.clearcoatFactor, 0.2);
  assert(data.nodes.some(n => n.matrix && Math.abs(Math.abs(n.matrix[0]) - 0.001) < 1e-9), 'GLB должен экспортироваться в метрах');
  const loaded = await page.evaluate(async (encoded) => {
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const raw = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const parsed = await new GLTFLoader().parseAsync(raw.buffer, '');
    let material;
    parsed.scene.traverse(object => { if (object.isMesh) material = object.material; });
    return { color: material?.color.getHex(), iridescence: material?.iridescence, clearcoat: material?.clearcoat };
  }, glb.toString('base64'));
  assert.deepEqual(loaded, { color: 0xcdb56e, iridescence: 0.5, clearcoat: 0.2 });
  assert.deepEqual(errors, []);
  console.log('OK: GLB жёлтого цинка, расширения, масштаб и загрузка в Three.js');
  await page.close();
} finally { await browser.close(); }
