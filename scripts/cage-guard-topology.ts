/* Изолированная копия topology.ts для исследования. Никогда не импортировать в production.
 * Снимок оригинала SHA-256 0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c. */
import * as THREE from "three";
import { faceChangeRejection, type GuardRejection } from "./cage-guard-criterion";
import { collinearFloat32 } from "./cage-exact-collinear";

/**
 * Топология треугольной сетки: сварка вершин по позиции и ремонт T-стыков.
 *
 * CSG (three-bvh-csg) режет треугольники и создаёт новые вершины на рёбрах
 * независимо для каждого треугольника. В результате появляются T-стыки:
 * вершина лежит на ребре соседнего треугольника, но не является его концом.
 * Формально такая сетка не замкнута (у части рёбер нет встречного ребра),
 * хотя щелей в ней нет. Для STL это плохо: слайсеры и CAD-системы считают
 * тело открытым.
 *
 * repairGeometry() сваривает совпадающие вершины, удаляет «двойников»
 * (совпадающие треугольники с противоположной ориентацией), перестраивает
 * треугольники так, чтобы каждое ребро делилось одинаково с обеих сторон,
 * и заделывает тонкие щели. Широкие дыры не заделываются — их число
 * возвращает analyzeTopology().
 */

/**
 * Допуск сварки, мм. Около 2 ulp float32 для деталей до 500 мм и на три
 * порядка меньше мельчайших элементов каталога (площадка резьбы M3 — 0,06 мм).
 */
export const WELD_EPS = 5e-5;
/** Допуск «вершина лежит на ребре», мм: у касательных пересечений ошибка до ~1e-4 */
const ON_EDGE_EPS = 4 * WELD_EPS;
/** Щели шире этого значения (мм) не заделываются */
const FILL_MAX_WIDTH = 0.1;
/** Нулевой треугольник («лепесток»): вершина ближе этого расстояния к противоположному ребру, мм */
const FLAP_EPS = 2 * ON_EDGE_EPS;
/** Концы незамкнутой цепочки открытых рёбер ближе этого расстояния (мм) склеиваются в одну вершину */
const ZIP_EPS = 5e-3;
/** То же для крупных деталей: доля от габарита по диагонали */
const ZIP_REL = 2e-4;

export interface TopologyReport {
  /** вершин после сварки */
  verts: number;
  tris: number;
  /** направленных рёбер без встречного ребра */
  open: number;
  /** рёбер, общих более чем для двух треугольников */
  multi: number;
  /** треугольников, вырожденных после сварки */
  degenerate: number;
  /** пар совпадающих треугольников с противоположной ориентацией, не делящих рёбра с другими */
  twins: number;
}

interface Welded {
  W: number;
  /** welded id → индекс исходной вершины (представитель) */
  rep: Int32Array;
  /** исходный индекс → welded id */
  wid: Int32Array;
  /** треугольники в welded id: без вырожденных и без «двойников» */
  tris: Int32Array;
  /** исходные индексы углов, параллельно tris */
  corners: Int32Array;
  X: Float64Array;
  Y: Float64Array;
  Z: Float64Array;
  degenerate: number;
  twins: number;
}

const hash3 = (x: number, y: number, z: number) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);

/** Сварка вершин по позиции (L∞ < eps), схлопывание коротких рёбер, отбраковка вырожденных треугольников и «двойников» */
export interface GuardStats { proposed: number; accepted: number; rejectedFlip: number; rejectedUndefined: number; deletedTriangles: number; rejectedAngle?: number }
export interface GuardRejectionEvent {
  reason: GuardRejection;
  edge: [number[], number[]];
  inputTriangle: number;
  before: number[][];
  after: number[][];
}
export type GuardObserver = (event: GuardRejectionEvent) => void;
// Отдельные Float32-снимки для изучения копии ремонта; observer вызывается синхронно.
export type RepairStageObserver = (stage: string, geometry: THREE.BufferGeometry, sourceTriangles?: readonly number[], parentTriangles?: readonly number[]) => void;
/** Только для эксперимента: доли штатных расстояний; остальные допуски не меняются. */
export interface ExactSplitStats { candidateVisits: number; acceptedVisits: number; rejectedVisits: number }
export interface RepairToleranceStudy { shortEdgeScale?: number; splitSearchScale?: number; exactSplitOnly?: boolean; exactSplitStats?: ExactSplitStats; exactSplitObserver?: (a: number[], b: number[], p: number[], accepted: boolean) => void }

function weld(geo: THREE.BufferGeometry, eps: number, guard?: GuardStats, minFaceCos = 0, observer?: GuardObserver, observeStage?: RepairStageObserver, shortEdgeScale = 1): Welded {
  const pos = geo.getAttribute("position");
  const n = pos.count;
  const X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n);
  for (let i = 0; i < n; i++) { X[i] = pos.getX(i); Y[i] = pos.getY(i); Z[i] = pos.getZ(i); }
  const cell = eps * 2;
  const buckets = new Map<number, number[]>();
  const wid = new Int32Array(n);
  const rep: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = X[i], y = Y[i], z = Z[i];
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++)
      for (let dy = -1; dy <= 1 && found < 0; dy++)
        for (let dz = -1; dz <= 1 && found < 0; dz++) {
          const arr = buckets.get(hash3(cx + dx, cy + dy, cz + dz));
          if (!arr) continue;
          for (const w of arr) {
            const j = rep[w];
            if (Math.abs(X[j] - x) < eps && Math.abs(Y[j] - y) < eps && Math.abs(Z[j] - z) < eps) { found = w; break; }
          }
        }
    if (found < 0) {
      found = rep.length;
      rep.push(i);
      const h = hash3(cx, cy, cz);
      const arr = buckets.get(h);
      if (arr) arr.push(found); else buckets.set(h, [found]);
    }
    wid[i] = found;
  }
  const idx = geo.getIndex();
  const cnt = idx ? idx.count : n;
  let tris: number[] = [], corners: number[] = [];
  let degenerate = 0;
  for (let i = 0; i < cnt; i += 3) {
    const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
    const a = wid[i0], b = wid[i1], c = wid[i2];
    if (a === b || b === c || a === c) { degenerate++; continue; }
    tris.push(a, b, c);
    corners.push(i0, i1, i2);
  }

  const snapshotWeld = (stage: string) => {
    if (!observeStage) return;
    const p = new Float32Array(rep.length * 3);
    for (let i = 0; i < rep.length; i++) { const j = rep[i]; p[3*i] = X[j]; p[3*i+1] = Y[j]; p[3*i+2] = Z[j]; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setIndex(tris);
    // Первые три стадии сохраняют порядок исходных треугольников неиндексированной сетки.
    const sourceTriangles = idx ? undefined : Array.from({ length: corners.length / 3 }, (_, i) => {
      const first = corners[3*i];
      if (first % 3 || corners[3*i+1] !== first+1 || corners[3*i+2] !== first+2) throw new Error("Нарушен порядок исходных треугольников");
      return first / 3;
    });
    try { observeStage(stage, g, sourceTriangles); } finally { g.dispose(); }
  };
  snapshotWeld("initial-weld");

  // Схлопывание слишком коротких рёбер. CSG иногда оставляет вершины в 1–3 eps
  // от угла треугольника: без схлопывания вокруг такого ребра сходятся четыре
  // треугольника и сетка перестаёт быть манифолдной.
  const parent = new Int32Array(rep.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (v: number): number => {
    while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; }
    return v;
  };
  // Индекс соседства нужен только отдельному исследовательскому варианту.
  const incident = guard ? Array.from({ length: rep.length }, () => new Set<number>()) : undefined;
  if (incident) for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) incident[tris[i + k]].add(i);
  const cross = (a: number, b: number, c: number): [number, number, number] => {
    const ia = rep[a], ib = rep[b], ic = rep[c];
    const ux = X[ib] - X[ia], uy = Y[ib] - Y[ia], uz = Z[ib] - Z[ia];
    const vx = X[ic] - X[ia], vy = Y[ic] - Y[ia], vz = Z[ic] - Z[ia];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const short2 = 4 * eps * eps * shortEdgeScale * shortEdgeScale;
  let collapsed = false;
  for (let i = 0; i < tris.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = find(tris[i + k]), b = find(tris[i + ((k + 1) % 3)]);
      if (a === b) continue;
      const ja = rep[a], jb = rep[b];
      const dx = X[ja] - X[jb], dy = Y[ja] - Y[jb], dz = Z[ja] - Z[jb];
      if (dx * dx + dy * dy + dz * dz < short2) {
        if (guard && incident) {
          guard.proposed++;
          let reject: GuardRejection | null = null, deleted = 0;
          for (const t of incident[b]) {
            const before = [find(tris[t]), find(tris[t + 1]), find(tris[t + 2])];
            if (new Set(before).size < 3) continue;
            if (!before.includes(b)) throw new Error("Ошибка диагностического индекса соседства");
            const after = before.map(v => v === b ? a : v);
            if (new Set(after).size < 3) { deleted++; continue; } // грань исчезнет, ориентацию сохранять нельзя
            const oldN = cross(before[0], before[1], before[2]), newN = cross(after[0], after[1], after[2]);
            reject = faceChangeRejection(oldN, newN, minFaceCos);
            if (reject) {
              if (observer) {
                const point = (v: number) => [X[rep[v]], Y[rep[v]], Z[rep[v]]];
                // corners are input vertex references; the originating triangle is recovered
                // only for non-indexed inputs (indexed geometries have shared vertex IDs).
                observer({ reason: reject, edge: [point(a), point(b)], inputTriangle: idx ? -1 : Math.floor(corners[t] / 3), before: before.map(point), after: after.map(point) });
              }
              break;
            }
          }
          if (reject) {
            if (reject === "flip") guard.rejectedFlip++;
            else if (reject === "undefined") guard.rejectedUndefined++;
            else guard.rejectedAngle = (guard.rejectedAngle ?? 0) + 1;
            continue;
          }
          guard.accepted++; guard.deletedTriangles += deleted;
          for (const t of incident[b]) incident[a].add(t);
          incident[b].clear();
        }
        parent[b] = a; collapsed = true;
      }
    }
  if (collapsed) {
    const remap = new Int32Array(rep.length).fill(-1);
    const rep2: number[] = [];
    for (let v = 0; v < rep.length; v++) {
      const r = find(v);
      if (remap[r] < 0) { remap[r] = rep2.length; rep2.push(rep[r]); }
      remap[v] = remap[r];
    }
    const t2: number[] = [], c2: number[] = [];
    for (let t = 0; t < tris.length; t += 3) {
      const a = remap[tris[t]], b = remap[tris[t + 1]], c = remap[tris[t + 2]];
      if (a === b || b === c || a === c) { degenerate++; continue; }
      t2.push(a, b, c);
      c2.push(corners[t], corners[t + 1], corners[t + 2]);
    }
    tris = t2;
    corners = c2;
    for (let i = 0; i < n; i++) wid[i] = remap[wid[i]];
    rep.length = 0;
    for (const r of rep2) rep.push(r);
  }

  snapshotWeld("short-edge-collapse");

  // «Двойники»: два треугольника на одних и тех же вершинах с разной ориентацией.
  // Они замыкаются сами на себя (нулевой объём) и делают рёбра не-манифолдными.
  const sorted = (t: number) => {
    let a = tris[t], b = tris[t + 1], c = tris[t + 2], s: number;
    if (a > b) { s = a; a = b; b = s; }
    if (b > c) { s = b; b = c; c = s; }
    if (a > b) { s = a; a = b; b = s; }
    return [a, b, c];
  };
  const groups = new Map<number, number[]>();
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = sorted(t);
    const h = hash3(a, b, c);
    const g = groups.get(h);
    if (g) g.push(t); else groups.set(h, [t]);
  }
  const normalAt = (t: number) => {
    const a = rep[tris[t]], b = rep[tris[t + 1]], c = rep[tris[t + 2]];
    const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a];
    const vx = X[c] - X[a], vy = Y[c] - Y[a], vz = Z[c] - Z[a];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const drop = new Uint8Array(tris.length / 3);
  let twins = 0;
  // пара удаляется, только если её рёбра не делятся с другими треугольниками:
  // иначе третий треугольник останется без встречного ребра
  const Wn = rep.length;
  const use = new Map<number, number>();
  for (let i = 0; i < tris.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const key = tris[i + k] * Wn + tris[i + ((k + 1) % 3)];
      use.set(key, (use.get(key) || 0) + 1);
    }
  // после удаления пары ребро должно исчезнуть (1+1) или остаться общим для
  // двух треугольников (2+2 и больше) — иначе появится открытое ребро
  const removable = (a: number, b: number) => {
    const u = use.get(a * Wn + b) || 0, r = use.get(b * Wn + a) || 0;
    return (u === 1 && r === 1) || (u >= 2 && r >= 2);
  };
  for (const g of groups.values()) {
    if (g.length !== 2) continue;
    const [t1, t2] = g;
    const s1 = sorted(t1), s2 = sorted(t2);
    if (s1[0] !== s2[0] || s1[1] !== s2[1] || s1[2] !== s2[2]) continue; // коллизия хэша
    const n1 = normalAt(t1), n2 = normalAt(t2);
    if (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] < 0 && removable(s1[0], s1[1]) && removable(s1[1], s1[2]) && removable(s1[2], s1[0])) { drop[t1 / 3] = 1; drop[t2 / 3] = 1; twins++; }
  }
  if (twins) {
    const t2: number[] = [], c2: number[] = [];
    for (let t = 0; t < drop.length; t++) {
      if (drop[t]) continue;
      t2.push(tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]);
      c2.push(corners[3 * t], corners[3 * t + 1], corners[3 * t + 2]);
    }
    tris = t2;
    corners = c2;
  }

  snapshotWeld("remove-weld-twins");
  return { W: rep.length, rep: Int32Array.from(rep), wid, tris: Int32Array.from(tris), corners: Int32Array.from(corners), X, Y, Z, degenerate, twins };
}

function countEdges(tris: ArrayLike<number>, W: number, step = 3) {
  const edges = new Map<number, number>();
  for (let i = 0; i < tris.length; i += step)
    for (let k = 0; k < 3; k++) {
      const key = tris[i + k] * W + tris[i + ((k + 1) % 3)];
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  let open = 0, multi = 0;
  for (const [key, c] of edges) {
    const a = Math.floor(key / W), b = key - a * W;
    const r = edges.get(b * W + a) ?? 0;
    if (!r) open++;
    if (c + r > 2) multi++;
  }
  return { open, multi, edges };
}

/**
 * Замкнутость сетки после сварки вершин. У водонепроницаемого тела
 * open = 0 и multi = 0 (каждое ребро принадлежит ровно двум треугольникам).
 */
export function analyzeTopology(geo: THREE.BufferGeometry, eps = WELD_EPS): TopologyReport {
  const w = weld(geo, eps);
  const { open, multi } = countEdges(w.tris, w.W);
  return { verts: w.W, tris: w.tris.length / 3, open, multi, degenerate: w.degenerate, twins: w.twins };
}

/**
 * Сваривает вершины и устраняет T-стыки. Нормали углов исходных треугольников
 * сохраняются, в новых вершинах на рёбрах нормаль интерполируется по ребру.
 */
export function repairGeometry(geo: THREE.BufferGeometry, eps = WELD_EPS, guard?: GuardStats, minFaceCos = 0, observer?: GuardObserver, observeStage?: RepairStageObserver, study?: RepairToleranceStudy): THREE.BufferGeometry {
  if (!Number.isFinite(minFaceCos) || minFaceCos < 0 || minFaceCos > 1 || (!guard && (minFaceCos !== 0 || observer))) throw new Error("Недопустимый порог guard");
  const shortEdgeScale = study?.shortEdgeScale ?? 1, splitSearchScale = study?.splitSearchScale ?? 1;
  if (![shortEdgeScale, splitSearchScale].every(x => Number.isFinite(x) && x >= 0 && x <= 1)) throw new Error("Недопустимый исследовательский масштаб допуска");
  const splitSearchEps = ON_EDGE_EPS * splitSearchScale;
  if (study?.exactSplitOnly) {
    const p = geo.getAttribute("position");
    for (let i = 0; i < p.count; i++) for (const x of [p.getX(i), p.getY(i), p.getZ(i)])
      if (!Number.isFinite(x) || Math.fround(x) !== x) throw new Error("Для точного исследования нужны координаты Float32");
  }
  const nor = geo.getAttribute("normal");
  const { W, rep, tris, corners, X, Y, Z } = weld(geo, eps, guard, minFaceCos, observer, observeStage, shortEdgeScale);
  const T = tris.length / 3;
  if (!T) return geo;

  // направленные рёбра исходной сетки
  const edges = new Set<number>();
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) edges.add(tris[i + k] * W + tris[i + ((k + 1) % 3)]);
  const used = new Uint8Array(W);
  for (let i = 0; i < tris.length; i++) used[tris[i]] = 1;

  // пространственный хэш вершин для поиска точек на рёбрах
  let mnX = Infinity, mnY = Infinity, mnZ = Infinity, mxX = -Infinity, mxY = -Infinity, mxZ = -Infinity;
  for (let v = 0; v < W; v++) {
    if (!used[v]) continue;
    const j = rep[v];
    if (X[j] < mnX) mnX = X[j]; if (X[j] > mxX) mxX = X[j];
    if (Y[j] < mnY) mnY = Y[j]; if (Y[j] > mxY) mxY = Y[j];
    if (Z[j] < mnZ) mnZ = Z[j]; if (Z[j] > mxZ) mxZ = Z[j];
  }
  const diag = Math.hypot(mxX - mnX, mxY - mnY, mxZ - mnZ);
  const H = Math.min(2, Math.max(0.05, diag / 200));
  const grid = new Map<number, number[]>();
  for (let v = 0; v < W; v++) {
    if (!used[v]) continue;
    const j = rep[v];
    const h = hash3(Math.floor(X[j] / H), Math.floor(Y[j] / H), Math.floor(Z[j] / H));
    const arr = grid.get(h);
    if (arr) arr.push(v); else grid.set(h, [v]);
  }
  const stamp = new Int32Array(W);
  let stampId = 0;

  /** вершины (welded id), лежащие на отрезке a→b, по порядку параметра t */
  const onEdge = (a: number, b: number): { v: number; t: number }[] => {
    const ia = rep[a], ib = rep[b];
    const ax = X[ia], ay = Y[ia], az = Z[ia];
    const dx = X[ib] - ax, dy = Y[ib] - ay, dz = Z[ib] - az;
    const L2 = dx * dx + dy * dy + dz * dz;
    const steps = Math.max(1, Math.ceil(Math.sqrt(L2) / H));
    const out: { v: number; t: number }[] = [];
    stampId++;
    for (let s = 0; s <= steps; s++) {
      const t0 = s / steps;
      const cx = Math.floor((ax + dx * t0) / H), cy = Math.floor((ay + dy * t0) / H), cz = Math.floor((az + dz * t0) / H);
      for (let ex = -1; ex <= 1; ex++)
        for (let ey = -1; ey <= 1; ey++)
          for (let ez = -1; ez <= 1; ez++) {
            const arr = grid.get(hash3(cx + ex, cy + ey, cz + ez));
            if (!arr) continue;
            for (const v of arr) {
              if (stamp[v] === stampId || v === a || v === b) continue;
              stamp[v] = stampId;
              const j = rep[v];
              const t = ((X[j] - ax) * dx + (Y[j] - ay) * dy + (Z[j] - az) * dz) / L2;
              if (t <= 0 || t >= 1) continue;
              const qx = ax + t * dx - X[j], qy = ay + t * dy - Y[j], qz = az + t * dz - Z[j];
              if (qx * qx + qy * qy + qz * qz < splitSearchEps * splitSearchEps) {
                if (study?.exactSplitOnly) {
                  const stats = study.exactSplitStats; if (stats) stats.candidateVisits++;
                  const exact = collinearFloat32([ax, ay, az], [X[ib], Y[ib], Z[ib]], [X[j], Y[j], Z[j]]);
                  study.exactSplitObserver?.([ax, ay, az], [X[ib], Y[ib], Z[ib]], [X[j], Y[j], Z[j]], exact);
                  if (stats) { if (exact) stats.acceptedVisits++; else stats.rejectedVisits++; }
                  if (!exact) continue;
                }
                out.push({ v, t });
              }
            }
          }
    }
    return out.sort((p, q) => p.t - q.t);
  };

  // выходные буферы: только используемые вершины + новые вершины на рёбрах и в центрах
  const outPos: number[] = [], outNor: number[] = [], outIdx: number[] = [], outWid: number[] = [];
  const outIndex = new Map<string, number>();
  const firstOut = new Int32Array(W).fill(-1);
  /** Топологическая вершина общая, но её нормали на разных гранях могут отличаться. */
  const emit = (v: number, corner: number): number => {
    const nx = nor ? nor.getX(corner) : 0, ny = nor ? nor.getY(corner) : 0, nz = nor ? nor.getZ(corner) : 0;
    const key = `${v}:${nx}:${ny}:${nz}`;
    const cached = outIndex.get(key);
    if (cached !== undefined) return cached;
    const o = outPos.length / 3;
    outIndex.set(key, o);
    if (firstOut[v] < 0) firstOut[v] = o;
    const j = rep[v];
    outPos.push(X[j], Y[j], Z[j]);
    outNor.push(nx, ny, nz);
    outWid.push(v);
    return o;
  };
  /** вершина на ребре треугольника t (от угла k к углу k+1): своя на каждый треугольник, с интерполированной нормалью */
  const emitSplit = (t: number, k: number, q: { v: number; t: number }): number => {
    const j = rep[q.v];
    const o = outPos.length / 3;
    outPos.push(X[j], Y[j], Z[j]);
    if (firstOut[q.v] < 0) firstOut[q.v] = o;
    const ia = corners[3 * t + k], ib = corners[3 * t + ((k + 1) % 3)];
    let nx = 0, ny = 0, nz = 0;
    if (nor) {
      const nax = nor.getX(ia), nay = nor.getY(ia), naz = nor.getZ(ia);
      nx = nax + (nor.getX(ib) - nax) * q.t; ny = nay + (nor.getY(ib) - nay) * q.t; nz = naz + (nor.getZ(ib) - naz) * q.t;
      const l = Math.hypot(nx, ny, nz);
      if (l > 1e-9) { nx /= l; ny /= l; nz /= l; } else { nx = nor.getX(j); ny = nor.getY(j); nz = nor.getZ(j); }
    }
    outNor.push(nx, ny, nz);
    outWid.push(q.v);
    return o;
  };
  let fresh = 0;
  const emitCenter = (cx: number, cy: number, cz: number, nx: number, ny: number, nz: number): number => {
    const o = outPos.length / 3;
    outPos.push(cx, cy, cz);
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-9) outNor.push(nx / l, ny / l, nz / l); else outNor.push(0, 0, 0);
    outWid.push(W + ++fresh);
    return o;
  };

  // Параллельная карта только для исследовательского наблюдателя: каждая
  // выданная грань ссылается на треугольник после удаления двойников.
  const splitParents: number[] | undefined = observeStage ? [] : undefined;
  for (let t = 0; t < T; t++) {
    const before = outIdx.length;
    try {
      const v = [tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]];
      const splits: { v: number; t: number }[][] = [[], [], []];
      let any = false;
      for (let k = 0; k < 3; k++) {
        const a = v[k], b = v[(k + 1) % 3];
        if (edges.has(b * W + a)) continue; // ребро общее с соседом — делить не нужно
        const s = onEdge(a, b);
        if (s.length) { splits[k] = s; any = true; }
      }
      if (!any) {
        outIdx.push(emit(v[0], corners[3 * t]), emit(v[1], corners[3 * t + 1]), emit(v[2], corners[3 * t + 2]));
        continue;
      }
      const nSplit = (splits[0].length ? 1 : 0) + (splits[1].length ? 1 : 0) + (splits[2].length ? 1 : 0);
      if (nSplit === 1) {
        // Точки только на одном ребре: веер из противоположного угла — минимум
        // треугольников. Годится, если на диагоналях нет других вершин.
        const k = splits.findIndex((s) => s.length);
        const c = v[(k + 2) % 3];
        if (splits[k].every((s) => onEdge(c, s.v).length === 0)) {
          const co = emit(c, corners[3 * t + ((k + 2) % 3)]);
          const seq: number[] = [emit(v[k], corners[3 * t + k])];
          for (const q of splits[k]) seq.push(emitSplit(t, k, q));
          seq.push(emit(v[(k + 1) % 3], corners[3 * t + ((k + 1) % 3)]));
          for (let i = 0; i + 1 < seq.length; i++) outIdx.push(co, seq[i], seq[i + 1]);
          continue;
        }
      }
      // Иначе — веер из центра многоугольника: новые рёбра ведут только к новой
      // вершине, поэтому не могут совпасть с существующими рёбрами сетки.
      const ring: number[] = [];
      let cx = 0, cy = 0, cz = 0, cnx = 0, cny = 0, cnz = 0;
      for (let k = 0; k < 3; k++) {
        const ja = rep[v[k]];
        const ia = corners[3 * t + k];
        ring.push(emit(v[k], ia));
        cx += X[ja]; cy += Y[ja]; cz += Z[ja];
        if (nor) { cnx += nor.getX(ia); cny += nor.getY(ia); cnz += nor.getZ(ia); }
        for (const q of splits[k]) {
          const o = emitSplit(t, k, q);
          ring.push(o);
          cx += outPos[3 * o]; cy += outPos[3 * o + 1]; cz += outPos[3 * o + 2];
          cnx += outNor[3 * o]; cny += outNor[3 * o + 1]; cnz += outNor[3 * o + 2];
        }
      }
      const m = ring.length;
      const co = emitCenter(cx / m, cy / m, cz / m, cnx, cny, cnz);
      for (let i = 0; i < m; i++) outIdx.push(co, ring[i], ring[(i + 1) % m]);
    } finally {
      if (splitParents) for (let i = before; i < outIdx.length; i += 3) splitParents.push(t);
    }
  }

  const snapshotOut = (stage: string) => {
    if (!observeStage) return;
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(outPos, 3)); g.setIndex(outIdx);
    try { observeStage(stage, g, undefined, stage === "edge-split" ? splitParents?.slice() : undefined); } finally { g.dispose(); }
  };
  snapshotOut("edge-split");

  /** Заделка тонких щелей: замкнутые контуры из открытых рёбер заполняются веером из центра. */
  const fillGaps = () => {
    const outTris = new Int32Array(outIdx.length);
    for (let i = 0; i < outIdx.length; i++) outTris[i] = outWid[outIdx[i]];
    const W2 = W + fresh + 1; // вершины-центры вееров тоже участвуют в рёбрах
    const { edges: outEdges } = countEdges(outTris, W2);
    const open = new Map<number, number[]>();
    for (const key of outEdges.keys()) {
      const a = Math.floor(key / W2), b = key - a * W2;
      if (outEdges.has(b * W2 + a)) continue;
      const arr = open.get(a);
      if (arr) arr.push(b); else open.set(a, [b]);
    }
    const walked = new Set<number>();
    for (const [a0, list] of open)
      for (const b0 of list) {
        if (walked.has(a0 * W2 + b0)) continue;
        const loop = [a0];
        walked.add(a0 * W2 + b0);
        let cur = b0, closed = false;
        for (let guard = 0; guard < 1e6; guard++) {
          if (cur === a0) { closed = true; break; }
          loop.push(cur);
          const next = open.get(cur)?.find((b) => !walked.has(cur * W2 + b));
          if (next === undefined) break;
          walked.add(cur * W2 + next);
          cur = next;
        }
        if (!closed || loop.length < 2) continue;
        let cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0, per = 0, snx = 0, sny = 0, snz = 0;
        for (let i = 0; i < loop.length; i++) {
          const p = firstOut[loop[i]], q = firstOut[loop[(i + 1) % loop.length]];
          if (p < 0 || q < 0) continue;
          const ax = outPos[3 * p], ay = outPos[3 * p + 1], az = outPos[3 * p + 2];
          const bx = outPos[3 * q], by = outPos[3 * q + 1], bz = outPos[3 * q + 2];
          cx += ax; cy += ay; cz += az;
          snx += outNor[3 * p]; sny += outNor[3 * p + 1]; snz += outNor[3 * p + 2];
          nx += (ay - by) * (az + bz); ny += (az - bz) * (ax + bx); nz += (ax - bx) * (ay + by); // нормаль Ньюэлла
          per += Math.hypot(bx - ax, by - ay, bz - az);
        }
        const area = 0.5 * Math.hypot(nx, ny, nz);
        if (!(2 * area < FILL_MAX_WIDTH * per)) continue; // широкая дыра или вырожденный контур
        const m = loop.length;
        // треугольники (c, v[i+1], v[i]) — обход контура в обратную сторону
        const co = emitCenter(cx / m, cy / m, cz / m, Math.hypot(nx, ny, nz) > 1e-12 ? -nx : snx, Math.hypot(nx, ny, nz) > 1e-12 ? -ny : sny, Math.hypot(nx, ny, nz) > 1e-12 ? -nz : snz);
        for (let i = 0; i < m; i++) outIdx.push(co, firstOut[loop[(i + 1) % m]], firstOut[loop[i]]);
      }
  };
  fillGaps();
  snapshotOut("fill-gaps-1");

  // Финальная чистка. Веер из центра вокруг «складки» кольца (две точки на
  // ребре в 1–3 eps друг от друга) даёт совпадающие треугольники с
  // противоположной ориентацией и треугольники с повторяющейся вершиной.
  // Пара таких «двойников» гасит свои рёбра попарно, поэтому её удаление не
  // меняет баланс рёбер, но убирает не-манифолдность — если только рёбра пары
  // не делятся с другими треугольниками (тогда удаление открыло бы ребро).
  {
    const Tn = outIdx.length / 3;
    const W2 = W + fresh + 1;
    const drop = new Uint8Array(Tn);
    const sort3 = (a: number, b: number, c: number) => {
      let s: number;
      if (a > b) { s = a; a = b; b = s; }
      if (b > c) { s = b; b = c; c = s; }
      if (a > b) { s = a; a = b; b = s; }
      return [a, b, c];
    };
    const groups = new Map<number, { t: number; s: number[]; n: number[] }[]>();
    for (let t = 0; t < Tn; t++) {
      const i0 = outIdx[3 * t], i1 = outIdx[3 * t + 1], i2 = outIdx[3 * t + 2];
      const w0 = outWid[i0], w1 = outWid[i1], w2 = outWid[i2];
      if (w0 === w1 || w1 === w2 || w0 === w2) { drop[t] = 1; continue; }
      const s = sort3(w0, w1, w2);
      const ux = outPos[3 * i1] - outPos[3 * i0], uy = outPos[3 * i1 + 1] - outPos[3 * i0 + 1], uz = outPos[3 * i1 + 2] - outPos[3 * i0 + 2];
      const vx = outPos[3 * i2] - outPos[3 * i0], vy = outPos[3 * i2 + 1] - outPos[3 * i0 + 1], vz = outPos[3 * i2 + 2] - outPos[3 * i0 + 2];
      const h = hash3(s[0], s[1], s[2]);
      const g = groups.get(h);
      const item = { t, s, n: [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] };
      if (g) g.push(item); else groups.set(h, [item]);
    }
    // счётчики направленных рёбер; убывают при удалении треугольника
    const edgeKey = (t: number, k: number) => outWid[outIdx[3 * t + k]] * W2 + outWid[outIdx[3 * t + ((k + 1) % 3)]];
    const use = new Map<number, number>();
    for (let t = 0; t < Tn; t++) {
      if (drop[t]) continue;
      for (let k = 0; k < 3; k++) { const key = edgeKey(t, k); use.set(key, (use.get(key) || 0) + 1); }
    }
    const unuse = (t: number) => { for (let k = 0; k < 3; k++) { const key = edgeKey(t, k); use.set(key, (use.get(key) || 0) - 1); } };
    // после удаления пары ребро должно исчезнуть (1+1) или остаться общим для
    // двух треугольников (2+2 и больше) — иначе появится открытое ребро
    const removable = (a: number, b: number) => {
      const u = use.get(a * W2 + b) || 0, r = use.get(b * W2 + a) || 0;
      return (u === 1 && r === 1) || (u >= 2 && r >= 2);
    };
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      for (let i = 0; i < g.length; i++) {
        if (drop[g[i].t]) continue;
        for (let j = i + 1; j < g.length; j++) {
          if (drop[g[j].t]) continue;
          const p = g[i], q = g[j];
          if (p.s[0] !== q.s[0] || p.s[1] !== q.s[1] || p.s[2] !== q.s[2]) continue; // коллизия хэша
          if (p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2] >= 0) continue;
          // пара удаляется, только если её рёбра не делятся с другими треугольниками:
          // иначе третий треугольник останется без встречного ребра
          if (!(removable(p.s[0], p.s[1]) && removable(p.s[1], p.s[2]) && removable(p.s[2], p.s[0]))) continue;
          drop[p.t] = 1; drop[q.t] = 1; unuse(p.t); unuse(q.t); break;
        }
      }
    }
    // «Иглы»: вершина лежит на противоположном ребре (CSG оставляет такие нулевые
    // треугольники на линии среза). Игла удаляется, только если после неё сетка
    // остаётся замкнутой — иначе на месте иглы появились бы новые открытые рёбра:
    //   (а) длинное ребро и без иглы общее для двух треугольников, а оба коротких
    //       ребра висящие — исчезают два открытых ребра и не-манифолдность;
    //   (б) длинное ребро открыто (один раз, без встречного), а короткие рёбра
    //       общие с веером под иглой — игла лежит «лепестком» поверх сетки,
    //       исчезает одно открытое ребро.
    const live: number[] = [];
    for (let t = 0; t < Tn; t++) if (!drop[t]) live.push(t);
    for (const t of live)
      for (let k = 0; k < 3; k++) {
        const i0 = outIdx[3 * t + k], i1 = outIdx[3 * t + ((k + 1) % 3)], i2 = outIdx[3 * t + ((k + 2) % 3)];
        const ax = outPos[3 * i1], ay = outPos[3 * i1 + 1], az = outPos[3 * i1 + 2];
        const dx = outPos[3 * i2] - ax, dy = outPos[3 * i2 + 1] - ay, dz = outPos[3 * i2 + 2] - az;
        const L2 = dx * dx + dy * dy + dz * dz;
        const tt = ((outPos[3 * i0] - ax) * dx + (outPos[3 * i0 + 1] - ay) * dy + (outPos[3 * i0 + 2] - az) * dz) / L2;
        if (tt <= 0 || tt >= 1) continue;
        const qx = ax + tt * dx - outPos[3 * i0], qy = ay + tt * dy - outPos[3 * i0 + 1], qz = az + tt * dz - outPos[3 * i0 + 2];
        const d2 = qx * qx + qy * qy + qz * qz;
        const wa = outWid[i1], wb = outWid[i2], wc = outWid[i0];
        const e1 = wa * W2 + wb, e2 = wb * W2 + wc, e3 = wc * W2 + wa;
        const u1 = use.get(e1) || 0, r1 = use.get(wb * W2 + wa) || 0;
        const u2 = use.get(e2) || 0, r2 = use.get(wc * W2 + wb) || 0;
        const u3 = use.get(e3) || 0, r3 = use.get(wa * W2 + wc) || 0;
        const dangling = d2 < ON_EDGE_EPS * ON_EDGE_EPS && u1 >= 2 && r1 >= 1 && u2 === 1 && r2 === 0 && u3 === 1 && r3 === 0;
        const flap = d2 < FLAP_EPS * FLAP_EPS && u1 === 1 && r1 === 0 && u2 >= 2 && r2 >= 1 && u3 >= 2 && r3 >= 1;
        if (!dangling && !flap) continue;
        drop[t] = 1;
        // счётчики пересчитываются на лету: две иглы, опиравшиеся друг на друга
        // общим коротким ребром, не должны исчезнуть обе
        use.set(e1, u1 - 1);
        use.set(e2, u2 - 1);
        use.set(e3, u3 - 1);
        break;
      }
    let w = 0;
    for (let t = 0; t < Tn; t++) {
      if (drop[t]) continue;
      outIdx[w++] = outIdx[3 * t]; outIdx[w++] = outIdx[3 * t + 1]; outIdx[w++] = outIdx[3 * t + 2];
    }
    outIdx.length = w;
  }
  snapshotOut("cleanup");
  // чистка могла оставить тонкие контуры (например, «складку» веера) — заделываем их
  fillGaps();
  snapshotOut("fill-gaps-2");

  /**
   * Сшивка концов незамкнутых цепочек открытых рёбер. Две почти совпадающие
   * поверхности (шов между телом вращения и резьбой, грани призмы и т. п.)
   * расходятся на сотые доли микрона: цепочка открытых рёбер идёт по одной
   * поверхности и заканчивается на другой, а концы цепочки отстоят друг от
   * друга на 1e-4…1e-2 мм. Склеивание концов замыкает шов.
   *
   * Склейка принимается, только если открытых рёбер стало меньше, а
   * не-манифолдных не больше; иначе всё возвращается как было.
   */
  const closeCracks = () => {
    const zip2 = Math.max(ZIP_EPS, ZIP_REL * diag) ** 2;
    const rejected = new Set<string>();
    // каждая принятая склейка убирает хотя бы одно открытое ребро, поэтому цикл конечен
    for (let pass = 0; pass < 256; pass++) {
      const w2 = W + fresh + 1;
      const n = outIdx.length;
      const t = new Int32Array(n);
      for (let i = 0; i < n; i++) t[i] = outWid[outIdx[i]];
      const { edges: E } = countEdges(t, w2);
      const open = new Map<number, number[]>();
      const inDeg = new Map<number, number>();
      for (const key of E.keys()) {
        const a = Math.floor(key / w2), b = key - a * w2;
        if (E.has(b * w2 + a)) continue;
        const arr = open.get(a);
        if (arr) arr.push(b); else open.set(a, [b]);
        inDeg.set(b, (inDeg.get(b) || 0) + 1);
      }
      let pair: [number, number] | null = null;
      for (const [s, list] of open) {
        if (pair || inDeg.has(s) || list.length !== 1) continue; // начало цепочки
        let cur = list[0];
        for (let guard = 0; guard < 1e6 && cur !== s; guard++) {
          const nx = open.get(cur);
          if (!nx || nx.length !== 1) break;
          cur = nx[0];
        }
        if (cur === s || open.has(cur) || inDeg.get(cur) !== 1 || rejected.has(`${s}:${cur}`)) continue;
        const p = firstOut[s], q = firstOut[cur];
        if (p < 0 || q < 0) continue;
        const dx = outPos[3 * p] - outPos[3 * q], dy = outPos[3 * p + 1] - outPos[3 * q + 1], dz = outPos[3 * p + 2] - outPos[3 * q + 2];
        if (dx * dx + dy * dy + dz * dz < zip2) pair = [s, cur];
      }
      if (!pair) return;
      const [s, e] = pair;
      const before = countEdges(t, w2);
      const snap = { pos: outPos.slice(), nor: outNor.slice(), idx: outIdx.slice(), wid: outWid.slice(), first: firstOut.slice(), fresh };
      // конец цепочки переезжает в начало
      const ps = firstOut[s];
      for (let o = 0; o < outWid.length; o++) {
        if (outWid[o] !== e) continue;
        outPos[3 * o] = outPos[3 * ps]; outPos[3 * o + 1] = outPos[3 * ps + 1]; outPos[3 * o + 2] = outPos[3 * ps + 2];
        outWid[o] = s;
      }
      // треугольники с повторяющейся вершиной
      let w = 0;
      for (let i = 0; i < outIdx.length; i += 3) {
        const a = outWid[outIdx[i]], b = outWid[outIdx[i + 1]], c = outWid[outIdx[i + 2]];
        if (a === b || b === c || a === c) continue;
        outIdx[w++] = outIdx[i]; outIdx[w++] = outIdx[i + 1]; outIdx[w++] = outIdx[i + 2];
      }
      outIdx.length = w;
      fillGaps(); // склейка могла замкнуть контур
      const m = outIdx.length;
      const t2 = new Int32Array(m);
      for (let i = 0; i < m; i++) t2[i] = outWid[outIdx[i]];
      const after = countEdges(t2, W + fresh + 1);
      if (after.open < before.open && after.multi <= before.multi) continue;
      outPos.length = snap.pos.length;
      outNor.length = snap.nor.length;
      outIdx.length = snap.idx.length;
      outWid.length = snap.wid.length;
      for (let i = 0; i < snap.pos.length; i++) outPos[i] = snap.pos[i];
      for (let i = 0; i < snap.nor.length; i++) outNor[i] = snap.nor[i];
      for (let i = 0; i < snap.idx.length; i++) outIdx[i] = snap.idx[i];
      for (let i = 0; i < snap.wid.length; i++) outWid[i] = snap.wid[i];
      firstOut.set(snap.first);
      fresh = snap.fresh;
      rejected.add(`${s}:${e}`);
    }
  };
  closeCracks();
  snapshotOut("close-cracks");

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(outPos, 3));
  if (nor) g.setAttribute("normal", new THREE.Float32BufferAttribute(outNor, 3));
  g.setIndex(outIdx);
  return g;
}
