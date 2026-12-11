/* Диагностика отклонения нормали от ориентированной плоскости малого треугольника. */
import fs from "node:fs";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = JSON.parse(process.argv[2] ?? "{}");
const wasm = await Module(); wasm.setup();
const result = sourceNormalTrial(wasm, def, params, true), geometry = result.geometry.toNonIndexed();
const previous = buildExperimentalCage(wasm, def, params), previousExpanded = previous.toNonIndexed();
try {
  const p = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), oldPos = previousExpanded.getAttribute("position"), oldNormals = previousExpanded.getAttribute("normal"), low = [];
  if (p.count !== oldPos.count) throw new Error("Разные позиции: невозможно сравнить треугольники");
  for (let i = 0; i < p.count; i++) if (p.getX(i) !== oldPos.getX(i) || p.getY(i) !== oldPos.getY(i) || p.getZ(i) !== oldPos.getZ(i)) throw new Error("Разный порядок или позиции граней");
  for (let j = 0; j < p.count; j += 3) {
    const pts = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, j + k));
    const face = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0]));
    const area = face.length() / 2; face.normalize();
    const normals = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(n, j + k));
    const mean = normals[0].clone().add(normals[1]).add(normals[2]).normalize();
    const dot = face.dot(mean);
    if (dot <= 0.9) {
      const oldMean = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(oldNormals, j + k)).reduce((a, b) => a.add(b), new THREE.Vector3()).normalize();
      low.push({ triangle: j / 3, dot, previousDot: face.dot(oldMean), area, points: pts.map(v => v.toArray()), normals: normals.map(v => v.toArray()) });
    }
  }
  console.log(JSON.stringify({ params, rawLowDot: result.rawLowDot, low }, null, 2));
} finally { geometry.dispose(); result.geometry.dispose(); previous.dispose(); previousExpanded.dispose(); }
