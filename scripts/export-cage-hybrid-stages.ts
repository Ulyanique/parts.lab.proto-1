/* Снимки результатов отдельных Boolean-операций. Только изолированное исследование. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { dm: 258.0513, Dw: 10.08268, Z: 8, heightLimit: 1000 };
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-hybrid-stages-"));
const material = new THREE.MeshBasicMaterial();
const stages: { stage: string; file: string; sha256: string; triangles: number; runs: { start: number; end: number; kind: string; index?: number; backside: boolean }[] }[] = [];
const save = (name: string, g: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(g, material); m.updateMatrixWorld(true);
  const data = new STLExporter().parse(m, { binary: true }) as DataView;
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  fs.writeFileSync(path.join(out, name), bytes, { flag: "wx" });
  return createHash("sha256").update(bytes).digest("hex");
};
try {
  const result = sourceNormalTrial(wasm, def, params, false, g => { save("final-raw.stl", g); }, undefined, "hybrid", (stage, mesh, origins) => {
    if (mesh.numProp !== 6 || mesh.runIndex.length !== mesh.runOriginalID.length + 1 || mesh.runIndex[mesh.runIndex.length - 1] !== mesh.triVerts.length) throw new Error("Неожиданный формат stage");
    const p = new Float32Array(mesh.triVerts.length * 3);
    for (let i = 0; i < mesh.triVerts.length; i++) {
      const start = mesh.triVerts[i] * 6;
      if (start + 5 >= mesh.vertProperties.length) throw new Error("Индекс вне массива");
      p.set(mesh.vertProperties.subarray(start, start + 3), 3*i);
    }
    const runs = Array.from(mesh.runOriginalID, (id, i) => {
      const origin = origins.get(id); if (!origin) throw new Error("Неизвестный операнд");
      if (mesh.runIndex[i] % 3 || mesh.runIndex[i+1] % 3) throw new Error("Границы runs");
      return { start: mesh.runIndex[i]/3, end: mesh.runIndex[i+1]/3, ...origin, backside: mesh.backside(i) };
    });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    try { const file = `${stage}.stl`; const sha256 = save(file, g); stages.push({ stage, file, sha256, triangles: mesh.triVerts.length / 3, runs }); }
    finally { g.dispose(); }
  });
  try { save("final-repaired.stl", result.geometry); } finally { result.geometry.dispose(); }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ params, stages }, null, 2));
  console.log(out);
} finally { material.dispose(); }
