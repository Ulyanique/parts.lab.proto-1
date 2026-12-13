/* Временные бинарные STL для независимого анализа, источник и guard, без приложения. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry, WELD_EPS } from "./cage-guard-topology";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-weld-guard-stl-"));
const samples = [
  { name: "default", params: {} },
  { name: "17", params: { dm: 39.8782, Dw: 4.60822, Z: 20 } },
  { name: "35", params: { dm: 187.3267, Dw: 23.2886, Z: 6 } },
  { name: "40", params: { dm: 258.0513, Dw: 10.08268, Z: 8 } },
] as { name: string; params: Record<string, number> }[];
const manifest = [], material = new THREE.MeshBasicMaterial();
try {
  for (const { name, params } of samples) for (const variant of ["source", "guard"]) {
    const repair = variant === "guard" ? (g: THREE.BufferGeometry) => repairGeometry(g, WELD_EPS, { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 }) : undefined;
    const result = sourceNormalTrial(wasm, def, params, false, undefined, repair);
    try {
      const mesh = new THREE.Mesh(result.geometry, material); mesh.updateMatrixWorld(true);
      const binary = new STLExporter().parse(mesh, { binary: true }) as DataView;
      const filename = `${name}-${variant}.stl`;
      fs.writeFileSync(path.join(out, filename), Buffer.from(binary.buffer, binary.byteOffset, binary.byteLength), { flag: "wx" });
      manifest.push({ name, params, variant, filename });
    } finally { result.geometry.dispose(); }
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(out);
} finally { material.dispose(); }
