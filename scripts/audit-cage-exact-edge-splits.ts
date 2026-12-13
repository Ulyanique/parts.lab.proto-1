/* Эксперимент: строго коллинеарные Float32 точки на рёбрах; не production. */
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
import { repairGeometry as study, type ExactSplitStats } from "./cage-guard-topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { guardMetrics, sameGeometryBuffers } from "./cage-guard-metrics";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const prior = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-repair-tolerances-2026-12-03/results.json", "utf8")) as { results: {id: string; params: Record<string, number>; rawHash: string; shortEdgeScale: number; splitSearchScale: number; sha256: string}[] };
const ids = ["pole-negative", "pole-neighbor", "pole-zero", "case-40"];
const expected = "0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c";
assert.equal(createHash("sha256").update(fs.readFileSync("src/engine/topology.ts")).digest("hex"), expected);
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-exact-edge-")), material = new THREE.MeshBasicMaterial();
const manifest: { name: string; variant: string; filename: string; sha256: string }[] = [], results = [];
const save = (g: THREE.BufferGeometry, filename: string) => {
  const m = new THREE.Mesh(g, material); m.updateMatrixWorld(true);
  const b = new STLExporter().parse(m, { binary: true }) as DataView, bytes = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  fs.writeFileSync(path.join(out, filename), bytes, { flag: "wx" });
  return createHash("sha256").update(bytes).digest("hex");
};
try {
  for (const id of ids) {
    const entry = prior.results.find(x => x.id === id); if (!entry) throw new Error("Нет контрольной пробы");
    let raw: THREE.BufferGeometry | undefined;
    try { const t = sourceNormalTrial(wasm, def, entry.params, false, g => { raw = g.clone(); }, undefined, "hybrid"); t.geometry.dispose(); }
    catch (e) { if (!(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; }
    if (!raw) throw new Error("Нет сырой сетки");
    const baseline = original(raw); if (baseline === raw) throw new Error("Пустая сетка");
    try {
      const rawHash = save(raw, `${id}-raw.stl`); assert.equal(rawHash, entry.rawHash);
      for (const shortEdgeScale of [0, 1]) {
        const stats: ExactSplitStats = { candidateVisits: 0, acceptedVisits: 0, rejectedVisits: 0 };
        const examples: { a: number[]; b: number[]; point: number[]; accepted: boolean }[] = [];
        const g = study(raw, WELD_EPS, undefined, 0, undefined, undefined, { shortEdgeScale, exactSplitOnly: true, exactSplitStats: stats, exactSplitObserver: (a,b,point,accepted) => {
          examples.push({ a, b, point, accepted });
        } });
        const clean = study(raw, WELD_EPS, undefined, 0, undefined, undefined, { shortEdgeScale, exactSplitOnly: true });
        const off = study(raw, WELD_EPS, undefined, 0, undefined, undefined, { shortEdgeScale, splitSearchScale: 0 });
        try {
          assert.notEqual(g, raw); assert.notEqual(clean, raw); assert.notEqual(off, raw);
          assert.ok(sameGeometryBuffers(g, clean), "Наблюдатель изменил расчёт");
          assert.equal(stats.candidateVisits, stats.acceptedVisits + stats.rejectedVisits);
          const variant = `short-${shortEdgeScale}-exact`, filename = `${id}-${variant}.stl`;
          const sha256 = save(g, filename), offHash = save(off, `${id}-short-${shortEdgeScale}-off.stl`);
          const offPrior = prior.results.find(x => x.id === id && x.shortEdgeScale === shortEdgeScale && x.splitSearchScale === 0);
          assert.equal(offHash, offPrior?.sha256, "Контроль отключённого поиска отличается от прошлой серии");
          const same = sameGeometryBuffers(baseline,g), sameOff = sameGeometryBuffers(off,g);
          const deviation = same ? { max: 0, rms: 0, samples: 0, exactBuffers: true } : { ...sampleSurfaceDeviation(baseline,g,1024), exactBuffers: false };
          results.push({ id, params: entry.params, rawHash, shortEdgeScale, sha256, offHash, priorDefaultHash: prior.results.find(x => x.id === id && x.shortEdgeScale === 1 && x.splitSearchScale === 1)?.sha256, sameBuffersAsBaseline: same, sameBuffersAsOff: sameOff, metric: guardMetrics(g), surfaceDeviation: deviation, stats, examples });
          manifest.push({ name: id, variant, filename, sha256 });
        } finally { for (const mesh of [g,clean,off]) if (mesh !== raw) mesh.dispose(); }
      }
    } finally { baseline.dispose(); raw.dispose(); }
  }
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ scope: "Strict Float32 collinearity applied only to points already accepted by original onEdge distance, projection and segment tests. Other tolerances unchanged. Candidate visits count repeated calls, not unique geometry.", results }, null, 2));
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(out);
} finally { material.dispose(); }
