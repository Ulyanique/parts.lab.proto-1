/* Детализация случая 12: короткие рёбра после разных ограничений guard. */
import fs from "node:fs";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { WELD_EPS } from "../src/engine/topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry } from "./cage-guard-topology";
import { guardMetrics } from "./cage-guard-metrics";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { dm: 124.7073, Dw: 6.24058, Z: 11, heightLimit: 3.55067 };
const wasm = await Module(); wasm.setup();
const results = [];
for (const [degrees, cos] of [[90, 0], [60, 0.5], [30, Math.sqrt(3) / 2]]) {
  const stats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 };
  const trial = sourceNormalTrial(wasm, def, params, false, undefined, g => repairGeometry(g, WELD_EPS, stats, cos));
  const g = trial.geometry, p = g.getAttribute("position"), idx = g.getIndex()!;
  try {
    const faces = [];
    for (let i = 0; i < idx.count; i += 3) {
      const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, idx.getX(i + k)));
      const edges = [0, 1, 2].map(k => points[k].distanceTo(points[(k + 1) % 3]));
      if (Math.min(...edges) >= 2 * WELD_EPS) continue;
      const area = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).length() / 2;
      faces.push({ triangle: i / 3, edges, area, points: points.map(v => v.toArray()) });
    }
    results.push({ degrees, stats, metrics: guardMetrics(g), shortEdgeThreshold: 2 * WELD_EPS, faces });
  } finally { g.dispose(); }
}
console.log(JSON.stringify({ params, results }, null, 2));
