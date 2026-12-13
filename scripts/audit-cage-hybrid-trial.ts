/* Гибрид кольца и прежних перемычек, сравнение с короной и кольцом. Только исследование. */
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { defaultParams } from "../src/engine/build";
import { repairGeometry } from "../src/engine/topology";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { guardMetrics } from "./cage-guard-metrics";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const sampled = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-source-normals-2026-12-03/sampled-48.json", "utf8")) as { cases: { i: number; params: Record<string, number> }[] };
const old = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-ring-trial-2026-12-03/sampled-49.json", "utf8")) as { results: { i: number; variants: { form: string; metric: unknown }[] }[] };
const selected = process.argv[2] ? new Set(process.argv[2].split(",").map(Number)) : undefined;
const cases = [{ i: -1, params: {} as Record<string, number> }, ...sampled.cases].filter(c => !selected || selected.has(c.i));
if (!cases.length) throw new Error("Нет выбранных случаев");
const wasm = await Module(); wasm.setup();
const results = [];
for (const c of cases) {
  const p = { ...defaultParams(def), ...c.params }, dm = Number(p.dm), dw = Number(p.Dw), z = Number(p.Z);
  const geos: THREE.BufferGeometry[] = [], variants = [];
  try {
    for (const form of ["crown", "ring", "hybrid"] as const) {
      let raw: THREE.BufferGeometry | undefined, trialError: string | undefined;
      try { const t = sourceNormalTrial(wasm, def, c.params, false, g => { raw = g.clone(); }, repairGeometry, form); t.geometry.dispose(); }
      catch (e) { trialError = String(e); }
      if (!raw) throw new Error(`Нет сырого ${form} ${c.i}: ${trialError}`);
      const g = repairGeometry(raw); if (g === raw) throw new Error("Пустая сетка");
      raw.dispose(); geos.push(g);
      const metric = guardMetrics(g);
      const oldCase = old.results.find(r => r.i === c.i);
      if (form !== "hybrid" && oldCase) assert.deepEqual(metric, oldCase.variants.find(v => v.form === form)?.metric, `Не совпал прошлый ${form} ${c.i}`);
      g.computeBoundingBox(); const bb = g.boundingBox!;
      const copy = g.clone(); const bvh = new MeshBVH(copy); let unsignedMin = Infinity;
      try {
        for (let i = 0; i < z; i++) {
          const angle = i * Math.PI * 2 / z, center = new THREE.Vector3(dm / 2 * Math.cos(angle), dm / 2 * Math.sin(angle), 0);
          const hit = bvh.closestPointToPoint(center); if (!hit) throw new Error("Нет поверхности");
          unsignedMin = Math.min(unsignedMin, hit.distance - dw / 2);
        }
      } finally { copy.dispose(); }
      variants.push({ form, ...(trialError ? { trialError } : {}), metric, bbox: { min: bb.min.toArray(), max: bb.max.toArray() }, ballCenterSurfaceDistanceMinusRadius: unsignedMin });
    }
    const deviation = { crownHybrid: sampleSurfaceDeviation(geos[0], geos[2], 256), ringHybrid: sampleSurfaceDeviation(geos[1], geos[2], 256) };
    results.push({ i: c.i, params: c.params, variants, surfaceDeviation: deviation });
  } finally { for (const g of geos) g.dispose(); }
}
console.log(JSON.stringify({ seed: "0x51a7c0de", caveat: "Separate shape trial; ball-center distance is unsigned, not proof of clearance or containment. Surface deviations are sampled, not Hausdorff.", results }, null, 2));
