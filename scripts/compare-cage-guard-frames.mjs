/* Сравнение двух кадров из независимых source-study и guard-study прогонов. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
const [sourceFile, guardFile, diffFile] = process.argv.slice(2);
if (!sourceFile || !guardFile || !diffFile) throw new Error('Укажите source.png guard.png output-diff.png');
const sourceBytes = await readFile(sourceFile), guardBytes = await readFile(guardFile);
const source = PNG.sync.read(sourceBytes), guard = PNG.sync.read(guardBytes);
assert.equal(source.width, guard.width); assert.equal(source.height, guard.height);
const diff = new PNG({ width: source.width, height: source.height });
const changed = pixelmatch(source.data, guard.data, diff.data, source.width, source.height, { threshold: 0.05 });
await writeFile(diffFile, PNG.sync.write(diff));
console.log(JSON.stringify({ threshold: 0.05, width: source.width, height: source.height, changed, rgbaIdentical: source.data.equals(guard.data), pngIdentical: sourceBytes.equals(guardBytes) }, null, 2));
