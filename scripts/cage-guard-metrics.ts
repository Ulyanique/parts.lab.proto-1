/* Общие метрики исследовательских аудитов. Не проверяют пересечения и пригодность детали. */
import type * as THREE from "three";
import { analyzeTopology } from "../src/engine/topology";
import { countMeshComponents } from "../src/engine/meshConnectivity";
import { volumeOf } from "../src/engine/mesh";
import { inspectNormals } from "./repair-normal-diagnostics";

// Точное совпадение числовых координат без допуска: отдельное дополнение к topology.
export function exactEdges(g: THREE.BufferGeometry) {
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
export function guardMetrics(g: THREE.BufferGeometry) {
  const n = inspectNormals(g);
  return { triangles: n.triangleCount, lowDot: n.low.length, negativeDot: n.low.filter(t => t.dot < 0).length, minDot: n.minDot, topo: analyzeTopology(g), exact: exactEdges(g), components: countMeshComponents(g), signedVolume: volumeOf(g) };
}
export function sameGeometryBuffers(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  for (const attr of ["position", "normal"]) {
    const x = a.getAttribute(attr).array, y = b.getAttribute(attr).array;
    if (x.length !== y.length || x.some((v, i) => v !== y[i])) return false;
  }
  const x = a.getIndex()?.array, y = b.getIndex()?.array;
  return !!x && !!y && x.length === y.length && !x.some((v, i) => v !== y[i]);
}
