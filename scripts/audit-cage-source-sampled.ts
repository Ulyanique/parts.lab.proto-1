/* Одно и то же 48-параметрическое подмножество, сравнение двух испытательных режимов. */
import fs from "node:fs";
import * as THREE from "three";
import Module from "manifold-3d";
import { defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { analyzeTopology } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const wasm = await Module(); wasm.setup();
let seed = 0x51a7c0de;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };
const cases = [];
for (let i = 0; i < 48; i++) {
  const Z = 5 + Math.floor(random() * 20), dm = +(15 + random() * 285).toFixed(4);
  const upper = Math.min(30, dm * Math.sin(Math.PI / Z) * 0.99), Dw = +(1.5 + random() * (upper - 1.5)).toFixed(5);
  const heightLimit = i % 3 === 0 ? +(Dw * (0.45 + random() * 0.16)).toFixed(5) : 1000;
  const params = { ...defaultParams(def), dm, Dw, Z, heightLimit };
  let old: THREE.BufferGeometry | undefined, trial: THREE.BufferGeometry | undefined, oldError = "", trialError = "";
  try {
    try { old = buildExperimentalCage(wasm, def, params); } catch (e) { oldError = String(e); }
    try { trial = sourceNormalTrial(wasm, def, params).geometry; } catch (e) { trialError = String(e); }
    if (!old || !trial) { cases.push({ i, params, oldError, trialError, status: !old && !trial && oldError.includes("распалась") && trialError.includes("распалась") ? "both-disconnected" : "mismatch" }); continue; }
    const a = old.toNonIndexed(), b = trial.toNonIndexed();
    try {
      const p = a.getAttribute("position"), q = b.getAttribute("position"), n = b.getAttribute("normal");
      let differentPositions = Math.abs(p.count - q.count), inverted = 0, minDot = 1;
      for (let j = 0; j < Math.min(p.count, q.count); j++) if (p.getX(j) !== q.getX(j) || p.getY(j) !== q.getY(j) || p.getZ(j) !== q.getZ(j)) differentPositions++;
      for (let j = 0; j < q.count; j += 3) {
        const x = new THREE.Vector3().fromBufferAttribute(q, j), y = new THREE.Vector3().fromBufferAttribute(q, j + 1), z = new THREE.Vector3().fromBufferAttribute(q, j + 2);
        const face = y.sub(x).cross(z.sub(x)).normalize();
        const mean = new THREE.Vector3().fromBufferAttribute(n, j).add(new THREE.Vector3().fromBufferAttribute(n, j + 1)).add(new THREE.Vector3().fromBufferAttribute(n, j + 2)).normalize();
        const dot = face.dot(mean); minDot = Math.min(dot, minDot); if (dot <= 0.9) inverted++;
      }
      const topology = analyzeTopology(trial);
      cases.push({ i, params, topology, differentPositions, normalFaceDotMin: minDot, lowDotTriangles: inverted, status: differentPositions || inverted || topology.open || topology.multi || topology.degenerate || topology.twins ? "defect" : "ok" });
    } finally { a.dispose(); b.dispose(); }
  } finally { old?.dispose(); trial?.dispose(); }
}
const summary = { ok: cases.filter(c => c.status === "ok").length, bothDisconnected: cases.filter(c => c.status === "both-disconnected").length, defects: cases.filter(c => c.status === "defect").length, mismatches: cases.filter(c => c.status === "mismatch").length };
console.log(JSON.stringify({ seed: "0x51a7c0de", summary, cases }, null, 2));
if (summary.defects || summary.mismatches) process.exitCode = 1;
