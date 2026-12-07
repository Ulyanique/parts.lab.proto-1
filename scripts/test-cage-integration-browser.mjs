/** Test-only app: real UI, build client, Worker, failover, cache and explicit rollback. */
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.env.BROWSER_PATH) throw new Error('Задайте BROWSER_PATH и выполните npm run build:cage:integration');
const output = await fs.mkdtemp(path.join(os.tmpdir(), 'parts-integration-'));
const base = pathToFileURL(path.resolve('dist/cage-integration/index.html')).href;
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader'] });
try {
  const cases = [
    { name: 'bearing-worker', hash: '#brg_6000?size=6000&seal=2rs', mode: 'normal' },
    { name: 'bearing-fallback', hash: '#brg_6000?size=6000&seal=2rs', mode: 'startup-error' },
    { name: 'cage-worker', hash: '#brg_cage', mode: 'normal' },
  ];
  const manifest = [];
  for (const spec of cases) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const errors = [], requests = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().startsWith('http')) requests.push(r.url()); });
    await page.addInitScript(({ mode }) => {
      const NativeWorker = window.Worker;
      window.workerProbe = { created: 0, errors: 0, terminated: 0, requests: [] };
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
        postMessage(...args) {
          window.workerProbe.requests.push(args[0].cageMode);
          if (mode === 'normal' && args[0].cageMode === 'experimental') {
            setTimeout(() => super.postMessage(...args), 250);
            return;
          }
          return super.postMessage(...args);
        }
        terminate() { window.workerProbe.terminated++; return super.terminate(); }
      };
    }, spec);
    await page.goto(base + spec.hash, { waitUntil: 'load' });
    const checkbox = page.getByRole('checkbox', { name: 'Экспериментальный сепаратор Manifold' });
    const json = page.getByRole('button', { name: 'json', exact: true });
    await checkbox.waitFor({ state: 'visible', timeout: 90_000 });
    assert.equal(await checkbox.isChecked(), false);
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    assert.equal(await page.locator('#quality-warning').isVisible(), true, 'Исходный дефект не показан');
    const hash = await page.evaluate(() => location.hash);
    const save = async state => {
      for (const kind of ['json', 'stl', 'glb']) {
        const pending = page.waitForEvent('download', { timeout: 90_000 });
        await page.getByRole('button', { name: kind, exact: true }).click();
        await (await pending).saveAs(path.join(output, `${spec.name}-${state}.${kind}`));
      }
    };
    await save('current');
    await checkbox.check();
    if (spec.mode === 'normal') assert.equal(await json.isDisabled(), true, 'Экспорт должен блокироваться во время новой сборки');
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    assert.equal(await page.locator('#quality-warning').count(), 0, 'Кандидат не прошёл внутреннюю проверку качества');
    await save('experimental');
    assert.equal(await page.evaluate(() => location.hash), hash, 'Режим теста не должен попадать в ссылку');
    await checkbox.uncheck();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    assert.equal(await page.locator('#quality-warning').isVisible(), true, 'Откат не вернул прежнюю сетку');
    await save('rollback');
    // One build per mode; selecting a prior mode should use its own cached result.
    const probe = await page.evaluate(() => window.workerProbe);
    assert.equal(probe.created, 1);
    if (spec.mode === 'normal') {
      assert.deepEqual(probe.requests, ['current', 'experimental']);
      assert.equal(probe.errors, 0); assert.equal(probe.terminated, 0);
    } else {
      assert.equal(probe.errors, 1); assert.equal(probe.terminated, 1);
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    const current = JSON.parse(await fs.readFile(path.join(output, `${spec.name}-current.json`), 'utf8'));
    const candidate = JSON.parse(await fs.readFile(path.join(output, `${spec.name}-experimental.json`), 'utf8'));
    const rollback = JSON.parse(await fs.readFile(path.join(output, `${spec.name}-rollback.json`), 'utf8'));
    assert.equal(current.part, candidate.part); assert.deepEqual(current.parameters, candidate.parameters);
    assert.deepEqual(rollback, current);
    assert(Math.abs(current.volume_mm3 - candidate.volume_mm3) <= current.volume_mm3 * 0.001);
    for (const kind of ['stl', 'glb']) assert((await fs.readFile(path.join(output, `${spec.name}-current.${kind}`))).equals(await fs.readFile(path.join(output, `${spec.name}-rollback.${kind}`))), `${kind} откат отличается побайтно`);
    await checkbox.check();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    if (spec.mode === 'normal') assert.deepEqual((await page.evaluate(() => window.workerProbe.requests)), ['current', 'experimental']);
    await page.reload({ waitUntil: 'load' });
    await checkbox.waitFor({ state: 'visible', timeout: 90_000 });
    assert.equal(await checkbox.isChecked(), false, 'Эксперимент не должен сохраняться после reload');
    manifest.push({ ...spec, probe, current_volume: current.volume_mm3, experimental_volume: candidate.volume_mm3 });
    console.log(`OK ${spec.name}: Worker/fallback, отдельный кэш, экспорт и откат; ${JSON.stringify(probe)}`);
    await page.close();
  }
  // CSP prohibits both Workers and WASM compilation while still permitting the single-file app.
  // The experimental error must be visible and must not silently export the old geometry.
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const html = await fs.readFile(path.resolve('dist/cage-integration/index.html'), 'utf8');
    await page.route('https://parts.test/', route => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'Content-Security-Policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; worker-src 'none'" }, body: html }));
    await page.goto('https://parts.test/#brg_6000?size=6000&seal=2rs');
    const checkbox = page.getByRole('checkbox', { name: 'Экспериментальный сепаратор Manifold' });
    const json = page.getByRole('button', { name: 'json', exact: true });
    await checkbox.waitFor({ state: 'visible', timeout: 90_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    await checkbox.check();
    const alert = page.getByRole('alert');
    await alert.waitFor({ state: 'visible', timeout: 90_000 });
    assert.match(await alert.textContent(), /aborted|wasm|WebAssembly/i);
    assert.equal(await json.isDisabled(), true, 'При ошибке WASM экспорт обязан быть запрещён');
    await checkbox.uncheck();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    assert.equal(await page.locator('#quality-warning').isVisible(), true);
    console.log('OK CSP: Worker и WASM заблокированы, ошибка видна, экспорт запрещён, явный откат работает.');
    manifest.push({ name: 'wasm-csp-failure', worker: 'blocked', wasm: 'blocked', rollback: 'current' });
    await page.close();
  }
  // CSP permits a real blob Worker but forbids WASM compilation in it.
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const html = await fs.readFile(path.resolve('dist/cage-integration/index.html'), 'utf8');
    await page.route('https://parts-worker-csp.test/', route => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'Content-Security-Policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; worker-src blob:" }, body: html }));
    await page.addInitScript(() => {
      const NativeWorker = window.Worker;
      window.cspProbe = { created: 0, errors: 0, terminated: 0, requests: [] };
      window.Worker = class extends NativeWorker {
        constructor(url, options) { super(url, options); window.cspProbe.created++; this.addEventListener('error', () => window.cspProbe.errors++); }
        postMessage(message, ...args) { window.cspProbe.requests.push(message.cageMode); return super.postMessage(message, ...args); }
        terminate() { window.cspProbe.terminated++; return super.terminate(); }
      };
    });
    await page.goto('https://parts-worker-csp.test/#brg_6000?size=6000&seal=2rs');
    const checkbox = page.getByRole('checkbox', { name: 'Экспериментальный сепаратор Manifold' });
    const json = page.getByRole('button', { name: 'json', exact: true });
    await checkbox.waitFor({ state: 'visible', timeout: 90_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    await checkbox.check();
    const alert = page.getByRole('alert');
    await alert.waitFor({ state: 'visible', timeout: 90_000 });
    assert.match(await alert.textContent(), /aborted|wasm|WebAssembly/i);
    assert.equal(await json.isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.cspProbe), { created: 1, errors: 0, terminated: 0, requests: ['current', 'experimental'] });
    await page.getByRole('button', { name: 'Повторить сборку' }).click();
    await alert.waitFor({ state: 'visible', timeout: 90_000 });
    assert.match(await alert.textContent(), /aborted|wasm|WebAssembly/i);
    assert.equal(await json.isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.cspProbe), { created: 1, errors: 0, terminated: 0, requests: ['current', 'experimental', 'experimental'] });
    await checkbox.uncheck();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'json' && !b.disabled), null, { timeout: 90_000 });
    assert.equal(await page.locator('#quality-warning').isVisible(), true);
    console.log('OK CSP: Worker работает, WASM в нём заблокирован, ошибка видна, экспорт запрещён, явный откат работает.');
    manifest.push({ name: 'worker-wasm-csp-failure', worker: 'working', wasm: 'blocked', rollback: 'current' });
    await page.close();
  }
  await fs.writeFile(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`Экспорт испытательной сборки: ${output}`);
} finally { await browser.close(); }
