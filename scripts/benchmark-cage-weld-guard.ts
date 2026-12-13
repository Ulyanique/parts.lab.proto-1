/* Однопоточный локальный микробенчмарк ремонта готовой сырой сетки; не скорость приложения. */
import fs from "node:fs";
import { performance } from "node:perf_hooks";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { repairGeometry, WELD_EPS } from "../src/engine/topology";
import { repairGeometry as guardRepair } from "./cage-guard-topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const wasm = await Module(); wasm.setup();
const cases: { name: string; params: Record<string, number> }[] = [
  { name: "default", params: {} },
  { name: "17", params: { dm: 39.8782, Dw: 4.60822, Z: 20 } },
  { name: "40", params: { dm: 258.0513, Dw: 10.08268, Z: 8 } },
];
const result = [];
for (const c of cases) {
  let raw: THREE.BufferGeometry | undefined;
  const trial = sourceNormalTrial(wasm, def, c.params, false, g => { raw = g.clone(); }); trial.geometry.dispose();
  const input = raw!, times: Record<string, number[]> = { baseline: [], guard: [] };
  try {
    for (let i = 0; i < 7; i++) {
      const variants = i % 2 ? ["guard", "baseline"] : ["baseline", "guard"];
      for (const mode of variants) {
        const start = performance.now();
        const output = mode === "baseline" ? repairGeometry(input) : guardRepair(input, WELD_EPS, { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 });
        const ms = performance.now() - start;
        if (i > 1) times[mode].push(ms); // два парных прогрева
        if (output !== input) output.dispose();
      }
    }
    const median = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)];
    result.push({ ...c, timesMs: times, medianMs: { baseline: median(times.baseline), guard: median(times.guard) } });
  } finally { input.dispose(); }
}
console.log(JSON.stringify({ node: process.version, method: "one process, same raw mesh, 2 paired warmups + 5 alternating paired runs; timings include allocations, exclude Boolean and rendering", result }, null, 2));
