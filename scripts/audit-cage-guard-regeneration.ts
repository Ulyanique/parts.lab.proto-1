/* Диагностическая регенерация Boolean при изменении размеров; не production. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { WELD_EPS } from "../src/engine/topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { repairGeometry, type GuardRejectionEvent, type GuardStats } from "./cage-guard-topology";
import { guardMetrics, sameGeometryBuffers } from "./cage-guard-metrics";

const hash = "0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c";
assert.equal(createHash("sha256").update(fs.readFileSync("src/engine/topology.ts")).digest("hex"), hash);
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const previous = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-weld-angles-2026-12-03/scales.json", "utf8")) as { results: { i: number; scale: number; variants: { maxRotationDegrees: number; metric: unknown }[] }[] };
const cases = [
  { i: 12, params: { dm: 124.7073, Dw: 6.24058, Z: 11, heightLimit: 3.55067 }, scales: [1, 0.5, 0.8, 1.5, 2] },
  { i: 24, params: { dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 1.40864 }, scales: [1, 0.8, 1.5, 2, 3, 4] },
  { i: 120, params: { dm: 124.7073, Dw: 6.24058, Z: 11, heightLimit: 0 }, scales: [1, 0.5, 1.5, 2] },
];
const limits = [{ degrees: 90, cos: 0 }, { degrees: 60, cos: 0.5 }, { degrees: 30, cos: Math.sqrt(3) / 2 }];
const wasm = await Module(); wasm.setup();
const results = [];
const point = (p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => [p.getX(i), p.getY(i), p.getZ(i)];
const edgeKey = (a: number[], b: number[]) => [a.join(","), b.join(",")].sort().join("|");
function eventGeometry(e: GuardRejectionEvent) {
  const cross = (p: number[][]) => new THREE.Vector3(...p[1] as [number, number, number]).sub(new THREE.Vector3(...p[0] as [number, number, number])).cross(new THREE.Vector3(...p[2] as [number, number, number]).sub(new THREE.Vector3(...p[0] as [number, number, number])));
  const a = cross(e.before), b = cross(e.after), denom = a.length() * b.length();
  return { edgeLength: new THREE.Vector3(...e.edge[0] as [number, number, number]).distanceTo(new THREE.Vector3(...e.edge[1] as [number, number, number])), beforeArea: a.length() / 2, afterArea: b.length() / 2, angleDegrees: denom > 0 ? Math.acos(THREE.MathUtils.clamp(a.dot(b) / denom, -1, 1)) * 180 / Math.PI : null };
}
function shortFaces(g: THREE.BufferGeometry, runs?: { kind: string; triangles: number }[]) {
  const p = g.getAttribute("position"), idx = g.getIndex(), count = idx ? idx.count : p.count;
  let run = 0, end = runs?.[0]?.triangles ?? Infinity;
  const found = [];
  for (let i = 0; i < count; i += 3) {
    while (runs && i / 3 >= end && run < runs.length - 1) { run++; end += runs[run].triangles; }
    const pts = [0, 1, 2].map(k => point(p, idx ? idx.getX(i + k) : i + k));
    const lengths = [0, 1, 2].map(k => Math.hypot(...pts[k].map((x, j) => x - pts[(k + 1) % 3][j])));
    if (Math.min(...lengths) < 2 * WELD_EPS) found.push({ triangle: i / 3, ...(runs ? { kind: runs[run].kind } : {}), points: pts, edges: lengths });
  }
  return found;
}
for (const c of cases) {
 let baseRaw: THREE.BufferGeometry | undefined;
 try { for (const scale of c.scales) {
  const params = { dm: c.params.dm * scale, Dw: c.params.Dw * scale, Z: c.params.Z, heightLimit: c.params.heightLimit * scale };
  let raw: THREE.BufferGeometry | undefined, runs: { kind: string; triangles: number }[] | undefined, trialError: string | undefined;
  try { const trial = sourceNormalTrial(wasm, def, params, false, (g, sourceRuns) => { raw = g.clone(); runs = sourceRuns; }); trial.geometry.dispose(); }
  catch (e) { trialError = String(e); }
  if (!raw) throw new Error(`No raw geometry: ${c.i} x ${scale}: ${trialError}`);
  const input: THREE.BufferGeometry = raw;
  try {
    if (scale === 1) baseRaw = input.clone();
    assert(baseRaw, "Base must be generated first");
    const postScaled = baseRaw.clone();
    if (scale !== 1) {
      const p = postScaled.getAttribute("position");
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * scale, p.getY(i) * scale, p.getZ(i) * scale);
    }
    const pos = input.getAttribute("position").array, postPos = postScaled.getAttribute("position").array;
    const norm = input.getAttribute("normal").array, postNorm = postScaled.getAttribute("normal").array;
    const differenceCount = (a: ArrayLike<number>, b: ArrayLike<number>) => { if (a.length !== b.length) return null; let count = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++; return count; };
    const rawBufferComparison = { sameLength: pos.length === postPos.length && norm.length === postNorm.length, positionalValuesDiffer: differenceCount(pos, postPos), normalValuesDiffer: differenceCount(norm, postNorm) };
    const rawShort = shortFaces(input, runs), variants = [];
    for (const limit of limits) {
      const stats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 };
      const events: GuardRejectionEvent[] = [];
      const g = repairGeometry(input, WELD_EPS, stats, limit.cos, e => events.push(e));
      const duplicateStats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 };
      const noObserver = repairGeometry(input, WELD_EPS, duplicateStats, limit.cos);
      const postStats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 };
      const postOutput = repairGeometry(postScaled, WELD_EPS, postStats, limit.cos);
      try {
        assert(sameGeometryBuffers(g, noObserver)); assert.deepEqual(stats, duplicateStats);
        const outputShort = shortFaces(g);
        const rawEdges = new Set(rawShort.flatMap(f => [0, 1, 2].map(k => edgeKey(f.points[k], f.points[(k + 1) % 3]))));
        const rawFaceKeys = new Set(rawShort.map(f => f.points.map(p => p.join(",")).sort().join("|")));
        const outputFacesExactlyPresentInRaw = outputShort.filter(f => rawFaceKeys.has(f.points.map(p => p.join(",")).sort().join("|"))).length;
        const old = previous.results.find(r => r.i === c.i && r.scale === scale)?.variants.find(v => v.maxRotationDegrees === limit.degrees);
        const postMetric = guardMetrics(postOutput);
        if (old) assert.deepEqual(postMetric, old.metric, `Earlier post-scale changed: ${c.i} x ${scale}`);
        variants.push({ degrees: limit.degrees, stats, metric: guardMetrics(g), outputShort, outputFacesExactlyPresentInRaw, events: events.map(e => ({ ...e, ...eventGeometry(e), rawShortEdgeExactMatch: rawEdges.has(edgeKey(...e.edge)), ...(runs ? { sourceKind: runs.find((_, k) => e.inputTriangle < runs!.slice(0, k + 1).reduce((n, r) => n + r.triangles, 0))?.kind } : {}) })), postScaled: { stats: postStats, metric: postMetric, sameOutputBuffers: sameGeometryBuffers(g, postOutput) } });
      } finally { if (g !== input) g.dispose(); if (noObserver !== input) noObserver.dispose(); if (postOutput !== postScaled) postOutput.dispose(); }
    }
    postScaled.dispose();
    results.push({ i: c.i, scale, params, ...(trialError ? { trialError } : {}), rawTriangles: input.getAttribute("position").count / 3, rawBufferComparison, rawShort, variants });
  } finally { input.dispose(); }
 } } finally { baseRaw?.dispose(); }
}
console.log(JSON.stringify({ topologyHash: hash, note: "Rebuild Boolean with scaled input dimensions; constants in catalog expressions are not scaled; runs provenance is of original triangle before repair. Exact raw matches use coordinates, no tolerance.", results }, null, 2));
