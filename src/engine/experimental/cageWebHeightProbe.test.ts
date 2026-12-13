/* Диагностическое изменение операнда, не production. */
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";
import { inspectNormals } from "../../../scripts/repair-normal-diagnostics";
import { adjustWebHeight, type WebHeightProbe } from "../../../scripts/cage-web-height-probe";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });

const levels = (g: THREE.BufferGeometry) => [...new Set(Array.from({ length: g.getAttribute("position").count }, (_, i) => g.getAttribute("position").getZ(i)))].sort((a, b) => a-b);

describe("контролируемое изменение высоты перемычки", () => {
  it.each(["baseline", "top-aligned", "bottom-up", "bottom-down"] as WebHeightProbe[])("%s меняет только запланированную плоскость", probe => {
    const g = new THREE.BoxGeometry(4, 6, 8); g.translate(0, 0, 1);
    const positions = g.getAttribute("position"), n = Array.from(g.getAttribute("normal").array), before = Array.from(positions.array);
    try {
      adjustWebHeight(g, 4.9999995, probe);
      const [lo, hi] = levels(g);
      expect(lo).toBe(probe === "bottom-up" ? Math.fround(-3 + 0.001) : probe === "bottom-down" ? Math.fround(-3 - 0.001) : -3);
      expect(hi).toBe(probe === "top-aligned" ? Math.fround(4.9999995) : 5);
      expect(Array.from(g.getAttribute("normal").array)).toEqual(n);
      for (let i = 0; i < positions.count; i++) { expect(positions.getX(i)).toBe(before[3*i]); expect(positions.getY(i)).toBe(before[3*i+1]); }
    } finally { g.dispose(); }
  });
  it("отклоняет меш с неподходящим числом z-плоскостей", () => {
    const g = new THREE.SphereGeometry(2, 16, 8);
    try { expect(() => adjustWebHeight(g, 2, "bottom-up")).toThrow(/две z-плоскости/); } finally { g.dispose(); }
  });
  it("case 40: малые изменения высоты не устраняют все low-dot грани", () => {
    const params = { dm: 258.0513, Dw: 10.08268, Z: 8, heightLimit: 1000 };
    for (const [probe, expected] of [["baseline", 29], ["top-aligned", 5], ["bottom-up", 24], ["bottom-down", 40]] as const) {
      const result = sourceNormalTrial(wasm, registry.brg_cage, params, false, undefined, undefined, "hybrid", undefined, probe);
      try { expect(inspectNormals(result.geometry).low.length).toBe(expected); } finally { result.geometry.dispose(); }
    }
  }, 30_000);
  it("case 24 остаётся распавшимся при любом из трёх изменений", () => {
    const params = { dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 1.40864 };
    for (const probe of ["top-aligned", "bottom-up", "bottom-down"] as const)
      expect(() => sourceNormalTrial(wasm, registry.brg_cage, params, false, undefined, undefined, "hybrid", undefined, probe)).toThrow(/распалась/);
  }, 30_000);
});
