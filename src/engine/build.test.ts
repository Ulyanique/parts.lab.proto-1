import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { registry } from "../catalog";
import { buildPart, defaultParams, type BuildOptions } from "./build";
import { normalizeParams } from "./params";
import { computeStats } from "./stats";
import { analyzeTopology } from "./topology";
import type { BuildResult } from "./types";

const build = (id: string, over: Record<string, string | number> = {}) => {
  const def = registry[id];
  return buildPart(def, normalizeParams(def, { ...defaultParams(def), ...over }), registry);
};

describe("каталог", () => {
  it("применяет переданный построитель только к вложенному сепаратору и пересчитывает метрики", () => {
    const def = registry.brg_6000;
    const params = normalizeParams(def, { ...defaultParams(def), size: "6000", seal: "2rs" });
    const baseline = buildPart(def, params, registry);
    const replacement = new THREE.BoxGeometry(1, 1, 1);
    const cageBuilder = vi.fn<NonNullable<BuildOptions["cageBuilder"]>>(() => replacement);
    const candidate = buildPart(def, params, registry, 0, { cageBuilder });
    try {
      expect(cageBuilder).toHaveBeenCalledOnce();
      expect(cageBuilder.mock.calls[0][0].id).toBe("brg_cage");
      expect(cageBuilder.mock.calls[0][1]).toMatchObject({ dm: 18, Dw: 4.763, Z: 7 });
      const cage = candidate.bodies.find((b) => b.name === "Сепаратор")!;
      expect(cage.geo).toBe(replacement);
      expect(cage.volume).toBeCloseTo(1, 8);
      const previousCage = baseline.bodies.find((b) => b.name === "Сепаратор")!;
      expect(candidate.tris).toBe(baseline.tris - previousCage.geo.getIndex()!.count / 3 + 12);
      expect(computeStats(candidate).volume).toBeCloseTo(computeStats(baseline).volume - previousCage.volume + 1, 6);
      const others = (r: BuildResult) => r.bodies.filter((b) => b.name !== "Сепаратор").map((b) => [b.name, b.material, b.volume, b.matrix.toArray()]);
      expect(others(candidate)).toEqual(others(baseline));
    } finally {
      for (const geo of new Set([...candidate.bodies, ...baseline.bodies].map((body) => body.geo))) geo.dispose();
    }
  });

  it("все детали собираются, имеют объём и замкнуты", () => {
    for (const id of Object.keys(registry)) {
      const r = build(id);
      expect(r.bodies.length, id).toBeGreaterThan(0);
      for (const b of r.bodies) {
        expect(b.volume, `${id} / ${b.name}`).toBeGreaterThan(0);
        expect(analyzeTopology(b.geo).open, `${id} / ${b.name}`).toBe(0);
      }
    }
  });

  it("размеры, на которых оставались открытые рёбра, замкнуты", () => {
    // швы между телом вращения и резьбой, «лепестки» в сепараторе подшипника
    const variants: [string, Record<string, string | number>][] = [
      ["iso4014", { size: "M5", length: 40 }],
      ["iso4762", { size: "M8", length: 100 }],
      ["iso4017", { size: "M8", length: 16 }],
      ["iso4032", { size: "M4" }],
      ["brg_6000", { size: "6010" }],
    ];
    for (const [id, over] of variants) {
      const seen = new Set<unknown>();
      for (const b of build(id, over).bodies) {
        if (seen.has(b.geo)) continue;
        seen.add(b.geo);
        expect(analyzeTopology(b.geo).open, `${id} ${JSON.stringify(over)} / ${b.name}`).toBe(0);
      }
    }
  });

  it("плоская торцевая грань головки болта сохраняет нормали после CSG", () => {
    const g = build("iso4017", { size: "M3", length: 30 }).bodies[0].geo;
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), index = g.getIndex()!;
    const top = -registry.iso4017.table!.M3.k;
    let corners = 0;
    for (let i = 0; i < index.count; i += 3) {
      const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!ids.every((id) => Math.abs(p.getZ(id) - top) < 1e-5)) continue;
      for (const id of ids) {
        expect(n.getZ(id)).toBeLessThan(-0.999);
        corners++;
      }
    }
    expect(corners).toBeGreaterThan(0);
  });

  it("габариты шайбы ISO 7089 M3: 7 × 7 × 0,5 мм", () => {
    const s = computeStats(build("iso7089", { size: "M3" }));
    expect(s.size[0]).toBeCloseTo(7, 3);
    expect(s.size[1]).toBeCloseTo(7, 3);
    expect(s.size[2]).toBeCloseTo(0.5, 3);
  });

  it("габариты винта ISO 4762 M30×200: головка 45 мм", () => {
    // раньше прореживание вершин давало 44,904 мм
    const s = computeStats(build("iso4762", { size: "M30", length: 200 }));
    expect(s.size[0]).toBeCloseTo(45, 3);
    expect(s.size[1]).toBeCloseTo(45, 3);
  });

  it("длина болта ISO 4017 M8×30: k + 30 мм", () => {
    const k = registry.iso4017.table!.M8.k;
    const s = computeStats(build("iso4017", { size: "M8", length: 30 }));
    expect(s.size[2]).toBeCloseTo(k + 30, 3);
  });
});

describe("computeStats", () => {
  it("габариты повёрнутого бокса точны", () => {
    const g = new THREE.BoxGeometry(2, 4, 6);
    const r = {
      bodies: [{ name: "b", geo: g, matrix: new THREE.Matrix4().makeRotationZ(Math.PI / 4), material: "steel_plain", volume: 48, explode: [0, 0, 0] }],
      tris: 12,
    } as unknown as BuildResult;
    const s = computeStats(r);
    const w = (2 + 4) * Math.SQRT1_2;
    expect(s.size[0]).toBeCloseTo(w, 6);
    expect(s.size[1]).toBeCloseTo(w, 6);
    expect(s.size[2]).toBeCloseTo(6, 6);
    expect(s.mass).toBeCloseTo((48 * 7.85) / 1000, 6);
    expect(s.parts).toEqual([{ name: "b", count: 1, material: "steel_plain", mass: (48 * 7.85) / 1000 }]);
  });
});
