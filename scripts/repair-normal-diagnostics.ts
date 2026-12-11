/* Диагностика нормалей, без модификации сетки. */
import * as THREE from "three";

type Point = [number, number, number];
export type LowTriangle = { triangle: number; dot: number; area: number; shortestAltitude: number; faceNormal: Point; meanNormal: Point; cornerNormals: Point[]; points: Point[] };
const vec = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i);
const point = (v: THREE.Vector3): Point => [v.x, v.y, v.z];

export function inspectNormals(geo: THREE.BufferGeometry): { triangleCount: number; minDot: number; low: LowTriangle[] } {
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), idx = geo.getIndex();
  if (!p || !n) throw new Error("Отсутствуют позиции или нормали");
  const count = idx ? idx.count : p.count;
  if (count % 3) throw new Error("Неполный треугольник");
  const low: LowTriangle[] = []; let minDot = 1;
  for (let j = 0; j < count; j += 3) {
    const indices = [0, 1, 2].map(k => idx ? idx.getX(j + k) : j + k);
    const pts = indices.map(i => vec(p, i));
    const face = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0]));
    const twiceArea = face.length();
    const maxEdge = Math.max(pts[0].distanceTo(pts[1]), pts[1].distanceTo(pts[2]), pts[2].distanceTo(pts[0]));
    const normals = indices.map(i => vec(n, i));
    const mean = normals.reduce((a, b) => a.add(b), new THREE.Vector3()).normalize();
    const dot = face.normalize().dot(mean); minDot = Math.min(dot, minDot);
    if (dot <= 0.9) low.push({ triangle: j / 3, dot, area: twiceArea / 2, shortestAltitude: maxEdge ? twiceArea / maxEdge : 0, faceNormal: point(face), meanNormal: point(mean), cornerNormals: normals.map(point), points: pts.map(point) });
  }
  return { triangleCount: count / 3, minDot, low };
}

/** Ближайший по сумме квадратов расстояний между соответствующими углами;
 * только циклические перестановки сохраняют ориентацию. Это эвристика, не provenance. */
export function nearestOrientedTriangle(geo: THREE.BufferGeometry, target: Point[]) {
  if (target.length !== 3) throw new Error("Ожидаются три угла");
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal"), idx = geo.getIndex();
  const count = idx ? idx.count : p.count, q = target.map(a => new THREE.Vector3(...a));
  let best = Infinity, bestTriangle = -1, bestRotation = 0, bestDistances: number[] = [];
  for (let i = 0; i < count; i += 3) {
    const pts = [0, 1, 2].map(k => vec(p, idx ? idx.getX(i + k) : i + k));
    for (let r = 0; r < 3; r++) {
      const distances = q.map((v, k) => v.distanceToSquared(pts[(k + r) % 3]));
      const score = distances[0] + distances[1] + distances[2];
      if (score < best) { best = score; bestTriangle = i / 3; bestRotation = r; bestDistances = distances.map(Math.sqrt); }
    }
  }
  if (bestTriangle < 0) throw new Error("Пустая сетка");
  const ids = [0, 1, 2].map(k => idx ? idx.getX(3 * bestTriangle + (k + bestRotation) % 3) : 3 * bestTriangle + (k + bestRotation) % 3);
  const pts = ids.map(i => vec(p, i));
  const face = pts[1].clone().sub(pts[0]).cross(pts[2].clone().sub(pts[0])).normalize();
  const mean = ids.map(i => vec(n, i)).reduce((a, b) => a.add(b), new THREE.Vector3()).normalize();
  return { triangle: bestTriangle, vertexDistances: bestDistances, maxVertexDistance: Math.max(...bestDistances), faceDotMeanNormal: face.dot(mean), points: pts.map(point) };
}
