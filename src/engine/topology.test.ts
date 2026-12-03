import * as THREE from "three";
import { ADDITION, Brush, Evaluator, SUBTRACTION } from "three-bvh-csg";
import { describe, expect, it } from "vitest";
import { lathe, pathToSegs, volumeOf } from "./mesh";
import { analyzeTopology, repairGeometry } from "./topology";

const evaluator = new Evaluator();
evaluator.useGroups = false;
evaluator.attributes = ["position", "normal"];

function csg(op: number, a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  const A = new Brush(a);
  const B = new Brush(b);
  A.updateMatrixWorld();
  B.updateMatrixWorld();
  return evaluator.evaluate(A, B, op).geometry as THREE.BufferGeometry;
}

const cyl = (r: number, z0: number, z1: number, seg = 64) =>
  lathe(pathToSegs([["M", 0, z0], ["L", r, z0], ["L", r, z1], ["L", 0, z1], ["Z"]]), seg);

/** Плоская фигура в плоскости z = 0 из треугольников [x, y][] */
function flat(tris: number[][][]) {
  const xyz = tris.flat(2).reduce<number[]>((acc, v, i) => {
    acc.push(v);
    if (i % 2) acc.push(0);
    return acc;
  }, []);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
  return g;
}

describe("аналитические тела", () => {
  it("цилиндр замкнут и манифолден", () => {
    const g = cyl(5, 0, 10);
    const r = analyzeTopology(g);
    expect(r.open).toBe(0);
    expect(r.multi).toBe(0);
    expect(r.tris).toBe(g.getIndex()!.count / 3);
  });
});

describe("repairGeometry", () => {
  it("вычитание со смещением: открытых рёбер нет, объём сохранён", () => {
    const raw = csg(SUBTRACTION, cyl(5, 0, 10), cyl(2, -1, 11).applyMatrix4(new THREE.Matrix4().makeTranslation(1, 0, 0)));
    expect(analyzeTopology(raw).open).toBeGreaterThan(0);
    const g = repairGeometry(raw);
    expect(analyzeTopology(g).open).toBe(0);
    expect(Math.abs(volumeOf(g) - volumeOf(raw))).toBeLessThan(1e-3);
  });

  it("объединение и вычитание соосных цилиндров", () => {
    const union = repairGeometry(csg(ADDITION, cyl(5, 0, 10), cyl(3, 5, 15)));
    expect(analyzeTopology(union).open).toBe(0);
    const ring = repairGeometry(csg(SUBTRACTION, cyl(5, 0, 10), cyl(3, -1, 11)));
    expect(analyzeTopology(ring).open).toBe(0);
    expect(Math.abs(volumeOf(ring) - Math.PI * (25 - 9) * 10)).toBeLessThan(1);
  });

  it("T-стык: вершина на ребре соседа", () => {
    // треугольник (0,0)-(2,0)-(0,2) и два треугольника по ту сторону диагонали,
    // у которых диагональ разделена точкой (1,1)
    const g = flat([
      [[0, 0], [2, 0], [0, 2]],
      [[2, 0], [2, 2], [1, 1]],
      [[1, 1], [2, 2], [0, 2]],
    ]);
    // 3 ребра на диагонали и 4 на внешнем контуре листа
    expect(analyzeTopology(g).open).toBe(7);
    const r = repairGeometry(g);
    expect(analyzeTopology(r).open).toBe(4); // остался только внешний контур
    // 5 вершин + отдельная вершина на ребре треугольника (у неё своя нормаль)
    expect(r.getAttribute("position").count).toBe(6);
  });

  it("широкая дыра не заделывается", () => {
    const g = flat([
      [[0, 0], [4, 0], [3, 1]], [[0, 0], [3, 1], [1, 1]],
      [[4, 0], [4, 4], [3, 3]], [[4, 0], [3, 3], [3, 1]],
      [[4, 4], [0, 4], [1, 3]], [[4, 4], [1, 3], [3, 3]],
      [[0, 4], [0, 0], [1, 1]], [[0, 4], [1, 1], [1, 3]],
    ]);
    expect(analyzeTopology(g).open).toBe(8); // внешний контур и контур дыры
    expect(analyzeTopology(repairGeometry(g)).open).toBe(8);
  });

  it("тонкая щель заделывается", () => {
    const g = flat([
      [[0, 0], [4, 0], [3, 1.99]], [[0, 0], [3, 1.99], [1, 1.99]],
      [[4, 0], [4, 4], [3, 2.01]], [[4, 0], [3, 2.01], [3, 1.99]],
      [[4, 4], [0, 4], [1, 2.01]], [[4, 4], [1, 2.01], [3, 2.01]],
      [[0, 4], [0, 0], [1, 1.99]], [[0, 4], [1, 1.99], [1, 2.01]],
    ]);
    expect(analyzeTopology(g).open).toBe(8);
    expect(analyzeTopology(repairGeometry(g)).open).toBe(4); // остался только внешний контур
  });

  it("«лепесток» на ребре удаляется", () => {
    // тетраэдр: ребро A–B разделено точкой M (в 3e-4 мм от ребра) на обеих гранях,
    // и поверх добавлен нулевой треугольник (M, A, B)
    const A = [0, 0, 0], B = [1, 0, 0], C = [0, 1, 0], D = [0, 0, 1], M = [0.5, 0, 3e-4];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([
      ...A, ...C, ...M, ...M, ...C, ...B, ...A, ...M, ...D, ...M, ...B, ...D, // грани A–C–B и A–B–D, разделённые точкой M
      ...M, ...A, ...B, // «лепесток»
      ...A, ...D, ...C, ...B, ...C, ...D, // остальные грани
    ], 3));
    const r0 = analyzeTopology(g);
    expect(r0.open).toBe(1); // ребро A → B «лепестка»
    expect(r0.multi).toBe(4); // рёбра M–A и M–B общие для трёх треугольников
    const r = analyzeTopology(repairGeometry(g));
    expect(r.open).toBe(0);
    expect(r.multi).toBe(0);
    expect(r.tris).toBe(6);
  });

  it("«двойники» и вырожденные треугольники удаляются", () => {
    const g = flat([
      [[0, 0], [1, 0], [0, 1]],
      [[1, 0], [0, 0], [0, 1]], // тот же треугольник, обратная ориентация
      [[0, 0], [1, 0], [1, 0]], // вырожденный
    ]);
    const r = analyzeTopology(g);
    expect(r.tris).toBe(0); // пара «двойников» удаляется целиком
    expect(r.twins).toBe(1);
    expect(r.degenerate).toBe(1);
    expect(r.open).toBe(0);
  });
});
