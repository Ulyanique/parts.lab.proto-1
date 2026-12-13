/* Временный STL для независимого аудита; диагностический экспорт распавшихся сеток разрешён. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef, Registry } from "../src/engine/types";
import { buildPart } from "../src/engine/build";
import { auditAssembly } from "../src/engine/assemblyAudit";
import { repairGeometry } from "../src/engine/topology";
import { disposeResult } from "../src/engine/transfer";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const registry: Registry = {};
for (const file of fs.readdirSync("src/catalog").filter(f => f.endsWith(".json"))) { const d = JSON.parse(fs.readFileSync(path.join("src/catalog", file), "utf8")) as PartDef; registry[d.id] = d; }
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-hybrid-trial-")), cageDir = path.join(out, "cages"), assemblyDir = path.join(out, "assemblies");
fs.mkdirSync(cageDir); fs.mkdirSync(assemblyDir);
const material = new THREE.MeshBasicMaterial(), cages = [], assemblies = [];
const exportBody = (g: THREE.BufferGeometry, matrix: THREE.Matrix4, target: string) => {
  const mesh = new THREE.Mesh(g, material); mesh.matrixAutoUpdate = false; mesh.matrix.copy(matrix); mesh.updateMatrixWorld(true);
  const bin = new STLExporter().parse(mesh, { binary: true }) as DataView;
  fs.writeFileSync(target, Buffer.from(bin.buffer, bin.byteOffset, bin.byteLength), { flag: "wx" });
};
const cases = [
  { name: "default", params: {} },
  { name: "8", params: { dm: 202.9013, Dw: 26.91468, Z: 23, heightLimit: 1000 } },
  { name: "24", params: { dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 1.40864 } },
  { name: "40", params: { dm: 258.0513, Dw: 10.08268, Z: 8, heightLimit: 1000 } },
] as { name: string; params: Record<string, number> }[];
try {
  for (const c of cases) for (const form of ["hybrid"] as const) {
    let raw: THREE.BufferGeometry | undefined;
    try { const t = sourceNormalTrial(wasm, registry.brg_cage, c.params, false, g => { raw = g.clone(); }, repairGeometry, form); t.geometry.dispose(); }
    catch (e) { if (!raw || !(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; }
    if (!raw) throw new Error("Нет сырой сетки");
    exportBody(raw, new THREE.Matrix4(), path.join(cageDir, `${c.name}-${form}-raw.stl`));
    cages.push({ name: `${c.name}-raw`, variant: form, params: c.params, filename: `${c.name}-${form}-raw.stl` });
    const g = repairGeometry(raw);
    try { const filename = `${c.name}-${form}.stl`; exportBody(g, new THREE.Matrix4(), path.join(cageDir, filename)); cages.push({ name: c.name, variant: form, params: c.params, filename }); }
    finally { if (g !== raw) g.dispose(); raw.dispose(); }
  }
  fs.writeFileSync(path.join(cageDir, "manifest.json"), JSON.stringify(cages, null, 2));
  for (const [size, seal] of [["6000", "none"], ["6000", "2rs"], ["6300", "2rs"], ["6308", "none"]]) for (const form of ["hybrid"] as const) {
    const built = buildPart(registry.brg_6000, { size, seal }, registry, 0, { cageBuilder: (def, params) => sourceNormalTrial(wasm, def, params, false, undefined, repairGeometry, form).geometry });
    try {
      const bodyFiles = built.bodies.map((b, i) => { const file = `${size}-${seal}-${form}-${i}.stl`; exportBody(b.geo, b.matrix, path.join(assemblyDir, file)); return { name: b.name, file }; });
      const contacts = auditAssembly(built).filter(c => c.first === "Сепаратор" || c.second === "Сепаратор");
      assemblies.push({ name: `${size}-${seal}`, form, contacts, bodies: bodyFiles });
    } finally { disposeResult(built); }
  }
  fs.writeFileSync(path.join(assemblyDir, "manifest.json"), JSON.stringify(assemblies, null, 2));
  console.log(out);
} finally { material.dispose(); }
