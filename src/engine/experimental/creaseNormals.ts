import * as THREE from "three";

/**
 * Разделённые нормали на острых рёбрах без пространственного округления позиций:
 * соседство определяется только индексами исходной манифолдной сетки.
 */
export function creaseNormals(geometry: THREE.BufferGeometry, angle: number): THREE.BufferGeometry {
  const position = geometry.getAttribute("position"), index = geometry.getIndex();
  if (!position || !index || index.count % 3) throw new Error("Нужна индексированная треугольная сетка");
  const count = index.count / 3, faceNormals: THREE.Vector3[] = [], adjacent: number[][] = Array.from({ length: position.count }, () => []);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < count; t++) {
    const i0 = index.getX(3 * t), i1 = index.getX(3 * t + 1), i2 = index.getX(3 * t + 2);
    a.fromBufferAttribute(position, i0); b.fromBufferAttribute(position, i1); c.fromBufferAttribute(position, i2);
    const normal = new THREE.Vector3().subVectors(c, b).cross(a.sub(b)).normalize();
    faceNormals.push(normal);
    adjacent[i0].push(t); adjacent[i1].push(t); adjacent[i2].push(t);
  }
  const output = new THREE.BufferGeometry(), positions = new Float32Array(index.count * 3), normals = new Float32Array(index.count * 3);
  const threshold = Math.cos(angle), sum = new THREE.Vector3();
  for (let i = 0; i < index.count; i++) {
    const vertex = index.getX(i), ownNormal = faceNormals[Math.floor(i / 3)];
    positions[3 * i] = position.getX(vertex); positions[3 * i + 1] = position.getY(vertex); positions[3 * i + 2] = position.getZ(vertex);
    sum.set(0, 0, 0);
    for (const face of adjacent[vertex]) if (ownNormal.dot(faceNormals[face]) >= threshold) sum.add(faceNormals[face]);
    if (sum.lengthSq() < 1e-20) sum.copy(ownNormal); else sum.normalize();
    normals[3 * i] = sum.x; normals[3 * i + 1] = sum.y; normals[3 * i + 2] = sum.z;
  }
  output.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  output.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return output;
}
