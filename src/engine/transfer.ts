import * as THREE from "three";
import type { Body, BuildResult, PartDef } from "./types";

/**
 * Результат сборки в виде, пригодном для передачи из Web Worker.
 * BufferGeometry нельзя клонировать через structured clone, поэтому из воркера
 * приходят типизированные массивы (с передачей буферов без копирования),
 * а здесь из них собирается обычный BuildResult.
 */

export interface SerializedGeometry {
  position: Float32Array;
  normal: Float32Array | null;
  index: Uint32Array | null;
}

export interface SerializedBody {
  name: string;
  material: string;
  volume: number;
  explode: [number, number, number];
  /** элементы матрицы 4×4 по столбцам */
  matrix: number[];
  /** индекс геометрии в массиве geos: тела сборки с одинаковой геометрией делят её */
  geo: number;
}

export interface SerializedResult {
  def: PartDef;
  params: Record<string, string | number>;
  designation: string;
  dims: BuildResult["dims"];
  bodies: SerializedBody[];
  geos: SerializedGeometry[];
  isAssembly: boolean;
  tris: number;
}

const copyF32 = (a: ArrayLike<number>): Float32Array => {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i];
  return out;
};

export function serializeResult(r: BuildResult): { data: SerializedResult; transfer: Transferable[] } {
  const geos: SerializedGeometry[] = [];
  const ids = new Map<THREE.BufferGeometry, number>();
  const transfer: Transferable[] = [];
  const bodies: SerializedBody[] = r.bodies.map((b) => {
    let id = ids.get(b.geo);
    if (id === undefined) {
      id = geos.length;
      ids.set(b.geo, id);
      const pos = b.geo.getAttribute("position");
      const nor = b.geo.getAttribute("normal");
      const idx = b.geo.getIndex();
      const position = copyF32(pos.array);
      const normal = nor ? copyF32(nor.array) : null;
      let index: Uint32Array | null = null;
      if (idx) {
        index = new Uint32Array(idx.count);
        for (let i = 0; i < idx.count; i++) index[i] = idx.getX(i);
      }
      geos.push({ position, normal, index });
      transfer.push(position.buffer, ...(normal ? [normal.buffer] : []), ...(index ? [index.buffer] : []));
    }
    return { name: b.name, material: b.material, volume: b.volume, explode: b.explode, matrix: b.matrix.toArray(), geo: id };
  });
  return {
    data: { def: r.def, params: r.params, designation: r.designation, dims: r.dims, bodies, geos, isAssembly: r.isAssembly, tris: r.tris },
    transfer,
  };
}

export function deserializeResult(s: SerializedResult): BuildResult {
  const geos = s.geos.map((g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(g.position, 3));
    if (g.normal) geo.setAttribute("normal", new THREE.BufferAttribute(g.normal, 3));
    if (g.index) geo.setIndex(new THREE.BufferAttribute(g.index, 1));
    return geo;
  });
  const bodies: Body[] = s.bodies.map((b) => ({
    name: b.name,
    material: b.material,
    volume: b.volume,
    explode: b.explode,
    geo: geos[b.geo],
    matrix: new THREE.Matrix4().fromArray(b.matrix),
  }));
  return { def: s.def, params: s.params, designation: s.designation, dims: s.dims, bodies, isAssembly: s.isAssembly, tris: s.tris };
}

/** Освобождает GPU-буферы геометрий результата (сами данные остаются в JS) */
export function disposeResult(r: BuildResult) {
  const seen = new Set<THREE.BufferGeometry>();
  for (const b of r.bodies) {
    if (seen.has(b.geo)) continue;
    seen.add(b.geo);
    b.geo.dispose();
  }
}
