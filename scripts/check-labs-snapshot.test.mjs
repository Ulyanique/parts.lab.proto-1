import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./check-labs-snapshot.mjs', import.meta.url));
const hash = data => createHash('sha256').update(data).digest('hex');
const check = root => spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
const withSnapshot = async fn => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'labs-manifest-test-'));
  try {
    await mkdir(path.join(root, 'tokens'));
    await writeFile(path.join(root, 'tokens', 'test.txt'), 'ok');
    await writeFile(path.join(root, 'manifest.json'), JSON.stringify({ standard: 'LABS', version: 'test', files: { 'tokens/test.txt': hash('ok') } }));
    await fn(root);
  } finally { await rm(root, { recursive: true, force: true }); }
};

test('верный снимок проходит, изменение содержимого обнаруживается', () => withSnapshot(async root => {
  assert.equal(check(root).status, 0);
  await writeFile(path.join(root, 'tokens', 'test.txt'), 'changed');
  const result = check(root); assert.equal(result.status, 1); assert.match(result.stderr, /SHA-256 не совпадает/);
}));
test('отсутствующий и лишний файл отклоняются', () => withSnapshot(async root => {
  await rm(path.join(root, 'tokens', 'test.txt'));
  assert.match(check(root).stderr, /Нет файла/);
  await writeFile(path.join(root, 'tokens', 'test.txt'), 'ok');
  await writeFile(path.join(root, 'extra'), 'extra');
  assert.match(check(root).stderr, /вне манифеста/);
}));
test('выход за каталог и символические ссылки отклоняются', () => withSnapshot(async root => {
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify({ standard: 'LABS', version: 'test', files: { '../outside': hash('x') } }));
  assert.match(check(root).stderr, /Недопустимая запись/);
  await symlink('tokens/test.txt', path.join(root, 'link'));
  assert.match(check(root).stderr, /Символическая ссылка/);
}));
