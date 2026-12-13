/** Детерминированное исследование свободных параметров, без заявления полноты области. */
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
const wasm = await Module(); wasm.setup();
let seed = 0x51a7c0de;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
let both = 0, bothReject = 0, unexpectedReject = 0, differences = 0, defects = 0, maxSurface = 0, maxVolume = 0;
let maxSurfaceCase = '', maxVolumeCase = '';
for (let i = 0; i < 48; i++) {
  const Z = 5 + Math.floor(random() * 20);
  const dm = +(15 + random() * 285).toFixed(4);
  const upper = Math.min(30, dm * Math.sin(Math.PI / Z) * 0.99);
  const Dw = +(1.5 + random() * (upper - 1.5)).toFixed(5);
  // В том числе высоты, не используемые каталогом.
  const heightLimit = i % 3 === 0 ? +(Dw * (0.45 + random() * 0.16)).toFixed(5) : 1000;
  const params = { ...defaultParams(def), dm, Dw, Z, heightLimit };
  let old: BufferGeometry | undefined, next: BufferGeometry | undefined, oldError = '', nextError = '';
  try {
    try { old = buildPart(def, params, { [def.id]: def }).bodies[0].geo; } catch (error) { oldError = String(error); }
    try { next = buildExperimentalCage(wasm, def, params); } catch (error) { nextError = String(error); }
    if (!old && !next) {
      bothReject++;
      const expected = `распалась на ${Z} компонентов`;
      if (!oldError.includes(expected) || !nextError.includes(expected)) unexpectedReject++;
      console.log(`оба отказа ${i} ${JSON.stringify(params)}: ${oldError} | ${nextError}`);
    }
    else if (!old || !next) { differences++; console.log(`различие ${i} ${JSON.stringify(params)}: ${oldError || 'собран'} | ${nextError || 'собран'}`); }
    else {
      both++;
      const t = analyzeTopology(next);
      if (t.open || t.multi || t.degenerate || t.twins) { defects++; console.log(`топология ${i}: ${JSON.stringify(t)}`); }
      const surface = sampleSurfaceDeviation(old, next).max, oldVolume = volumeOf(old);
      const relativeVolume = Math.abs(volumeOf(next) - oldVolume) / oldVolume;
      if (!Number.isFinite(surface) || !Number.isFinite(relativeVolume) || oldVolume <= 0 || relativeVolume > 0.001) {
        defects++; console.log(`некорректные метрики ${i}: ${surface}, ${relativeVolume}`);
      }
      if (surface > maxSurface) { maxSurface = surface; maxSurfaceCase = JSON.stringify(params); }
      if (relativeVolume > maxVolume) { maxVolume = relativeVolume; maxVolumeCase = JSON.stringify(params); }
    }
  } finally { old?.dispose(); next?.dispose(); }
}
console.log(`seed=0x51a7c0de, 48 случаев: обе сборки ${both}, оба отказа ${bothReject} (неожиданных ${unexpectedReject}), расхождения ${differences}, дефекты топологии кандидата ${defects}.`);
console.log(`Максимум выборочного расстояния ${maxSurface} мм (${maxSurfaceCase}), разница объёма ${maxVolume} (${maxVolumeCase}); исследование, не норматив и не полный перебор.`);
if (differences || defects || unexpectedReject) process.exitCode = 1;
