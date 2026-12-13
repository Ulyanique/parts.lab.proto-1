/* Временные STL для независимой проверки случая 12. Не влияет на production. */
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
const params = { dm: 124.7073, Dw: 6.24058, Z: 11, heightLimit: 3.55067 };
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-angle-stl-"));
const material = new THREE.MeshBasicMaterial(), manifest = [];
try {
  for (const variant of ["source", "guard90", "guard60", "guard30"]) {
    const minCos = variant === "guard60" ? 0.5 : variant === "guard30" ? Math.sqrt(3) / 2 : 0;
    const repair = variant === "source" ? undefined : (g: THREE.BufferGeometry) => repairGeometry(g, WELD_EPS, { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 }, minCos);
    const result = sourceNormalTrial(wasm, def, params, false, undefined, repair);
    try {
      const mesh = new THREE.Mesh(result.geometry, material); mesh.updateMatrixWorld(true);
      const binary = new STLExporter().parse(mesh, { binary: true }) as DataView;
      const filename = `case12-${variant}.stl`;
      fs.writeFileSync(path.join(out, filename), Buffer.from(binary.buffer, binary.byteOffset, binary.byteLength), { flag: "wx" });
      manifest.push({ name: "12", params, variant, filename });
    } finally { result.geometry.dispose(); }
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(out);
} finally { material.dispose(); }
