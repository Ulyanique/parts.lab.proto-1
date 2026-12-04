/** Короткий сравнительный замер Node, не бенчмарк пользовательских устройств. */
import fs from "node:fs";
import Module from "manifold-3d";
import { buildPart, defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import type { PartDef } from "../src/engine/types";

const mode = process.argv[2];
if (mode !== "current" && mode !== "experimental") throw new Error("Укажите current или experimental");
if (!global.gc) throw new Error("Запустите Node с --expose-gc");
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const wasm = mode === "experimental" ? await Module() : null;
wasm?.setup();
const duration: number[] = [], rss: number[] = [], heaps: number[] = [];
for (let i = 0; i < 40; i++) {
  const start = performance.now();
  const geometry = mode === "experimental" ? buildExperimentalCage(wasm!, def) : buildPart(def, defaultParams(def), { [def.id]: def }).bodies[0].geo;
  const elapsed = performance.now() - start;
  geometry.dispose();
  global.gc();
  if (i >= 10) {
    duration.push(elapsed);
    const memory = process.memoryUsage(); rss.push(memory.rss); heaps.push(memory.heapUsed);
  }
}
const sorted = [...duration].sort((a, b) => a - b);
const mib = (n: number) => +(n / 1024 / 1024).toFixed(1);
console.log(JSON.stringify({ mode, node: process.version, warmup: 10, measured: duration.length,
  p50_ms: +sorted[Math.floor((sorted.length - 1) * 0.5)].toFixed(1),
  p95_ms: +sorted[Math.ceil((sorted.length - 1) * 0.95)].toFixed(1),
  rss_mib: { first: mib(rss[0]), last: mib(rss.at(-1)!), max_after_gc: mib(Math.max(...rss)) },
  heap_mib: { first: mib(heaps[0]), last: mib(heaps.at(-1)!), max_after_gc: mib(Math.max(...heaps)) },
}, null, 2));
console.log("RSS/heap измерены только между сборками после принудительного GC; пиковые значения во время сборки, длительные утечки и мобильные устройства не оценены.");
