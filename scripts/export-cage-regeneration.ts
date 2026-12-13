/* STL для независимого аудита двух повторно сгенерированных сеток; возможный распад не скрывается. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { WELD_EPS } from "../src/engine/topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry } from "./cage-guard-topology";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const cases = [
  { name: "12-x1.5", params: { dm: 124.7073 * 1.5, Dw: 6.24058 * 1.5, Z: 11, heightLimit: 3.55067 * 1.5 } },
  { name: "24-x2", params: { dm: 35.2163 * 2, Dw: 2.75128 * 2, Z: 18, heightLimit: 1.40864 * 2 } },
];
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-regeneration-stl-"));
const material = new THREE.MeshBasicMaterial(), manifest = [];
try {
  for (const c of cases) {
    let input: THREE.BufferGeometry | undefined;
    try { const trial = sourceNormalTrial(wasm, def, c.params, false, g => { input = g.clone(); }); trial.geometry.dispose(); }
    catch (e) { if (!input || !(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; }
    assert(input);
    try {
      for (const [variant, cos] of [["raw", -1], ["guard90", 0], ["guard60", 0.5], ["guard30", Math.sqrt(3) / 2]] as const) {
        const g: THREE.BufferGeometry = cos < 0 ? input : repairGeometry(input, WELD_EPS, { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 }, cos);
        try {
          const mesh = new THREE.Mesh(g, material); mesh.updateMatrixWorld(true);
          const binary = new STLExporter().parse(mesh, { binary: true }) as DataView;
          const filename = `${c.name}-${variant}.stl`;
          fs.writeFileSync(path.join(out, filename), Buffer.from(binary.buffer, binary.byteOffset, binary.byteLength), { flag: "wx" });
          manifest.push({ name: c.name, params: c.params, variant, filename });
        } finally { if (g !== input) g.dispose(); }
      }
    } finally { input.dispose(); }
  }
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2)); console.log(out);
} finally { material.dispose(); }
