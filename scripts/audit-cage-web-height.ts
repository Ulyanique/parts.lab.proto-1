/* Контролируемое изменение одной плоскости коробки; не production. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { repairGeometry } from "../src/engine/topology";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";
import { guardMetrics } from "./cage-guard-metrics";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import type { WebHeightProbe } from "./cage-web-height-probe";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const old = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-hybrid-trial-2026-12-03/sampled-49.json", "utf8")) as { results: { i: number; params: Record<string, number>; variants: { form: string; metric: unknown }[] }[] };
const selected = process.argv[2] === "all" ? new Set(old.results.map(c => c.i)) : process.argv[2] ? new Set(process.argv[2].split(",").map(Number)) : new Set([-1, 8, 24, 40]);
const writeStls = process.argv[3] !== "no-stl";
const cases = old.results.filter(c => selected.has(c.i)); if (!cases.length || cases.length !== selected.size) throw new Error("Неизвестные случаи");
const variants: WebHeightProbe[] = ["baseline", "top-aligned", "bottom-up", "bottom-down"];
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-web-height-")), mat = new THREE.MeshBasicMaterial();
const results = [], stls = [];
const exportSTL = (geo: THREE.BufferGeometry, file: string) => {
  const m = new THREE.Mesh(geo, mat); m.updateMatrixWorld(true);
  const data = new STLExporter().parse(m, { binary: true }) as DataView;
  fs.writeFileSync(path.join(out, file), Buffer.from(data.buffer, data.byteOffset, data.byteLength), { flag: "wx" });
};
try {
  for (const c of cases) {
    const geos: THREE.BufferGeometry[] = [], rows = [];
    try {
      for (const probe of variants) {
        let raw: THREE.BufferGeometry | undefined, error: string | undefined;
        try { const t = sourceNormalTrial(wasm, def, c.params, false, g => { raw = g.clone(); }, repairGeometry, "hybrid", undefined, probe); t.geometry.dispose(); }
        catch (e) { if (!(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; error = e.message; }
        if (!raw) throw new Error("Нет сырой сетки");
        if (writeStls && c.i === 40) exportSTL(raw, `${c.i}-${probe}-raw.stl`);
        const g = repairGeometry(raw); if (g === raw) throw new Error("Пустая сетка");
        raw.dispose(); geos.push(g);
        const metric = guardMetrics(g);
        if (probe === "baseline") assert.deepEqual(metric, c.variants.find(v => v.form === "hybrid")?.metric, `Baseline изменён ${c.i}`);
        g.computeBoundingBox();
        if (writeStls) { const file = `${c.i}-${probe}.stl`; exportSTL(g, file); stls.push({ name: String(c.i), variant: probe, filename: file }); }
        rows.push({ probe, metric, ...(error ? { error } : {}), bbox: { min: g.boundingBox!.min.toArray(), max: g.boundingBox!.max.toArray() } });
      }
      const deviations = variants.slice(1).map((probe, i) => ({ probe, sample: sampleSurfaceDeviation(geos[0], geos[i + 1], 256) }));
      results.push({ i: c.i, params: c.params, variants: rows, deviations });
    } finally { for (const g of geos) g.dispose(); }
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(stls, null, 2));
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ caveat: "Not production; height perturbations change input geometry. Sampled deviations are not Hausdorff.", results }, null, 2));
  console.log(out);
} finally { mat.dispose(); }
