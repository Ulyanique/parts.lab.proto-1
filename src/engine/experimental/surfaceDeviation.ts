import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

export interface SurfaceDeviation {
  /** Наибольшее расстояние среди выбранных точек, в единицах геометрии. */
  max: number;
  /** Среднеквадратичное расстояние выбранных точек. */
  rms: number;
  samples: number;
}

/**
 * Симметричная выборочная оценка расстояния между поверхностями в одной системе
 * координат. Для равномерно распределённых по порядку индексов треугольников
 * проверяются вершины и центр. Это НЕ расстояние Хаусдорфа и не гарантия для
 * непросмотренных треугольников; порядок индексов может влиять на результат.
 * BVH строится на копиях и не меняет индекс или вершины исходных геометрий.
 */
export function sampleSurfaceDeviation(a: THREE.BufferGeometry, b: THREE.BufferGeometry, maxTriangles = 256): SurfaceDeviation {
  if (!Number.isInteger(maxTriangles) || maxTriangles < 1) throw new Error("Нужно положительное целое число треугольников выборки");
  const validate = (geometry: THREE.BufferGeometry) => {
    const position = geometry.getAttribute("position"), index = geometry.getIndex();
    const count = index?.count ?? position?.count ?? 0;
    if (!position || count === 0 || count % 3 !== 0) throw new Error("Нужна непустая треугольная сетка");
    for (let i = 0; i < count; i++) {
      const v = index ? index.getX(i) : i;
      if (!Number.isInteger(v) || v < 0 || v >= position.count ||
          ![position.getX(v), position.getY(v), position.getZ(v)].every(Number.isFinite)) throw new Error("Некорректные координаты или индекс сетки");
    }
    return { position, index, triangles: count / 3 };
  };
  const meshes = [validate(a), validate(b)];
  const copies: THREE.BufferGeometry[] = [];
  try {
    copies.push(a.clone(), b.clone());
    const bvhs = copies.map((g) => new MeshBVH(g));
    const vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const center = new THREE.Vector3();
    let max = 0, sum2 = 0, samples = 0;
    for (let direction = 0; direction < 2; direction++) {
      const { position, index, triangles } = meshes[direction];
      const count = Math.min(triangles, maxTriangles);
      for (let i = 0; i < count; i++) {
        const t = Math.floor((i + 0.5) * triangles / count);
        for (let k = 0; k < 3; k++) vertices[k].fromBufferAttribute(position, index ? index.getX(3 * t + k) : 3 * t + k);
        center.copy(vertices[0]).add(vertices[1]).add(vertices[2]).multiplyScalar(1 / 3);
        for (const point of [...vertices, center]) {
          const nearest = bvhs[1 - direction].closestPointToPoint(point);
          if (!nearest || !Number.isFinite(nearest.distance)) throw new Error("Не удалось измерить расстояние до поверхности");
          max = Math.max(max, nearest.distance);
          sum2 += nearest.distance ** 2;
          samples++;
        }
      }
    }
    return { max, rms: Math.sqrt(sum2 / samples), samples };
  } finally {
    for (const copy of copies) copy.dispose();
  }
}
