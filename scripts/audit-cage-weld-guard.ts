/* Сравнение отдельной копии ремонта с локальной защитой: НЕ production. */
import fs from "node:fs";
import { createHash } from "node:crypto";
import * as THREE from "three";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { inspectNormals } from "./repair-normal-diagnostics";
import { repairGeometry, analyzeTopology, WELD_EPS } from "../src/engine/topology";
import { repairGeometry as studyRepair, type GuardStats } from "./cage-guard-topology";
import { countMeshComponents } from "../src/engine/meshConnectivity";
import { volumeOf } from "../src/engine/mesh";
import { sampleSurfaceDeviation } from "../src/engine/experimental/surfaceDeviation";

const expected = "0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c";
if (createHash("sha256").update(fs.readFileSync("src/engine/topology.ts")).digest("hex") !== expected) throw new Error("Снимок ремонта устарел; необходимо сверить копию и guard");
const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const sampled = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-source-normals-2026-12-03/sampled-48.json", "utf8")) as { cases: { i: number; params: Record<string, number>; status: string }[] };
const selected = process.argv[2] ? new Set(process.argv[2].split(",").map(Number)) : undefined;
if (selected && [...selected].some(i => !Number.isInteger(i) || i < 0 || i >= sampled.cases.length)) throw new Error("Ожидались индексы 0–47 через запятую");
const cases = sampled.cases.filter(c => !selected || selected.has(c.i));
const wasm = await Module(); wasm.setup();

// Строгое сравнение координат и направлений рёбер без сварки: отдельное дополнение,
// но не проверка самопересечений и не анализ с допуском.
function exactEdges(g: THREE.BufferGeometry) {
  const p = g.getAttribute("position"), idx = g.getIndex(), count = idx ? idx.count : p.count;
  const vertices = new Map<string, number>(), edges = new Map<string, number>(); let repeatedVertices = 0;
  const id = (i: number) => {
    const key = `${p.getX(i)},${p.getY(i)},${p.getZ(i)}`;
    let n = vertices.get(key); if (n === undefined) { n = vertices.size; vertices.set(key, n); } return n;
  };
  for (let i = 0; i < count; i += 3) {
    const ids = [0, 1, 2].map(k => id(idx ? idx.getX(i + k) : i + k));
    if (new Set(ids).size < 3) { repeatedVertices++; continue; }
    for (let k = 0; k < 3; k++) { const key = `${ids[k]}:${ids[(k + 1) % 3]}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
  }
  let open = 0, multi = 0;
  for (const [key, uses] of edges) { const [a, b] = key.split(":"); const rev = edges.get(`${b}:${a}`) ?? 0; if (!rev) open++; if (uses + rev > 2) multi++; }
  return { openDirectedEdges: open, multiDirectedEdges: multi, repeatedVerticesTriangles: repeatedVertices };
}
function metrics(g: THREE.BufferGeometry) {
  const n = inspectNormals(g);
  return { triangles: n.triangleCount, lowDot: n.low.length, negativeDot: n.low.filter(t => t.dot < 0).length, minDot: n.minDot, topo: analyzeTopology(g), exact: exactEdges(g), components: countMeshComponents(g), signedVolume: volumeOf(g) };
}
function sameBuffer(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  for (const attr of ["position", "normal"]) {
    const x = a.getAttribute(attr).array, y = b.getAttribute(attr).array;
    if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
  }
  const x = a.getIndex()?.array, y = b.getIndex()?.array;
  return !!x && !!y && x.length === y.length && !x.some((v, i) => v !== y[i]);
}
const results = [];
for (const c of cases) {
  let raw: THREE.BufferGeometry | undefined, trialError: string | undefined;
  try { const t = sourceNormalTrial(wasm, def, c.params, false, g => { raw = g.clone(); }); t.geometry.dispose(); }
  catch (e) { trialError = String(e); }
  if (!raw) { results.push({ i: c.i, params: c.params, trialError, error: "Нет сырой сетки" }); continue; }
  const input: THREE.BufferGeometry = raw;
  const baseline = repairGeometry(input);
  const copy = studyRepair(input);
  const guard: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 };
  const guarded = studyRepair(input, WELD_EPS, guard);
  try {
    const baselineMetrics = metrics(baseline), guardedMetrics = metrics(guarded), rawNormals = inspectNormals(input);
    const sameGuarded = sameBuffer(baseline, guarded);
    // Выборка вершин и центров каждой грани в обе стороны — не расстояние Хаусдорфа.
    const surfaceDeviation = sameGuarded ? undefined : sampleSurfaceDeviation(baseline, guarded, Math.max(baselineMetrics.triangles, guardedMetrics.triangles));
    results.push({ i: c.i, params: c.params, priorStatus: c.status, ...(trialError ? { trialError } : {}), rawLowDot: rawNormals.low.length, sameUnprotectedCopy: sameBuffer(baseline, copy), sameGuarded, guard, baseline: baselineMetrics, guarded: guardedMetrics, ...(surfaceDeviation ? { surfaceDeviation } : {}) });
  } finally { if (guarded !== input) guarded.dispose(); if (copy !== input) copy.dispose(); if (baseline !== input) baseline.dispose(); input.dispose(); }
}
const mismatch = results.filter(r => "error" in r || !r.sameUnprotectedCopy).length;
console.log(JSON.stringify({ sourceTopologySha256: expected, seed: "0x51a7c0de", selected: [...(selected ?? [])], mismatch, results }, null, 2));
if (mismatch) process.exitCode = 1;
