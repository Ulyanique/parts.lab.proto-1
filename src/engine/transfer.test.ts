import { describe, expect, it } from "vitest";
import { registry } from "../catalog";
import { buildPart, defaultParams } from "./build";
import { normalizeParams } from "./params";
import { deserializeResult, disposeResult, serializeResult } from "./transfer";

describe("передача результата из воркера", () => {
  it("геометрия, матрицы и общие тела сохраняются", () => {
    const def = registry.brg_6000;
    const r = buildPart(def, normalizeParams(def, defaultParams(def)), registry);
    const { data, transfer } = serializeResult(r);
    const buffers = data.geos.reduce((n, g) => n + 1 + (g.normal ? 1 : 0) + (g.index ? 1 : 0), 0);
    expect(transfer.length).toBe(buffers);
    const back = deserializeResult(data);
    expect(back.bodies.length).toBe(r.bodies.length);
    expect(back.tris).toBe(r.tris);
    expect(back.designation).toBe(r.designation);
    expect(back.bodies[0].matrix.equals(r.bodies[0].matrix)).toBe(true);

    const a = r.bodies[0].geo;
    const b = back.bodies[0].geo;
    expect(b.getAttribute("position").count).toBe(a.getAttribute("position").count);
    expect(b.getAttribute("normal").count).toBe(a.getAttribute("normal").count);
    expect(b.getIndex()!.count).toBe(a.getIndex()!.count);
    expect(b.getAttribute("position").getX(0)).toBe(a.getAttribute("position").getX(0));

    // шарики сборки делят одну геометрию и после десериализации
    const i = r.bodies.findIndex((x) => x.name.startsWith("Шарик"));
    const j = r.bodies.findIndex((x, k) => k > i && x.geo === r.bodies[i].geo);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(j).toBeGreaterThan(i);
    expect(back.bodies[j].geo).toBe(back.bodies[i].geo);

    disposeResult(back);
  });
});
