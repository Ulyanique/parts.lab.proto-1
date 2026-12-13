import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import type { Body, BuildResult } from "./types";

export interface AssemblyContact {
  first: string;
  second: string;
  kind: "surface" | "contained";
}

/**
 * Оценка контактов в собранном положении, не проверка физической допустимости контакта.
 * BVH строится на копиях, чтобы не менять индексы общей геометрии модели/экспорта.
 * Вложенность — луч по одной вершине; результат приближённый для повреждённых сеток,
 * нескольких оболочек и касательных вырожденных случаев.
 */
export function auditAssembly(result: Pick<BuildResult, "bodies">): AssemblyContact[] {
  if (result.bodies.length < 2) return [];
  const shapes = new Map<THREE.BufferGeometry, { geo: THREE.BufferGeometry; bvh: MeshBVH }>();
  const bounds = new Map<Body, THREE.Box3>();
  const issues: AssemblyContact[] = [];
  const shape = (g: THREE.BufferGeometry) => {
    let s = shapes.get(g);
    if (!s) {
      const geo = g.clone();
      s = { geo, bvh: new MeshBVH(geo) };
      // Второй BVH необходим и для поиска пар треугольников, иначе проверка квадратична.
      (geo as THREE.BufferGeometry & { boundsTree: MeshBVH }).boundsTree = s.bvh;
      shapes.set(g, s);
    }
    return s;
  };
  const box = (b: Body) => {
    let x = bounds.get(b);
    if (!x) {
      const g = shape(b.geo).geo;
      if (!g.boundingBox) g.computeBoundingBox();
      x = g.boundingBox!.clone().applyMatrix4(b.matrix);
      bounds.set(b, x);
    }
    return x;
  };
  const inside = (source: Body, target: Body) => {
    const p = source.geo.getAttribute("position");
    if (!p || p.count === 0) return false;
    const toTarget = target.matrix.clone().invert().multiply(source.matrix);
    const origin = new THREE.Vector3().fromBufferAttribute(p, 0).applyMatrix4(toTarget);
    const direction = new THREE.Vector3(0.819172, 0.413625, 0.396912).normalize();
    const hits = shape(target.geo).bvh.raycast(new THREE.Ray(origin, direction), THREE.DoubleSide).sort((a, b) => a.distance - b.distance);
    let n = 0, last = -Infinity;
    for (const hit of hits) {
      if (hit.distance > 1e-6 && hit.distance - last > 1e-6) { n++; last = hit.distance; }
    }
    return n % 2 === 1;
  };
  try {
    for (let i = 0; i < result.bodies.length; i++) for (let j = i + 1; j < result.bodies.length; j++) {
      const a = result.bodies[i], b = result.bodies[j];
      if (!box(a).intersectsBox(box(b))) continue;
      const transform = a.matrix.clone().invert().multiply(b.matrix);
      if (shape(a.geo).bvh.intersectsGeometry(shape(b.geo).geo, transform)) {
        issues.push({ first: a.name, second: b.name, kind: "surface" });
      } else if (inside(a, b) || inside(b, a)) {
        issues.push({ first: a.name, second: b.name, kind: "contained" });
      }
    }
    return issues;
  } finally {
    for (const s of shapes.values()) s.geo.dispose();
  }
}
