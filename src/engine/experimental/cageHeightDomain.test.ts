/* Регрессия экспериментального гибрида: связность не доказывает пригодности. */
import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { resolveScope } from "../build";
import { ev } from "../expr";
import { countMeshComponents } from "../meshConnectivity";
import { repairGeometry } from "../topology";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";
import type * as THREE from "three";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
describe("высота экспериментального сепаратора", () => {
  it("case 24: в отдельных пробах изменяется число компонент", () => {
    const base = { dm: 35.2163, Dw: 2.75128, Z: 18 };
    for (const [h, components] of [[0.52, 18], [0.523, 6], [0.524, 1], [0.54, 1]] as const) {
      let raw: THREE.BufferGeometry | undefined;
      try {
        const result = sourceNormalTrial(wasm, registry.brg_cage, { ...base, heightLimit: h*base.Dw }, false, g => { raw = g.clone(); }, undefined, "hybrid");
        try { expect(components).toBe(1); expect(countMeshComponents(result.geometry)).toBe(1); } finally { result.geometry.dispose(); }
      } catch (e) { if (!(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; expect(components).toBeGreaterThan(1); }
      expect(raw).toBeDefined();
      const input = raw!, fixed = repairGeometry(input);
      try { expect(countMeshComponents(fixed)).toBe(components); } finally { if (fixed !== input) fixed.dispose(); input.dispose(); }
    }
  }, 30_000);
  it("6300/2RS: каталог ограничивает верх до 3,77 мм", () => {
    const bearing = registry.brg_6000, entry = bearing.assembly!.find(x => x.part === "brg_cage")!;
    const { scope } = resolveScope(bearing, { size: "6300", seal: "2rs" });
    const params = Object.fromEntries(["dm", "Dw", "Z", "heightLimit"].map(k => [k, Number(ev(entry.params![k], scope))]));
    expect(params.Dw).toBe(7.144); expect(params.heightLimit).toBeCloseTo(3.77, 10);
    expect(Number(resolveScope(registry.brg_cage, params).scope.ztop)).toBeCloseTo(3.77, 10);
    expect(Number(scope.zs)).toBeCloseTo(3.79, 10);
    expect(0.54 * params.Dw).toBeGreaterThan(Number(scope.zs));
  });
});
