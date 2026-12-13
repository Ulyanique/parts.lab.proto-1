import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { edgeFraction, passesVisibility } from './scene-visibility.mjs';

function image(mode) {
  const p = new PNG({ width: 100, height: 100 });
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const i = (y * p.width + x) * 4;
    const c = mode === 'gradient' ? x * 2 : mode === 'checker' && (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 255 : 0;
    p.data[i] = p.data[i + 1] = p.data[i + 2] = c; p.data[i + 3] = 255;
  }
  return PNG.sync.write(p);
}
test('плавный градиент не считается видимой моделью, контрастная структура обнаруживается', () => {
  assert.equal(edgeFraction(image('gradient')), 0);
  assert(edgeFraction(image('checker')) > 0.3);
});
test('границы допуска и невалидные измерения не проходят по ошибке', () => {
  assert.equal(passesVisibility(0, 0), false);
  assert.equal(passesVisibility(0, 0.009), false);
  assert.equal(passesVisibility(0, 0.01), true);
  assert.equal(passesVisibility(0.01, 0.1), false);
  assert.equal(passesVisibility(Number.NaN, 1), false);
});
test('невалидный PNG не маскируется как успешный кадр', () => {
  assert.throws(() => edgeFraction(Buffer.from('broken')));
});
