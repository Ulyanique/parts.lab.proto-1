/* Ограничение вращения сохранившихся граней: изолированное исследование, не production. */
import fs from "node:fs";
import { createHash } from "node:crypto";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { WELD_EPS, repairGeometry } from "../src/engine/topology";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry as studyRepair, type GuardStats } from "./cage-guard-topology";
import { guardMetrics, sameGeometryBuffers } from "./cage-guard-metrics";

const topologyHash = "0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c";
if (createHash("sha256").update(fs.readFileSync("src/engine/topology.ts")).digest("hex") !== topologyHash) throw new Error("Снимок ремонта устарел");
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const previous = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-weld-guard-2026-12-03/sampled-48.json", "utf8")) as { results: { i: number; params: Record<string, number>; priorStatus: string; baseline: unknown; guarded: unknown; guard: unknown }[] };
const mode = process.argv[2] ?? "sampled";
if (mode !== "sampled" && mode !== "scales") throw new Error("Режимы: sampled, scales");
const cases = mode === "sampled" ? previous.results : [
  { i: -1, params: {}, priorStatus: "default" },
  ...[17, 24, 35, 40].map(i => { const result = previous.results.find(r => r.i === i); if (!result) throw new Error(`Нет случая ${i}`); return result; }),
];
const scales = mode === "sampled" ? [1] : [0.25, 0.5, 1, 2, 4];
const limits = [{ degrees: 90, cos: 0 }, { degrees: 60, cos: 0.5 }, { degrees: 30, cos: Math.sqrt(3) / 2 }];
const wasm = await Module(); wasm.setup();
const results = [];
for (const c of cases) {
  let raw: THREE.BufferGeometry | undefined, trialError: string | undefined;
  try { const trial = sourceNormalTrial(wasm, def, c.params, false, g => { raw = g.clone(); }); trial.geometry.dispose(); }
  catch (e) { trialError = String(e); }
  if (!raw) throw new Error(`Нет сырой сетки ${c.i}: ${trialError}`);
  const original: THREE.BufferGeometry = raw;
  try {
    for (const scale of scales) {
      const input = original.clone();
      // Uniform positive scaling changes only coordinates. BufferGeometry.scale()
      // would also renormalize already stored Float32 normals, even at factor 1.
      if (scale !== 1) {
        const p = input.getAttribute("position");
        for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * scale, p.getY(i) * scale, p.getZ(i) * scale);
      }
      const baseline = repairGeometry(input);
      let guard90: THREE.BufferGeometry | undefined;
      try {
        const baselineMetrics = guardMetrics(baseline);
        const variants = [];
        for (const limit of limits) {
          const stats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0, ...(limit.degrees !== 90 ? { rejectedAngle: 0 } : {}) };
          const output = studyRepair(input, WELD_EPS, stats, limit.cos);
          try {
            const metric = guardMetrics(output);
            if (limit.degrees === 90) guard90 = output.clone();
            if (!guard90) throw new Error("Нет базового guard");
            const sameAs90 = sameGeometryBuffers(output, guard90);
            const deviation = sameAs90 ? undefined : sampleSurfaceDeviation(output, guard90, Math.max(metric.triangles, guardMetrics(guard90).triangles));
            variants.push({ maxRotationDegrees: limit.degrees, stats, metric, sameAs90, ...(deviation ? { surfaceDeviationFrom90: deviation } : {}) });
          } finally { if (output !== input) output.dispose(); }
        }
        // Регрессия к предыдущему снимку при scale=1; отчёт не скрывает расхождение.
        const old = previous.results.find(r => r.i === c.i);
        if (scale === 1 && old && (JSON.stringify(old.baseline) !== JSON.stringify(baselineMetrics) || JSON.stringify(old.guarded) !== JSON.stringify(variants[0].metric) || JSON.stringify(old.guard) !== JSON.stringify(variants[0].stats))) throw new Error(`Результат прежнего guard изменился: ${c.i}`);
        results.push({ i: c.i, params: c.params, priorStatus: c.priorStatus, ...(trialError ? { trialError } : {}), scale, baseline: baselineMetrics, variants });
      } finally { guard90?.dispose(); if (baseline !== input) baseline.dispose(); input.dispose(); }
    }
  } finally { original.dispose(); }
}
console.log(JSON.stringify({ mode, topologyHash, seed: "0x51a7c0de", note: "Same float32 raw Boolean mesh scaled before repair; absolute repair tolerances remain fixed", results }, null, 2));
