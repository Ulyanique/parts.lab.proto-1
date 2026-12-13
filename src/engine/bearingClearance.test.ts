import { describe, expect, it } from "vitest";
import { registry } from "../catalog";
import { auditAssembly } from "./assemblyAudit";
import { buildPart, defaultParams, resolveScope } from "./build";
import { normalizeParams, publicParams } from "./params";
import { analyzeTopology } from "./topology";

const def = registry.brg_6000;
describe("приближённые зазоры подшипника", () => {
  it.each(["6000", "6200", "6300"])("%s: нет обнаруженных контактов сеток с защитой", (size) => {
    for (const seal of ["zz", "2rs"]) {
      const params = normalizeParams(def, { ...defaultParams(def), size, seal });
      const result = buildPart(def, params, registry);
      expect(auditAssembly(result), `${size} ${seal}`).toEqual([]);
      const cage = result.bodies.find((b) => b.name === "Сепаратор")!;
      expect(analyzeTopology(cage.geo).open).toBe(0);
      for (const geo of new Set(result.bodies.map((b) => b.geo))) geo.dispose();
    }
  }, 60_000);
  it("ограничивает сепаратор только при недостатке места", () => {
    const cage = registry.brg_cage;
    const defaults = defaultParams(cage);
    const open = resolveScope(cage, defaults).scope;
    const limited = resolveScope(cage, { ...defaults, heightLimit: 4 }).scope;
    expect(Number(open.ztop)).toBeCloseTo(0.58 * Number(open.Dw), 9);
    expect(Number(limited.ztop)).toBe(4);
    expect(publicParams(cage, { ...defaults, heightLimit: 4 })).not.toHaveProperty("heightLimit");
    expect(publicParams(cage, { ...defaults, heightLimit: 4 }).Dw).toBe(defaults.Dw);
  });
});
