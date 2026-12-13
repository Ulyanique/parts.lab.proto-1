import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

// Pixelmatch threshold is per-pixel colour distance; the budget is an image-wide fraction.
export function comparePng(expectedBuffer, actualBuffer, budget = 0.002) {
  const expected = PNG.sync.read(expectedBuffer);
  const actual = PNG.sync.read(actualBuffer);
  if (expected.width !== actual.width || expected.height !== actual.height) {
    return { ok: false, reason: `Размер: ${expected.width}×${expected.height} != ${actual.width}×${actual.height}` };
  }
  const diff = new PNG({ width: expected.width, height: expected.height });
  const changed = pixelmatch(expected.data, actual.data, diff.data, expected.width, expected.height, { threshold: 0.1 });
  const fraction = changed / (expected.width * expected.height);
  return { ok: fraction <= budget, changed, fraction, diff: PNG.sync.write(diff) };
}
