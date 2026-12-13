import type * as THREE from "three";
import { WELD_EPS } from "./topology";

/**
 * Число компонент по общим вершинам после приблизительной сварки позиций.
 * Только используемые вершины; совпадение в одной точке считается связью.
 * Это не проверка пересечений, манифолдности или связности объёма.
 */
export function countMeshComponents(geo: THREE.BufferGeometry, eps = WELD_EPS): number {
  const pos = geo.getAttribute("position"), idx = geo.getIndex();
  if (!pos || !Number.isFinite(eps) || eps <= 0) throw new Error("Нужны позиции и положительный допуск");
  const count = idx?.count ?? pos.count;
  if (count % 3) throw new Error("Ожидалась треугольная сетка");
  const buckets = new Map<string, number[]>(), vertexIds = new Int32Array(pos.count).fill(-1);
  const parent: number[] = [], coordinates: [number, number, number][] = [];
  const find = (v: number): number => {
    let r = v;
    while (parent[r] !== r) r = parent[r];
    while (parent[v] !== v) { const next = parent[v]; parent[v] = r; v = next; }
    return r;
  };
  const id = (v: number): number => {
    if (v < 0 || v >= pos.count || !Number.isInteger(v)) throw new Error("Некорректный индекс вершины");
    if (vertexIds[v] >= 0) return vertexIds[v];
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    if (![x, y, z].every(Number.isFinite)) throw new Error("Неконечная координата вершины");
    const cx = Math.floor(x / eps), cy = Math.floor(y / eps), cz = Math.floor(z / eps);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const k of buckets.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
        const p = coordinates[k];
        if (Math.abs(p[0] - x) < eps && Math.abs(p[1] - y) < eps && Math.abs(p[2] - z) < eps) return vertexIds[v] = k;
      }
    }
    const k = parent.length, key = `${cx},${cy},${cz}`;
    parent.push(k); coordinates.push([x, y, z]);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(k); else buckets.set(key, [k]);
    return vertexIds[v] = k;
  };
  for (let t = 0; t < count; t += 3) {
    const a = find(id(idx ? idx.getX(t) : t));
    const b = find(id(idx ? idx.getX(t + 1) : t + 1));
    const c = find(id(idx ? idx.getX(t + 2) : t + 2));
    parent[b] = a; parent[c] = a;
  }
  return new Set(parent.map((_, v) => find(v))).size;
}
