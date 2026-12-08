/* Этот тест документирует ограничения опытной формы, не production-модель. */
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { countMeshComponents } from "../meshConnectivity";
import { repairGeometry } from "../topology";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });

describe("изолированная кольцевая заготовка", () => {
  it("строит один компонент по умолчанию, но отличается от короны", () => {
    const crown = sourceNormalTrial(wasm, registry.brg_cage);
    const ring = sourceNormalTrial(wasm, registry.brg_cage, {}, false, undefined, undefined, "ring");
    try {
      expect(countMeshComponents(ring.geometry)).toBe(1);
      expect(ring.geometry.getIndex()!.count).not.toBe(crown.geometry.getIndex()!.count);
    } finally { crown.geometry.dispose(); ring.geometry.dispose(); }
  }, 30_000);
  it("случай 8 распадается на 21 компонент там, где корона остаётся единой", () => {
    const params = { dm: 202.9013, Dw: 26.91468, Z: 23, heightLimit: 1000 };
    const crown = sourceNormalTrial(wasm, registry.brg_cage, params);
    let raw: THREE.BufferGeometry | undefined;
    try {
      expect(countMeshComponents(crown.geometry)).toBe(1);
      expect(() => sourceNormalTrial(wasm, registry.brg_cage, params, false, g => { raw = g.clone(); }, undefined, "ring")).toThrow(/распалась/);
      expect(raw).toBeDefined();
      const input = raw!; const repaired = repairGeometry(input);
      try { expect(countMeshComponents(repaired)).toBe(21); } finally { if (repaired !== input) repaired.dispose(); input.dispose(); }
    } finally { crown.geometry.dispose(); }
  }, 30_000);
});
