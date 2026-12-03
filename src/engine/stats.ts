import * as THREE from "three";
import { MAT_DATA } from "./materialData";
import type { BuildResult } from "./types";

export interface Stats {
  volume: number; // мм³
  mass: number; // г
  size: [number, number, number];
  tris: number;
  parts: { name: string; count: number; material: string; mass: number }[];
}

export function computeStats(r: BuildResult): Stats {
  let volume = 0, mass = 0;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const seen = new Map<string, { name: string; count: number; material: string; mass: number }>();
  const hull = new Map<THREE.BufferGeometry, THREE.Vector3[]>();
  for (const b of r.bodies) {
    const rho = MAT_DATA[b.material]?.density ?? 7.85;
    const m = (b.volume * rho) / 1000;
    volume += b.volume;
    mass += m;
    const base = b.name.replace(/ \d+$/, "");
    const key = base + b.material;
    const e = seen.get(key) ?? { name: base, count: 0, material: b.material, mass: 0 };
    e.count++;
    e.mass += m;
    seen.set(key, e);
    // габариты по вершинам (с кэшем выпуклой выборки)
    let pts = hull.get(b.geo);
    if (!pts) {
      const p = b.geo.getAttribute("position");
      pts = [];
      const step = Math.max(1, Math.floor(p.count / 6000));
      for (let i = 0; i < p.count; i += step) pts.push(new THREE.Vector3().fromBufferAttribute(p, i));
      hull.set(b.geo, pts);
    }
    for (const q of pts) box.expandByPoint(v.copy(q).applyMatrix4(b.matrix));
  }
  const s = box.getSize(new THREE.Vector3());
  return { volume, mass, size: [s.x, s.y, s.z], tris: r.tris, parts: [...seen.values()] };
}
