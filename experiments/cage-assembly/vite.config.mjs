import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({ root, plugins: [viteSingleFile()], build: { outDir: path.resolve(root, '../../dist/cage-assembly'), emptyOutDir: true } });
