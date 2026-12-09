/* Наблюдатель относится к копии ремонта; промежуточные снимки не проверяют объём. */
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { repairGeometry as original, WELD_EPS } from "../topology";
import { repairGeometry as copy } from "../../../scripts/cage-guard-topology";
import { sameGeometryBuffers } from "../../../scripts/cage-guard-metrics";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
describe("снимки копии ремонта", () => {
  it("case 24: не меняют результат и совпадают с обычным ремонтом", () => {
    let raw: THREE.BufferGeometry | undefined;
    const params = { dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 0.54*2.75128 - 0.00001 };
    const t = sourceNormalTrial(wasm, registry.brg_cage, params, false, g => { raw = g.clone(); }, undefined, "hybrid"); t.geometry.dispose();
    expect(raw).toBeDefined(); const input = raw!, stages: string[] = [];
    const a = original(input), b = copy(input), c = copy(input, WELD_EPS, undefined, 0, undefined, (stage, g, sources) => {
      stages.push(stage);
      if (stage === "initial-weld") {
        expect(sources).toBeDefined(); expect(sources!.length).toBe(g.getIndex()!.count / 3);
        expect(sources!.every((x, i) => x >= 0 && x < input.getAttribute("position").count / 3 && (i === 0 || x > sources![i-1]))).toBe(true);
        const src = input.getAttribute("position"), dst = g.getAttribute("position"), indices = g.getIndex()!;
        expect(sources!.every((face, i) => [0,1,2].every(k => {
          const a = 3*face+k, b = indices.getX(3*i+k);
          return Math.abs(src.getX(a)-dst.getX(b)) < WELD_EPS && Math.abs(src.getY(a)-dst.getY(b)) < WELD_EPS && Math.abs(src.getZ(a)-dst.getZ(b)) < WELD_EPS;
        }))).toBe(true);
      }
      // Изменение снимка не должно менять живые массивы копии ремонта.
      const p = g.getAttribute("position"); if (p.count) p.setX(0, p.getX(0) + 1);
      const idx = g.getIndex(); if (idx?.count) idx.setX(0, 0);
    });
    try {
      expect(stages).toEqual(["initial-weld", "short-edge-collapse", "remove-weld-twins", "edge-split", "fill-gaps-1", "cleanup", "fill-gaps-2", "close-cracks"]);
      expect(sameGeometryBuffers(a, b)).toBe(true); expect(sameGeometryBuffers(a, c)).toBe(true);
    } finally { for (const g of [a,b,c]) if (g !== input) g.dispose(); input.dispose(); }
  }, 30_000);
});
