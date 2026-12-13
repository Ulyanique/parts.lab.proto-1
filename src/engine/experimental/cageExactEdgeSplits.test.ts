import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { repairGeometry, WELD_EPS, type ExactSplitStats } from "../../../scripts/cage-guard-topology";

describe("исследовательский фильтр T-стыков", () => {
  function run(offset: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 0.5,0,offset, 0.5,-1,0, 0.8,-1,0], 3));
    const stats: ExactSplitStats = { candidateVisits: 0, acceptedVisits: 0, rejectedVisits: 0 };
    const tris: Record<string, number> = {};
    const result = repairGeometry(g, WELD_EPS, undefined, 0, undefined, (stage, mesh) => { tris[stage] = mesh.getIndex()!.count/3; }, { exactSplitOnly: true, exactSplitStats: stats });
    if (result !== g) result.dispose(); g.dispose(); return { stats, tris };
  }
  it("сохраняет точное деление и отбрасывает точку вне прямой внутри допуска", () => {
    const exact = run(0), near = run(0.0001);
    expect(exact.stats.acceptedVisits).toBeGreaterThan(0);
    expect(exact.tris["edge-split"]).toBeGreaterThan(exact.tris["remove-weld-twins"]);
    expect(near.stats.rejectedVisits).toBeGreaterThan(0);
    expect(near.stats.acceptedVisits).toBe(0);
    expect(near.tris["edge-split"]).toBe(near.tris["remove-weld-twins"]);
  });
});
