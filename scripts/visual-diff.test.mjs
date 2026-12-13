import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { comparePng } from './visual-diff.mjs';

function image(width, height, change = false) {
  const p = new PNG({ width, height });
  for (let i = 0; i < p.data.length; i += 4) {
    p.data[i] = change ? 255 : 0; p.data[i + 3] = 255;
  }
  return PNG.sync.write(p);
}
test('одинаковый снимок проходит; видимая мутация блокирует проверку', () => {
  const baseline = image(32, 32);
  assert.equal(comparePng(baseline, baseline).changed, 0);
  const result = comparePng(baseline, image(32, 32, true));
  assert.equal(result.ok, false);
  assert.equal(result.changed, 1024);
  assert.equal(result.fraction, 1);
  assert.ok(result.diff.length);
});
test('изменение размеров не принимается за допустимый pixel-diff', () => {
  const result = comparePng(image(32, 32), image(31, 32));
  assert.equal(result.ok, false);
  assert.match(result.reason, /Размер/);
});
