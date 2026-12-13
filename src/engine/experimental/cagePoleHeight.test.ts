/* Документирует чувствительность диагностической сетки, не пригодность для производства. */
import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { guardMetrics } from "../../../scripts/cage-guard-metrics";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
const params = { dm: 35.2163, Dw: 2.75128, Z: 18 };
describe("исследование высоты вокруг полюса кармана", () => {
  it.each([
    [-0.00001, 8, 14],
    [0, 0, 0],
    [0.00001, 0, 0],
  ])("delta %s: component guard сам по себе не проверяет топологию", (delta, open, multi) => {
    const t = sourceNormalTrial(wasm, registry.brg_cage, { ...params, heightLimit: 0.54 * params.Dw + delta }, false, undefined, undefined, "hybrid");
    try {
      const m = guardMetrics(t.geometry);
      expect(m.components).toBe(1);
      expect(m.exact.openDirectedEdges).toBe(open);
      expect(m.exact.multiDirectedEdges).toBe(multi);
    } finally { t.geometry.dispose(); }
  }, 30_000);
});
