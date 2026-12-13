/* Изолированный эксперимент: высота обрезки гибрида, не production. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { resolveScope } from "../src/engine/build";
import { repairGeometry } from "../src/engine/topology";
import { guardMetrics } from "./cage-guard-metrics";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const old = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-hybrid-trial-2026-12-03/sampled-49.json", "utf8")) as { results: { i: number; params: Record<string, number>; variants: { form: string; metric: unknown }[] }[] };
const selected = new Set(process.argv[2] ? process.argv[2].split(",").map(Number) : [0, 6, 8, 18, 21, 24, 27, 30, 36, 40]);
const cases = old.results.filter(c => selected.has(c.i));
assert.equal(cases.length, selected.size);
const heights: (number | "original")[] = ["original", 0, 0.5, 0.52, 0.523, 0.524, 0.525, 0.526, 0.53, 0.54, 0.56, 0.58, 1000];
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-height-domain-")), mat = new THREE.MeshBasicMaterial();
const rows = [], manifest = [];
try {
  for (const c of cases) for (const h of heights) {
    // 0 and 1000 exercise both clamp ends, intermediate inputs are multiples of Dw.
    const limit = h === "original" ? c.params.heightLimit : h === 0 || h === 1000 ? h : h * c.params.Dw;
    const params = { ...c.params, heightLimit: limit };
    const { scope } = resolveScope(def, params);
    let raw: THREE.BufferGeometry | undefined, error: string | undefined;
    try { const t = sourceNormalTrial(wasm, def, params, false, g => { raw = g.clone(); }, undefined, "hybrid"); t.geometry.dispose(); }
    catch (e) { if (!(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; error = e.message; }
    if (!raw) throw new Error("Сырая сетка не получена");
    let fixed: THREE.BufferGeometry | undefined;
    try {
      fixed = repairGeometry(raw); if (fixed === raw) throw new Error("Пустая сетка");
      const metric = guardMetrics(fixed);
      if (h === "original") assert.deepEqual(metric, c.variants.find(v => v.form === "hybrid")?.metric, `Baseline ${c.i} изменён`);
      if (c.i === 24 && (h === "original" || h === 0.52 || h === 0.54 || h === 0.58)) {
        const write = (geometry: THREE.BufferGeometry, file: string) => {
          const m = new THREE.Mesh(geometry, mat); m.updateMatrixWorld(true);
          const data = new STLExporter().parse(m, { binary: true }) as DataView;
          fs.writeFileSync(path.join(out, file), Buffer.from(data.buffer, data.byteOffset, data.byteLength), { flag: "wx" });
        };
        const file = `24-${h}.stl`; write(fixed, file);
        if (h === 0.54) write(raw, "24-0.54-raw.stl");
        manifest.push({ name: "24", variant: String(h), filename: file });
      }
      rows.push({ i: c.i, h, params, ztop: Number(scope.ztop), ztopOverDw: Number(scope.ztop)/c.params.Dw, metric, ...(error ? { error } : {}) });
    } finally { if (fixed && fixed !== raw) fixed.dispose(); raw.dispose(); }
  }
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ note: "Hybrid research model only; finite height samples, connectivity not mechanical suitability.", rows }, null, 2));
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(out);
} finally { mat.dispose(); }
