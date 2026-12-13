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
    let preSplit: THREE.BufferGeometry | undefined;
    const a = original(input), b = copy(input), baselineStudy = copy(input, WELD_EPS, undefined, 0, undefined, undefined, { shortEdgeScale: 1, splitSearchScale: 1 });
    expect(sameGeometryBuffers(a, baselineStudy)).toBe(true); baselineStudy.dispose();
    expect(() => copy(input, WELD_EPS, undefined, 0, undefined, undefined, { shortEdgeScale: -0.1 })).toThrow();
    expect(() => copy(input, WELD_EPS, undefined, 0, undefined, undefined, { splitSearchScale: Number.NaN })).toThrow();
    const c = copy(input, WELD_EPS, undefined, 0, undefined, (stage, g, sources, parents) => {
      stages.push(stage);
      if (sources) {
        expect(sources.length).toBe(g.getIndex()!.count / 3);
        expect(sources.every((x, i) => x >= 0 && x < input.getAttribute("position").count / 3 && (i === 0 || x > sources[i-1]))).toBe(true);
      }
      if (stage === "initial-weld") {
        expect(sources).toBeDefined();
        const src = input.getAttribute("position"), dst = g.getAttribute("position"), indices = g.getIndex()!;
        expect(sources!.every((face, i) => [0,1,2].every(k => {
          const a = 3*face+k, b = indices.getX(3*i+k);
          return Math.abs(src.getX(a)-dst.getX(b)) < WELD_EPS && Math.abs(src.getY(a)-dst.getY(b)) < WELD_EPS && Math.abs(src.getZ(a)-dst.getZ(b)) < WELD_EPS;
        }))).toBe(true);
      }
      if (stage === "remove-weld-twins") preSplit = g.clone();
      if (stage === "edge-split") {
        expect(preSplit).toBeDefined(); expect(parents).toBeDefined();
        const n = preSplit!.getIndex()!.count / 3;
        expect(parents!.length).toBe(g.getIndex()!.count / 3);
        expect(parents![0]).toBe(0); expect(parents!.at(-1)).toBe(n-1);
        expect(parents!.every((x, i) => x >= 0 && x < n && (i === 0 || (x >= parents![i-1] && x <= parents![i-1]+1)))).toBe(true);
        const before = preSplit!.getAttribute("position"), bi = preSplit!.getIndex()!, after = g.getAttribute("position"), ai = g.getIndex()!;
        expect(parents!.every((p, i) => (i > 0 && parents![i-1] === p) || (i+1 < parents!.length && parents![i+1] === p) || [0,1,2].every(k => {
          const x = bi.getX(3*p+k), y = ai.getX(3*i+k);
          return before.getX(x) === after.getX(y) && before.getY(x) === after.getY(y) && before.getZ(x) === after.getZ(y);
        }))).toBe(true);
        (parents as number[])[0] = -1; // Изменение внешней карты не влияет на расчёт.
      }
      // Изменение снимка не должно менять живые массивы копии ремонта.
      const p = g.getAttribute("position"); if (p.count) p.setX(0, p.getX(0) + 1);
      const idx = g.getIndex(); if (idx?.count) idx.setX(0, 0);
    });
    try {
      expect(stages).toEqual(["initial-weld", "short-edge-collapse", "remove-weld-twins", "edge-split", "fill-gaps-1", "cleanup", "fill-gaps-2", "close-cracks"]);
      expect(sameGeometryBuffers(a, b)).toBe(true); expect(sameGeometryBuffers(a, c)).toBe(true);
      const snapshots = new Map<string, number[]>();
      const z = copy(input, WELD_EPS, undefined, 0, undefined, (stage, g) => {
        if (!["initial-weld", "short-edge-collapse", "remove-weld-twins", "edge-split"].includes(stage)) return;
        const p = g.getAttribute("position"), idx = g.getIndex()!, expanded: number[] = [];
        for (let i = 0; i < idx.count; i++) { const v = idx.getX(i); expanded.push(p.getX(v), p.getY(v), p.getZ(v)); }
        snapshots.set(stage, expanded);
      }, { shortEdgeScale: 0, splitSearchScale: 0 });
      try {
        expect(snapshots.get("initial-weld")).toEqual(snapshots.get("short-edge-collapse"));
        expect(snapshots.get("remove-weld-twins")).toEqual(snapshots.get("edge-split"));
      } finally { if (z !== input) z.dispose(); }
    } finally { for (const g of [a,b,c]) if (g !== input) g.dispose(); preSplit?.dispose(); input.dispose(); }
  }, 30_000);
});
