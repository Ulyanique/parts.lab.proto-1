/* Исследовательский аудит: выборка нормалей и расстояний на поверхностях карманов. */
import fs from "node:fs";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import Module from "manifold-3d";
import { buildPart, defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { volumeOf } from "../src/engine/mesh";
import { analyzeTopology } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { ...defaultParams(def), ...(process.argv[2] ? JSON.parse(process.argv[2]) : {}) };
const { dm, Dw, Z } = params as { dm: number; Dw: number; Z: number };
const wasm = await Module(); wasm.setup();
const current = buildPart(def, params, { [def.id]: def }).bodies[0].geo;
const mode = process.argv[3] ?? "crease";
if (mode !== "crease" && mode !== "source") throw new Error("Допустимые режимы: crease, source");
const candidate = mode === "crease" ? buildExperimentalCage(wasm, def, params) : sourceNormalTrial(wasm, def, params).geometry;
const samples = 10000, radius = 0.54 * Dw;
const centers = Array.from({ length: Z }, (_, i) => new THREE.Vector3(dm / 2 * Math.cos(2 * Math.PI * i / Z), dm / 2 * Math.sin(2 * Math.PI * i / Z), 0));
const nearestCenter = (p: THREE.Vector3) => centers.reduce((a, b) => p.distanceToSquared(a) < p.distanceToSquared(b) ? a : b);
const v = (geo: THREE.BufferGeometry, face: number) => {
  const p = geo.getAttribute("position"), idx = geo.getIndex()!;
  return [0, 1, 2].map(i => new THREE.Vector3().fromBufferAttribute(p, idx.getX(3 * face + i)));
};
const faceNormal = (tri: THREE.Vector3[]) => new THREE.Vector3().subVectors(tri[1], tri[0]).cross(new THREE.Vector3().subVectors(tri[2], tri[0])).normalize();
const interpolated = (geo: THREE.BufferGeometry, face: number, point: THREE.Vector3) => {
  const tri = v(geo, face), bary = new THREE.Vector3();
  THREE.Triangle.getBarycoord(point, tri[0], tri[1], tri[2], bary);
  const idx = geo.getIndex()!, n = geo.getAttribute("normal");
  return new THREE.Vector3().fromBufferAttribute(n, idx.getX(3 * face)).multiplyScalar(bary.x)
    .addScaledVector(new THREE.Vector3().fromBufferAttribute(n, idx.getX(3 * face + 1)), bary.y)
    .addScaledVector(new THREE.Vector3().fromBufferAttribute(n, idx.getX(3 * face + 2)), bary.z).normalize();
};
const angle = (a: THREE.Vector3, b: THREE.Vector3) => THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)));
const summarize = (values: number[]) => {
  values.sort((a, b) => a - b);
  return { median: values[Math.floor(values.length * 0.5)], p95: values[Math.floor(values.length * 0.95)], p99: values[Math.floor(values.length * 0.99)], max: values.at(-1) };
};
let seed = 0x51a7c0de;
const random = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 2 ** 32; };
function compare(source: THREE.BufferGeometry, target: THREE.BufferGeometry, region: "pocket" | "other") {
  const areas: { face: number; total: number }[] = [];
  let total = 0;
  for (let f = 0; f < source.getIndex()!.count / 3; f++) {
    const tri = v(source, f), mid = tri[0].clone().add(tri[1]).add(tri[2]).multiplyScalar(1 / 3), center = nearestCenter(mid);
    const inward = center.clone().sub(mid).normalize();
    // Сфера дискретизирована 48×24; исключаются иные поверхности, но не гарантируется классификация всех рёбер.
    const isPocket = Math.abs(mid.distanceTo(center) - radius) <= Dw * 0.004 && faceNormal(tri).dot(inward) >= 0.98;
    if (isPocket !== (region === "pocket")) continue;
    const area = new THREE.Triangle(...tri as [THREE.Vector3, THREE.Vector3, THREE.Vector3]).getArea();
    if (area > 0) { total += area; areas.push({ face: f, total }); }
  }
  if (!areas.length) throw new Error("Поверхность кармана не найдена");
  const bvh = new MeshBVH(target, { indirect: true });
  const distances: number[] = [], normalDeltas: number[] = [], sourceRadial: number[] = [], targetRadial: number[] = [], sourceFace: number[] = [], targetFace: number[] = [];
  let nearby = 0;
  for (let i = 0; i < samples; i++) {
    const value = random() * total; let lo = 0, hi = areas.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (areas[mid].total < value) lo = mid + 1; else hi = mid; }
    const tri = v(source, areas[lo].face), root = Math.sqrt(random()), b = random();
    const p = tri[0].clone().multiplyScalar(1 - root).addScaledVector(tri[1], root * (1 - b)).addScaledVector(tri[2], root * b);
    const hit = bvh.closestPointToPoint(p); if (!hit) throw new Error("BVH: не найдена ближайшая точка");
    distances.push(hit.distance);
    // Сравнивать нормали только если геометрически близки и принадлежат той же сфере кармана.
    if (hit.distance > 1e-3 || nearestCenter(hit.point) !== nearestCenter(p)) continue;
    const srcNormal = interpolated(source, areas[lo].face, p), dstNormal = interpolated(target, hit.faceIndex, hit.point);
    const ideal = nearestCenter(p).clone().sub(p).normalize();
    normalDeltas.push(angle(srcNormal, dstNormal));
    if (region === "pocket") { sourceRadial.push(angle(srcNormal, ideal)); targetRadial.push(angle(dstNormal, ideal)); }
    else { const face = faceNormal(tri); sourceFace.push(angle(srcNormal, face)); targetFace.push(angle(dstNormal, face)); }
    nearby++;
  }
  if (!nearby) throw new Error("Нет близких точек для нормалей");
  return { eligibleFaces: areas.length, eligibleArea: total, samples, nearby, distanceMm: summarize(distances), normalDeltaDegrees: summarize(normalDeltas), ...(region === "pocket" ? { sourceVsIdealDegrees: summarize(sourceRadial), targetVsIdealDegrees: summarize(targetRadial) } : { sourceVsSourceFaceDegrees: summarize(sourceFace), targetVsSourceFaceDegrees: summarize(targetFace) }) };
}
try {
  console.log(JSON.stringify({ params, seed: "0x51a7c0de", nearDistanceMm: 0.001,
    current: { topology: analyzeTopology(current), volume: volumeOf(current) }, candidate: { topology: analyzeTopology(candidate), volume: volumeOf(candidate) },
    pocketCurrentToCandidate: compare(current, candidate, "pocket"), pocketCandidateToCurrent: compare(candidate, current, "pocket"),
    otherCurrentToCandidate: compare(current, candidate, "other"), otherCandidateToCurrent: compare(candidate, current, "other") }, null, 2));
} finally { current.dispose(); candidate.dispose(); }
