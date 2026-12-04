/** Исследовательская проверка кандидата на табличных сборках, без изменения движка приложения. */
import fs from "node:fs";
import path from "node:path";
import Module from "manifold-3d";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { auditAssembly } from "../src/engine/assemblyAudit";
import { buildPart, defaultParams, resolveScope } from "../src/engine/build";
import { ev } from "../src/engine/expr";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";
import { volumeOf } from "../src/engine/mesh";
import { analyzeTopology } from "../src/engine/topology";
import type { PartDef, Registry } from "../src/engine/types";

const reg: Registry = {};
for (const file of fs.readdirSync("src/catalog")) {
  if (!file.endsWith(".json")) continue;
  const def = JSON.parse(fs.readFileSync(path.join("src/catalog", file), "utf8")) as PartDef;
  reg[def.id] = def;
}
const wasm = await Module();
wasm.setup();
const bearing = reg.brg_6000, cage = reg.brg_cage;
const entry = bearing.assembly!.find((e) => e.part === cage.id)!;
let count = 0, failed = 0, maxDifference = 0, maxNormalError = 0, maxBuildMs = 0;
let maxSurfaceDeviation = 0, maxSurfaceCase = "", maxRmsDeviation = 0, maxStlVolumeDifference = 0;
for (const size of Object.keys(bearing.table!)) for (const seal of ["none", "zz", "2rs"]) {
  const params = { ...defaultParams(bearing), size, seal };
  const { scope } = resolveScope(bearing, params);
  const cageParams: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(entry.params ?? {})) cageParams[key] = ev(value, scope) as string | number;
  const res = buildPart(bearing, params, reg);
  const part = res.bodies.find((b) => b.name === "Сепаратор")!;
  const old = part.geo;
  let next;
  try {
    const start = performance.now();
    next = buildExperimentalCage(wasm, cage, cageParams);
    maxBuildMs = Math.max(maxBuildMs, performance.now() - start);
    const topology = analyzeTopology(next), oldVolume = volumeOf(old), nextVolume = volumeOf(next);
    const surface = sampleSurfaceDeviation(old, next);
    if (surface.max > maxSurfaceDeviation) { maxSurfaceDeviation = surface.max; maxSurfaceCase = `${size}/${seal}`; }
    maxRmsDeviation = Math.max(maxRmsDeviation, surface.rms);
    // Тот же binary STLExporter, что используется приложением, но без UI и скачивания.
    const material = new THREE.MeshBasicMaterial();
    let imported: THREE.BufferGeometry | undefined;
    let stlVolumeDifference: number;
    try {
      const mesh = new THREE.Mesh(next, material);
      mesh.updateMatrixWorld(true);
      const data = new STLExporter().parse(mesh, { binary: true }) as DataView;
      imported = new STLLoader().parse(data.buffer as ArrayBuffer);
      const stlTopology = analyzeTopology(imported);
      stlVolumeDifference = Math.abs(volumeOf(imported) - nextVolume) / nextVolume;
      if (stlTopology.open || stlTopology.multi || stlTopology.degenerate || stlTopology.twins ||
          !Number.isFinite(stlVolumeDifference) || stlVolumeDifference > 1e-6) throw new Error(`STL round-trip: ${JSON.stringify(stlTopology)}, отличие объёма ${stlVolumeDifference}`);
      maxStlVolumeDifference = Math.max(maxStlVolumeDifference, stlVolumeDifference);
    } finally { imported?.dispose(); material.dispose(); }
    part.geo = next;
    const contacts = auditAssembly(res);
    const difference = Math.abs(nextVolume - oldVolume) / oldVolume;
    const normals = next.getAttribute("normal");
    let normalError = 0;
    for (let i = 0; i < normals.count; i++) {
      const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
      normalError = Math.max(normalError, Math.abs(length - 1));
    }
    maxDifference = Math.max(maxDifference, difference);
    maxNormalError = Math.max(maxNormalError, normalError);
    count++;
    if (topology.open || topology.multi || topology.degenerate || topology.twins || contacts.length ||
        !Number.isFinite(difference) || oldVolume <= 0 || !Number.isFinite(normalError) || normalError > 0.01 || difference > 0.001) {
      failed++;
      console.log(size, seal, { topology, contacts, relativeVolumeDifference: difference, normalError });
    }
  } catch (error) {
    count++; failed++;
    console.error(size, seal, (error as Error).message);
  } finally {
    const geometries = new Set(res.bodies.map((b) => b.geo));
    geometries.add(old);
    if (next) geometries.add(next);
    for (const geo of geometries) geo.dispose();
  }
}
console.log(`Проверено: ${count}; с отклонениями: ${failed}. Критерии: связность по вершинам, топология, контакт-пары, объём ±0,1%, длина нормалей ±0,01 и STL round-trip.`);
console.log(`Макс. относительное отличие объёма: ${maxDifference}; ошибка длины нормали: ${maxNormalError}; время сборки кандидата: ${maxBuildMs.toFixed(1)} мс.`);
console.log(`Симметричная выборка поверхностей (до 256 треугольников на каждую сторону, вершины и центры): максимум ${maxSurfaceDeviation} мм (${maxSurfaceCase}), максимум RMS ${maxRmsDeviation} мм.`);
console.log(`Binary STL через Three.js STLExporter/STLLoader: макс. относительное отличие объёма ${maxStlVolumeDifference}; topology проверяется после импорта.`);
console.log("Выборка не является расстоянием Хаусдорфа; экспорт проверен только Three.js без трансформаций. Проверки приближённые, свободные параметры не перебраны, рабочее приложение использует прежнее ядро.");
if (failed) process.exitCode = 1;
