/** Исследование свободных параметров: ошибки и непрошедшие топологию варианты — наблюдения, не норматив. */
import fs from "node:fs";
import Module from "manifold-3d";
import { buildPart, defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";
import { volumeOf } from "../src/engine/mesh";
import { analyzeTopology } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";
import type { BufferGeometry } from "three";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const wasm = await Module();
wasm.setup();
let count = 0, bothBuilt = 0, bothRejected = 0, different = 0, candidateDefects = 0;
let maxSurface = 0, maxVolume = 0;
for (const dm of [10, 40, 100, 300]) for (const Z of [5, 8, 16, 24]) for (const ratio of [0.3, 0.7, 0.98]) {
  const Dw = +(dm * Math.sin(Math.PI / Z) * ratio).toFixed(6);
  if (Dw < 1.5 || Dw > 30) continue; // видимые границы поля Dw
  const params = { ...defaultParams(def), dm, Dw, Z };
  let old: BufferGeometry | undefined, candidate: BufferGeometry | undefined;
  let oldError = "", candidateError = "";
  try {
    try { old = buildPart(def, params, { [def.id]: def }).bodies[0].geo; }
    catch (e) { oldError = (e as Error).message; }
    try { candidate = buildExperimentalCage(wasm, def, params); }
    catch (e) { candidateError = (e as Error).message; }
    count++;
    if (!old && !candidate) { bothRejected++; console.log(`оба отказа ${dm}/${Dw}/${Z}: CSG=${oldError}; Manifold=${candidateError}`); }
    else if (!old || !candidate) { different++; console.log(`различие ${dm}/${Dw}/${Z}: CSG=${oldError || "собран"}; Manifold=${candidateError || "собран"}`); }
    else {
      bothBuilt++;
      const topology = analyzeTopology(candidate);
      if (topology.open || topology.multi || topology.degenerate || topology.twins) {
        candidateDefects++; console.log(`топология кандидата ${dm}/${Dw}/${Z}: ${JSON.stringify(topology)}`);
      }
      const surface = sampleSurfaceDeviation(old, candidate);
      maxSurface = Math.max(maxSurface, surface.max);
      maxVolume = Math.max(maxVolume, Math.abs(volumeOf(candidate) - volumeOf(old)) / volumeOf(old));
    }
  } finally { old?.dispose(); candidate?.dispose(); }
}
console.log(`Сочетаний: ${count}; обе сборки: ${bothBuilt}; оба отказа: ${bothRejected}; различия отказов: ${different}; кандидат с топологическими предупреждениями: ${candidateDefects}.`);
console.log(`На обеих собранных: макс. выборочное расстояние ${maxSurface} мм; макс. относительное различие объёма ${maxVolume}.`);
console.log("Отказы не классифицируются автоматически как корректные; поверхностная выборка неполна. Это не валидация всей области и не обоснование замены рабочего ядра.");
