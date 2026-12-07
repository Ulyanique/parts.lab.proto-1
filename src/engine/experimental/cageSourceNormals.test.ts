/* Исследовательский стенд не подключён к штатному или основному испытательному ядру. */
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";
import { analyzeTopology } from "../topology";
import { buildExperimentalCage } from "./cageManifold";
import { inspectNormals, nearestOrientedTriangle } from "../../../scripts/repair-normal-diagnostics";
import { traceWeldTriangle } from "../../../scripts/trace-repair-weld";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });

describe("отдельное исследование нормалей операндов", () => {
  it.each<Record<string, string | number>>([
    {},
    { dm: 18, Dw: 4.763, Z: 7 },
    { dm: 20, Dw: 6, Z: 6, heightLimit: 3.29 },
    { dm: 5, Dw: 1.5, Z: 5 },
  ])("сохраняет геометрию, швы и ориентацию %j", override => {
    const trial = sourceNormalTrial(wasm, registry.brg_cage, override);
    const baseline = buildExperimentalCage(wasm, registry.brg_cage, override);
    const expanded = trial.geometry.toNonIndexed(), original = baseline.toNonIndexed();
    try {
      expect(Array.from(expanded.getAttribute("position").array)).toEqual(Array.from(original.getAttribute("position").array));
      const topo = analyzeTopology(trial.geometry);
      expect(topo.open).toBe(0); expect(topo.multi).toBe(0); expect(topo.degenerate).toBe(0);
      expect(trial.runs.filter(r => r.kind === "pocket").length).toBeGreaterThan(0);
      expect(trial.runs.filter(r => r.kind === "pocket").every(r => r.backside)).toBe(true);
      expect(trial.runs.filter(r => r.kind !== "pocket").every(r => !r.backside)).toBe(true);
      const p = expanded.getAttribute("position"), n = expanded.getAttribute("normal");
      let tested = 0;
      for (let i = 0; i < p.count; i += 3) {
        const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
        const face = b.sub(a).cross(c.sub(a));
        if (face.lengthSq() < 1e-20) continue;
        face.normalize();
        // Усреднённая нормаль углов не должна смотреть сквозь грань, включая вычитания.
        const mean = new THREE.Vector3().fromBufferAttribute(n, i).add(new THREE.Vector3().fromBufferAttribute(n, i + 1)).add(new THREE.Vector3().fromBufferAttribute(n, i + 2)).normalize();
        expect(face.dot(mean)).toBeGreaterThan(0.9); tested++;
      }
      expect(tested).toBeGreaterThan(100);
    } finally { expanded.dispose(); original.dispose(); trial.geometry.dispose(); baseline.dispose(); }
  }, 30_000);
  it("фиксирует аномальные треугольники после ремонта, даже когда topology их не отвергает", () => {
    let raw: THREE.BufferGeometry | undefined;
    const trial = sourceNormalTrial(wasm, registry.brg_cage, { dm: 39.8782, Dw: 4.60822, Z: 20 }, true, mesh => { raw = mesh.clone(); });
    const g = trial.geometry.toNonIndexed();
    try {
      expect(trial.rawLowDot?.count).toBe(0);
      expect(analyzeTopology(trial.geometry).degenerate).toBe(0);
      const p = g.getAttribute("position"), n = g.getAttribute("normal"); let inverted = 0;
      for (let i = 0; i < p.count; i += 3) {
        const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
        const face = b.sub(a).cross(c.sub(a)).normalize();
        const mean = new THREE.Vector3().fromBufferAttribute(n, i).add(new THREE.Vector3().fromBufferAttribute(n, i + 1)).add(new THREE.Vector3().fromBufferAttribute(n, i + 2)).normalize();
        if (face.dot(mean) < -0.9) inverted++;
      }
      expect(inverted).toBeGreaterThan(0);
      expect(raw).toBeDefined();
      const first = inspectNormals(g).low[0];
      const matched = nearestOrientedTriangle(raw!, first.points);
      expect(matched.faceDotMeanNormal).toBeGreaterThan(0.99);
      const trace = traceWeldTriangle(raw!, matched.triangle);
      // Сопоставление эвристическое, но для этого конкретного случая реплика weld
      // предсказывает все выходные углы точно, с сохранением циклического порядка.
      expect([0, 1, 2].some(r => first.points.every((p, k) => p.every((v, j) => v === trace[(k + r) % 3].collapsedRepresentative[j])))).toBe(true);
      expect(trace.some(v => v.weldRepresentativeIndex !== v.collapsedRepresentativeIndex)).toBe(true);
    } finally { raw?.dispose(); g.dispose(); trial.geometry.dispose(); }
  }, 30_000);
  it("отклоняет некорректные параметры", () => {
    expect(() => sourceNormalTrial(wasm, registry.brg_cage, { dm: 5, Dw: 30, Z: 5 })).toThrow();
  });
});
