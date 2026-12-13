/* Отдельная диагностика: масштабирование одной и той же сырой Float32-сетки до ремонта.
 * Масштабирование не является повторной Boolean-операцией и не проверяет изменение параметров детали. */
import fs from "node:fs";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { analyzeTopology, repairGeometry, WELD_EPS } from "../src/engine/topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { inspectNormals, nearestOrientedTriangle } from "./repair-normal-diagnostics";
import { traceWeldTriangle } from "./trace-repair-weld";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const cases: { name: string; params: Record<string, string | number> }[] = [
  { name: "default", params: {} },
  { name: "17", params: { dm: 39.8782, Dw: 4.60822, Z: 20 } },
  { name: "35", params: { dm: 187.3267, Dw: 23.2886, Z: 6 } },
  { name: "40", params: { dm: 258.0513, Dw: 10.08268, Z: 8 } },
];
const scales = [0.25, 0.5, 1, 2, 4];
const wasm = await Module(); wasm.setup();
const report = [];
for (const { name, params } of cases) {
  let raw: THREE.BufferGeometry | undefined;
  const trial = sourceNormalTrial(wasm, def, params, false, g => { raw = g.clone(); });
  trial.geometry.dispose();
  if (!raw) throw new Error("Не получена сырая сетка");
  const unscaledRaw = raw as THREE.BufferGeometry;
  try {
    const before = inspectNormals(unscaledRaw);
    const rawOrigin = (triangle: number) => {
      let start = 0;
      for (const run of trial.runs) { if (triangle < start + run.triangles) return { kind: run.kind, backside: run.backside }; start += run.triangles; }
      throw new Error("Нет run для треугольника");
    };
    const results = [];
    for (const scale of scales) {
      const input = unscaledRaw.clone();
      input.scale(scale, scale, scale);
      const fixed = repairGeometry(input);
      try {
        if (fixed === input) throw new Error("Ремонт вернул исходную сетку");
        const topo = analyzeTopology(fixed);
        // Normalize back to the original coordinates for comparison; the scaled repair already happened.
        const normalized = fixed.toNonIndexed();
        normalized.scale(1 / scale, 1 / scale, 1 / scale);
        try {
          const repaired = inspectNormals(normalized);
          const matches = repaired.low.map(triangle => {
            const closestRawTriangle = nearestOrientedTriangle(unscaledRaw, triangle.points);
            const weldTrace = name === "17" && scale === 1 ? traceWeldTriangle(unscaledRaw, closestRawTriangle.triangle) : undefined;
            return { ...triangle, closestRawTriangle: { ...closestRawTriangle, origin: rawOrigin(closestRawTriangle.triangle) }, ...(weldTrace ? { weldTrace } : {}) };
          });
          results.push({ scale, effectiveWeldEpsInOriginalUnits: WELD_EPS / scale, topologyAtScaledUnits: topo, triangleCount: repaired.triangleCount, lowCount: repaired.low.length, minDot: repaired.minDot, maxLowAreaOriginalUnits: Math.max(0, ...repaired.low.map(t => t.area)), matches });
        } finally { normalized.dispose(); }
      } finally { if (fixed !== input) fixed.dispose(); input.dispose(); }
    }
    report.push({ name, params, raw: { triangleCount: before.triangleCount, lowCount: before.low.length, minDot: before.minDot, low: before.low.map(t => ({ ...t, origin: rawOrigin(t.triangle) })) }, results });
  } finally { unscaledRaw.dispose(); }
}
console.log(JSON.stringify({ method: "float32 raw Boolean output uniformly scaled before existing repair; fixed absolute tolerances remain in scaled units; coordinates normalized back afterward", scales, report }, null, 2));
