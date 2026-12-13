/* Снимки из копии ремонта, деталь case 24, δ = −0,00001 мм. Не production. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { repairGeometry as productionRepair, WELD_EPS } from "../src/engine/topology";
import { repairGeometry as studyRepair } from "./cage-guard-topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { sameGeometryBuffers } from "./cage-guard-metrics";

const d = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const p = { dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 0.54*2.75128 - 0.00001 };
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-pole-repair-stages-")), material = new THREE.MeshBasicMaterial(), stages: { stage: string; file: string; triangles: number; sha256: string }[] = [];
const save = (stage: string, g: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(g, material); m.updateMatrixWorld(true);
  const b = new STLExporter().parse(m, { binary: true }) as DataView, bytes = Buffer.from(b.buffer, b.byteOffset, b.byteLength), file = `${stage}.stl`;
  fs.writeFileSync(path.join(out, file), bytes, { flag: "wx" });
  stages.push({ stage, file, triangles: (g.getIndex()?.count ?? g.getAttribute("position").count)/3, sha256: createHash("sha256").update(bytes).digest("hex") });
};
try {
  let raw: THREE.BufferGeometry | undefined;
  const t = sourceNormalTrial(wasm, d, p, false, g => { raw = g.clone(); }, undefined, "hybrid");
  t.geometry.dispose(); if (!raw) throw new Error("Нет сырой сетки");
  try {
    save("raw", raw);
    const baseline = productionRepair(raw), plain = studyRepair(raw), observed = studyRepair(raw, WELD_EPS, undefined, 0, undefined, (s, g, sourceTriangles, parentTriangles) => {
      save(s, g);
      const map = s === "edge-split" ? parentTriangles : sourceTriangles;
      if (["initial-weld", "short-edge-collapse", "remove-weld-twins", "edge-split"].includes(s)) {
        if (!map || map.length !== (g.getIndex()?.count ?? 0)/3) throw new Error("Нет карты исходных треугольников");
        fs.writeFileSync(path.join(out, `${s}-${s === "edge-split" ? "parent" : "source"}-faces.json`), JSON.stringify(map), { flag: "wx" });
      }
    });
    try {
      assert.notEqual(baseline, raw); assert.notEqual(plain, raw); assert.notEqual(observed, raw);
      assert.ok(sameGeometryBuffers(baseline, plain), "Копия отличается от production");
      assert.ok(sameGeometryBuffers(baseline, observed), "Наблюдатель повлиял на результат");
      save("final", baseline);
    } finally { for (const g of [baseline, plain, observed]) if (g !== raw) g.dispose(); }
  } finally { raw.dispose(); }
  const sourceMap = fs.readFileSync(path.join(out, "initial-weld-source-faces.json"));
  const ancestryMaps = ["short-edge-collapse-source-faces.json", "remove-weld-twins-source-faces.json", "edge-split-parent-faces.json"].map(file => ({ file, sha256: createHash("sha256").update(fs.readFileSync(path.join(out, file))).digest("hex") }));
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ params: p, stages, initialWeldSourceMap: { file: "initial-weld-source-faces.json", sha256: createHash("sha256").update(sourceMap).digest("hex") }, ancestryMaps, limitations: "Float32 snapshots from study repair copy; not internal double precision or production change." }, null, 2));
  console.log(out);
} finally { material.dispose(); }
