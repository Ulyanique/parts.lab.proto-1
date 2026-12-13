/* Реплика только первой стадии weld для диагностики, не используется в production.
 * Точные координаты результатов сравниваются со снимками repairGeometry; другие
 * стадии ремонта и переплетённые случаи не моделируются. */
import * as THREE from "three";
import { WELD_EPS } from "../src/engine/topology";

export function traceWeldTriangle(geo: THREE.BufferGeometry, triangle: number, eps = WELD_EPS) {
  const pos = geo.getAttribute("position"), index = geo.getIndex();
  const n = pos.count, count = index ? index.count : n;
  if (!Number.isInteger(triangle) || triangle < 0 || triangle * 3 + 2 >= count || !Number.isFinite(eps) || eps <= 0) throw new Error("Некорректный индекс треугольника или допуск");
  const xs = new Float64Array(n), ys = new Float64Array(n), zs = new Float64Array(n);
  for (let i = 0; i < n; i++) { xs[i] = pos.getX(i); ys[i] = pos.getY(i); zs[i] = pos.getZ(i); }
  const hash = (x: number, y: number, z: number) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  const cell = 2 * eps, buckets = new Map<number, number[]>(), rep: number[] = [], wid = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const x = xs[i], y = ys[i], z = zs[i], cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell); let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) for (let dy = -1; dy <= 1 && found < 0; dy++) for (let dz = -1; dz <= 1 && found < 0; dz++) {
      for (const w of buckets.get(hash(cx + dx, cy + dy, cz + dz)) ?? []) {
        const j = rep[w];
        if (Math.abs(xs[j] - x) < eps && Math.abs(ys[j] - y) < eps && Math.abs(zs[j] - z) < eps) { found = w; break; }
      }
    }
    if (found < 0) { found = rep.length; rep.push(i); const h = hash(cx, cy, cz), b = buckets.get(h); if (b) b.push(found); else buckets.set(h, [found]); }
    wid[i] = found;
  }
  const tris: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const a = wid[index ? index.getX(i) : i], b = wid[index ? index.getX(i + 1) : i + 1], c = wid[index ? index.getX(i + 2) : i + 2];
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
  }
  const parent = new Int32Array(rep.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (v: number): number => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
  const short2 = 4 * eps * eps;
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = find(tris[i + k]), b = find(tris[i + (k + 1) % 3]);
    if (a === b) continue;
    const ja = rep[a], jb = rep[b], dx = xs[ja] - xs[jb], dy = ys[ja] - ys[jb], dz = zs[ja] - zs[jb];
    if (dx * dx + dy * dy + dz * dz < short2) parent[b] = a;
  }
  const ids = [0, 1, 2].map(k => index ? index.getX(3 * triangle + k) : 3 * triangle + k);
  const coords = (i: number) => [xs[i], ys[i], zs[i]];
  return ids.map(i => ({ originalIndex: i, original: coords(i), weldRepresentativeIndex: rep[wid[i]], weldRepresentative: coords(rep[wid[i]]), collapsedRepresentativeIndex: rep[find(wid[i])], collapsedRepresentative: coords(rep[find(wid[i])]) }));
}
