/* Диагностические сборки 6300/2RS: изменение высоты только в cageBuilder. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef, Registry } from "../src/engine/types";
import { buildPart, resolveScope } from "../src/engine/build";
import { auditAssembly } from "../src/engine/assemblyAudit";
import { disposeResult } from "../src/engine/transfer";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const registry: Registry = {};
for (const file of fs.readdirSync("src/catalog").filter(f => f.endsWith(".json"))) { const d = JSON.parse(fs.readFileSync(path.join("src/catalog", file), "utf8")) as PartDef; registry[d.id] = d; }
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-height-assembly-")), material = new THREE.MeshBasicMaterial(), entries = [];
try {
  for (const factor of ["original", 0.53, 0.54] as const) {
    let observed: { params: Record<string, string | number>; ztop: number } | undefined;
    const built = buildPart(registry.brg_6000, { size: "6300", seal: "2rs" }, registry, 0, { cageBuilder: (def, input) => {
      const params = { ...input, ...(factor === "original" ? {} : { heightLimit: factor * Number(input.Dw) }) };
      observed = { params, ztop: Number(resolveScope(def, params).scope.ztop) };
      return sourceNormalTrial(wasm, def, params, false, undefined, undefined, "hybrid").geometry;
    } });
    try {
      if (!observed) throw new Error("Сепаратор не построен");
      const bodies = built.bodies.map((b, i) => {
        const file = `6300-2rs-${factor}-${i}.stl`, mesh = new THREE.Mesh(b.geo, material);
        mesh.matrixAutoUpdate = false; mesh.matrix.copy(b.matrix); mesh.updateMatrixWorld(true);
        const bin = new STLExporter().parse(mesh, { binary: true }) as DataView;
        fs.writeFileSync(path.join(out, file), Buffer.from(bin.buffer, bin.byteOffset, bin.byteLength), { flag: "wx" });
        return { name: b.name, file };
      });
      entries.push({ name: `6300-2rs-${factor}`, form: "hybrid", inputs: observed, contacts: auditAssembly(built).filter(c => c.first === "Сепаратор" || c.second === "Сепаратор"), bodies });
    } finally { disposeResult(built); }
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(entries, null, 2));
  console.log(out);
} finally { material.dispose(); }
