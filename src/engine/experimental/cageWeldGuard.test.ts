/* Исследование: копия ремонта и guard не применяются в production. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { WELD_EPS, repairGeometry, analyzeTopology } from "../topology";
import { countMeshComponents } from "../meshConnectivity";
import { repairGeometry as studyRepair, type GuardStats } from "../../../scripts/cage-guard-topology";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";
import { inspectNormals } from "../../../scripts/repair-normal-diagnostics";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
const params = { dm: 39.8782, Dw: 4.60822, Z: 20 };

describe("экспериментальная защита от переворота", () => {
  it("закрепляет версию исходного ремонта", () => {
    const sha = createHash("sha256").update(readFileSync("src/engine/topology.ts")).digest("hex");
    expect(sha).toBe("0fc3f7c64c0be91b84e0f678c1dccc98e2830c3aa9df911a13ba94fbf1d43f5c");
  });
  it("без guard копия совпадает с обычным ремонтом, guard отклоняет опасные схлопывания", () => {
    let raw: THREE.BufferGeometry | undefined;
    const trial = sourceNormalTrial(wasm, registry.brg_cage, params, false, g => { raw = g.clone(); });
    const input = raw!;
    const baseline = repairGeometry(input);
    const clone = studyRepair(input);
    const stats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 };
    const guarded = studyRepair(input, WELD_EPS, stats);
    try {
      expect(input).toBeDefined();
      for (const attr of ["position", "normal"]) expect(Array.from(clone.getAttribute(attr).array)).toEqual(Array.from(baseline.getAttribute(attr).array));
      expect(Array.from(clone.getIndex()!.array)).toEqual(Array.from(baseline.getIndex()!.array));
      expect(inspectNormals(baseline).low.length).toBe(4);
      expect(stats.rejectedFlip).toBe(4);
      expect(inspectNormals(guarded).low).toHaveLength(0);
      // Эту проверку анализатора сопровождает отчёт о его допусках: она не проверяет все виды дефектов.
      expect(analyzeTopology(guarded)).toMatchObject({ open: 0, multi: 0, degenerate: 0, twins: 0 });
      expect(countMeshComponents(guarded)).toBe(1);
    } finally { if (guarded !== input) guarded.dispose(); if (clone !== input) clone.dispose(); if (baseline !== input) baseline.dispose(); input.dispose(); trial.geometry.dispose(); }
  }, 30_000);
  it("строгий предел 30° на случае 12 оставляет грани, вырожденные по допуску анализа", () => {
    let raw: THREE.BufferGeometry | undefined;
    const trial = sourceNormalTrial(wasm, registry.brg_cage, { dm: 124.7073, Dw: 6.24058, Z: 11, heightLimit: 3.55067 }, false, g => { raw = g.clone(); });
    const input = raw!, stats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, rejectedAngle: 0, deletedTriangles: 0 };
    const guarded = studyRepair(input, WELD_EPS, stats, Math.sqrt(3) / 2);
    try {
      expect(stats.rejectedAngle).toBeGreaterThan(0);
      expect(inspectNormals(guarded).low).toHaveLength(0);
      expect(analyzeTopology(guarded)).toMatchObject({ open: 0, multi: 0, degenerate: 4 });
      expect(countMeshComponents(guarded)).toBe(1);
    } finally { if (guarded !== input) guarded.dispose(); input.dispose(); trial.geometry.dispose(); }
  }, 30_000);
  it("guard не допускает распавшуюся сетку при улучшении метрики нормалей", () => {
    const stats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 };
    expect(() => sourceNormalTrial(wasm, registry.brg_cage, { dm: 35.2163, Dw: 2.75128, Z: 18, heightLimit: 1.40864 }, false, undefined, g => studyRepair(g, WELD_EPS, stats))).toThrow(/распалась/);
    expect(stats.rejectedFlip).toBeGreaterThan(0);
  }, 30_000);
  it.each([
    [{ dm: 187.3267, Dw: 23.2886, Z: 6 }, 2],
    [{ dm: 258.0513, Dw: 10.08268, Z: 8 }, 22],
  ])("не исправляет аномалии, уже присутствующие в сырой сетке: %j", (override, expected) => {
    let raw: THREE.BufferGeometry | undefined;
    const trial = sourceNormalTrial(wasm, registry.brg_cage, override, false, g => { raw = g.clone(); });
    const input = raw!, stats: GuardStats = { proposed: 0, accepted: 0, rejectedFlip: 0, rejectedUndefined: 0, deletedTriangles: 0 };
    const guarded = studyRepair(input, WELD_EPS, stats);
    try {
      expect(stats.proposed).toBe(0);
      expect(inspectNormals(guarded).low).toHaveLength(expected);
      expect(Array.from(guarded.getAttribute("position").array)).toEqual(Array.from(trial.geometry.getAttribute("position").array));
    } finally { if (guarded !== input) guarded.dispose(); input.dispose(); trial.geometry.dispose(); }
  }, 30_000);
});
