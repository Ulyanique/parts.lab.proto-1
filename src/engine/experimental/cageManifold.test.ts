import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { buildPart, defaultParams } from "../build";
import { volumeOf } from "../mesh";
import { analyzeTopology, repairGeometry } from "../topology";
import { buildExperimentalCage } from "./cageManifold";
import { creaseNormals } from "./creaseNormals";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });

describe("экспериментальное ядро сепаратора", () => {
  it("сохраняет нормали жёстких рёбер коробки после ремонта", () => {
    const box = new THREE.BufferGeometry();
    box.setAttribute("position", new THREE.Float32BufferAttribute([-1,-1,-1, 1,-1,-1, 1,1,-1, -1,1,-1, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1], 3));
    box.setIndex([0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7]);
    const shaded = creaseNormals(box, Math.PI / 6), repaired = repairGeometry(shaded);
    const p = repaired.getAttribute("position"), n = repaired.getAttribute("normal"), idx = repaired.getIndex()!;
    let top = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const ids = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      if (!ids.every((v) => Math.abs(p.getZ(v) - 1) < 1e-6)) continue;
      for (const v of ids) { expect(n.getZ(v)).toBeGreaterThan(0.999); top++; }
    }
    expect(top).toBe(6);
    expect(analyzeTopology(repaired).open).toBe(0);
    box.dispose(); shaded.dispose(); repaired.dispose();
  });
  it("при угле ниже порога усредняет нормали разных поверхностей", () => {
    const angle = Math.PI / 9; // 20°: пересечение поверхностей может быть резким, несмотря на малый угол.
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -Math.cos(angle), -Math.sin(angle)], 3));
    mesh.setIndex([0, 1, 2, 1, 0, 3]);
    const shaded = creaseNormals(mesh, Math.PI / 6);
    const normal = shaded.getAttribute("normal");
    expect(normal.getY(0)).toBeCloseTo(-Math.sin(angle / 2), 6);
    expect(normal.getZ(0)).toBeCloseTo(Math.cos(angle / 2), 6);
    expect(normal.getZ(2)).toBeCloseTo(1, 6); // вершина только первой грани
    mesh.dispose(); shaded.dispose();
  });
  it.each<Record<string, string | number>>([
    {},
    { dm: 18, Dw: 4.763, Z: 7 },
    { dm: 20, Dw: 6, Z: 6, heightLimit: 3.29 },
    { dm: 22.5, Dw: 7.144, Z: 6, heightLimit: 3.77 },
    { dm: 80, Dw: 17.463, Z: 9 },
  ])("сетка и нормали при параметрах %j", (override) => {
    const def = registry.brg_cage, params = { ...defaultParams(def), ...override };
    const next = buildExperimentalCage(wasm, def, params);
    const legacy = buildPart(def, params, registry).bodies[0].geo;
    const report = analyzeTopology(next);
    expect(report.open).toBe(0); expect(report.multi).toBe(0); expect(report.degenerate).toBe(0);
    expect(volumeOf(next)).toBeCloseTo(volumeOf(legacy), 2);
    const normals = next.getAttribute("normal");
    for (let i = 0; i < normals.count; i++) {
      const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
      expect(length).toBeGreaterThan(0.99);
      expect(length).toBeLessThan(1.01);
    }
    next.dispose(); legacy.dispose();
  }, 30_000);
  it("не выдаёт сетку при недопустимом операнде с отрицательным радиусом профиля", () => {
    expect(() => buildExperimentalCage(wasm, registry.brg_cage, { dm: 5, Dw: 30, Z: 5 })).toThrow();
  });
  it("отклоняет распавшуюся сетку даже при допустимом расстоянии между шариками", () => {
    const dm = 40, Z = 24, Dw = dm * Math.sin(Math.PI / Z) * 0.999;
    expect(() => buildExperimentalCage(wasm, registry.brg_cage, { dm, Dw, Z })).toThrow("сетка распалась на 25 компонентов");
  }, 30_000);
  it("отклоняет неизвестную структуру дерева", () => {
    const def = structuredClone(registry.brg_cage);
    def.bodies![0].tree.children[0].children[1].start = "0";
    expect(() => buildExperimentalCage(wasm, def)).toThrow("Структура дерева");
  });
});
