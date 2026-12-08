/* Документируем результаты исследования, а не утверждаем пригодность формы. */
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { countMeshComponents } from "../meshConnectivity";
import { repairGeometry } from "../topology";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";
import { inspectNormals } from "../../../scripts/repair-normal-diagnostics";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
const make = (p: Record<string, number>, observe?: (g: THREE.BufferGeometry) => void) =>
  sourceNormalTrial(wasm, registry.brg_cage, p, false, observe, undefined, "hybrid");

describe("изолированная гибридная заготовка", () => {
  it("в случае 8 после ремонта имеет одну компоненту", () => {
    const result = make({ dm: 202.9013, Dw: 26.91468, Z: 23, heightLimit: 1000 });
    try { expect(countMeshComponents(result.geometry)).toBe(1); } finally { result.geometry.dispose(); }
  }, 30_000);
  it("не спасает связность при ограниченной высоте в случае 24", () => {
    let raw: THREE.BufferGeometry | undefined;
    expect(() => make({ dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 1.40864 }, g => { raw = g.clone(); })).toThrow(/распалась/);
    expect(raw).toBeDefined();
    const input = raw!; const fixed = repairGeometry(input);
    try { expect(countMeshComponents(fixed)).toBe(18); } finally { if (fixed !== input) fixed.dispose(); input.dispose(); }
  }, 30_000);
  it("не устраняет low-dot в случае 40", () => {
    const result = make({ dm: 258.0513, Dw: 10.08268, Z: 8, heightLimit: 1000 });
    try { expect(inspectNormals(result.geometry).low.length).toBe(29); } finally { result.geometry.dispose(); }
  }, 30_000);
});
