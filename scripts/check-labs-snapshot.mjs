#!/usr/bin/env node
/** Read-only SHA-256 inventory check; never executes files from the snapshot. */
import { createHash } from 'node:crypto';
import { readFile, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';

async function inspect(root) {
  if (!(await lstat(root)).isDirectory()) throw new Error('Путь должен быть обычной директорией.');
  const files = new Set();
  async function walk(dir, prefix = '') {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const name = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(path.join(dir, e.name), name);
      else if (e.isFile()) files.add(name);
      else throw new Error(`Символическая ссылка или специальный файл: ${name}`);
    }
  }
  await walk(root);
  if (!files.has('manifest.json')) throw new Error('Нет manifest.json');
  const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
  if (manifest.standard !== 'LABS' || typeof manifest.version !== 'string' || !manifest.version || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) throw new Error('Некорректный формат манифеста.');
  const entries = Object.entries(manifest.files);
  if (!entries.length) throw new Error('Пустой список файлов.');
  const allowed = new Set(['manifest.json']);
  for (const [name, expected] of entries) {
    if (!name || name === 'manifest.json' || name.includes('\\') || name.startsWith('/') || name.split('/').some(part => !part || part === '.' || part === '..') || typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) throw new Error(`Недопустимая запись манифеста: ${name}`);
    if (!files.has(name)) throw new Error(`Нет файла: ${name}`);
    const actual = createHash('sha256').update(await readFile(path.join(root, ...name.split('/')))).digest('hex');
    if (actual !== expected) throw new Error(`SHA-256 не совпадает: ${name}`);
    allowed.add(name);
  }
  const extra = [...files].filter(file => !allowed.has(file));
  if (extra.length) throw new Error(`Файлы вне манифеста: ${extra.join(', ')}`);
  return { version: manifest.version, checked: entries.length };
}

try {
  const result = await inspect(path.resolve(process.argv[2] ?? 'docs/labs/standards'));
  console.log(`Снимок LABS ${result.version}: ${result.checked} файлов SHA-256 проверены, лишних файлов нет.`);
} catch (error) {
  console.error(`Проверка снимка LABS: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
