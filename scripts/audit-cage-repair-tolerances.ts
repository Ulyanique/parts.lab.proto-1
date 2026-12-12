/* Изолированный факторный опыт: допуски копии ремонта, не production. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { repairGeometry as original, WELD_EPS } from "../src/engine/topology";
import { repairGeometry as study } from "./cage-guard-topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { guardMetrics, sameGeometryBuffers } from "./cage-guard-metrics";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const selected = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-source-normals-2026-12-03/sampled-48.json", "utf8")) as { cases: {i: number; params: Record<string, number>}[] };
const case40 = selected.cases.find(x => x.i === 40); if (!case40) throw new Error("Нет case 40");
const base = { dm: 35.2163, Dw: 2.75128, Z: 18 }, r = 0.54*base.Dw;
const cases = [
  { id: "pole-negative", params: { ...base, heightLimit: r - 0.00001 } },
  { id: "pole-neighbor", params: { ...base, heightLimit: r - 0.000001 } },
  { id: "pole-zero", params: { ...base, heightLimit: r } },
  { id: "case-40", params: case40.params },
];
const expected = "0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c";
assert.equal(createHash("sha256").update(fs.readFileSync("src/engine/topology.ts")).digest("hex"), expected, "Копию ремонта требуется сверить");
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-repair-tolerances-")), material = new THREE.MeshBasicMaterial();
const manifest: { name: string; variant: string; filename: string; sha256: string }[] = [], results = [];
const save = (g: THREE.BufferGeometry, filename: string) => {
  const m = new THREE.Mesh(g, material); m.updateMatrixWorld(true);
  const b = new STLExporter().parse(m, { binary: true }) as DataView, bytes = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  fs.writeFileSync(path.join(out, filename), bytes, { flag: "wx" });
  return createHash("sha256").update(bytes).digest("hex");
};
try {
  for (const c of cases) {
    let raw: THREE.BufferGeometry | undefined;
    try { const t = sourceNormalTrial(wasm, def, c.params, false, g => { raw = g.clone(); }, undefined, "hybrid"); t.geometry.dispose(); }
    catch (e) { if (!(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; }
    if (!raw) throw new Error("Нет сырой сетки");
    const baseline = original(raw); if (baseline === raw) throw new Error("Пустая сетка");
    try {
      const rawHash = save(raw, `${c.id}-raw.stl`);
      const originalMetrics = guardMetrics(baseline);
      for (const shortEdgeScale of [0, 0.5, 1]) for (const splitSearchScale of [0, 0.5, 1]) {
        const g = study(raw, WELD_EPS, undefined, 0, undefined, undefined, { shortEdgeScale, splitSearchScale });
        if (g === raw) throw new Error("Пустая исследовательская сетка");
        try {
          const variant = `short-${shortEdgeScale}-split-${splitSearchScale}`, filename = `${c.id}-${variant}.stl`;
          const same = sameGeometryBuffers(baseline, g);
          if (shortEdgeScale === 1 && splitSearchScale === 1) assert.ok(same, "Исследовательский baseline не совпал с production");
          const sha256 = save(g, filename), metric = guardMetrics(g);
          const deviation = same ? { max: 0, rms: 0, samples: 0, exactBuffers: true } : { ...sampleSurfaceDeviation(baseline, g, 1024), exactBuffers: false };
          results.push({ id: c.id, params: c.params, rawHash, shortEdgeScale, splitSearchScale, sameBuffersAsBaseline: same, sha256, metric, baselineMetric: originalMetrics, surfaceDeviation: deviation });
          manifest.push({ name: c.id, variant, filename, sha256 });
        } finally { g.dispose(); }
      }
    } finally { baseline.dispose(); raw.dispose(); }
  }
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ scope: "hybrid study only; same raw Boolean per case; no production modification", weldEpsMm: WELD_EPS, originalShortEdgeMm: 2*WELD_EPS, originalSplitSearchMm: 4*WELD_EPS, note: "Only short-edge collapsing and onEdge search thresholds are scaled. Welding, cleanup, flap, zip and fill tolerances remain at their original values; zero disables each selected operation, not all later repair.", results }, null, 2));
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(out);
} finally { material.dispose(); }
