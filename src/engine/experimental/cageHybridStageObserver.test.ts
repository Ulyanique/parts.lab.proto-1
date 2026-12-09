/* Наблюдатель исследовательской последовательности не включён в приложение. */
import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { registry } from "../../catalog";
import { sourceNormalTrial } from "../../../scripts/cage-source-normal-trial";
import { sameGeometryBuffers } from "../../../scripts/cage-guard-metrics";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });

describe("наблюдатель Boolean для эксперимента", () => {
  it("показывает промежуточные состояния и сохраняет результат case 40", () => {
    const params = { dm: 258.0513, Dw: 10.08268, Z: 8, heightLimit: 1000 };
    const plain = sourceNormalTrial(wasm, registry.brg_cage, params, false, undefined, undefined, "hybrid");
    const stages: string[] = [];
    const observed = sourceNormalTrial(wasm, registry.brg_cage, params, false, undefined, undefined, "hybrid", (name, mesh, origins) => {
      stages.push(name);
      expect(mesh.triVerts.length % 3).toBe(0);
      expect(mesh.runIndex.at(-1)).toBe(mesh.triVerts.length);
      for (const id of mesh.runOriginalID) expect(origins.has(id)).toBe(true);
    });
    try {
      expect(stages).toEqual(["base-ring", ...Array.from({ length: 8 }, (_, i) => `union-web-${i}`), ...Array.from({ length: 8 }, (_, i) => `subtract-pocket-${i}`)]);
      expect(sameGeometryBuffers(plain.geometry, observed.geometry)).toBe(true);
    } finally { plain.geometry.dispose(); observed.geometry.dispose(); }
  }, 30_000);
});
