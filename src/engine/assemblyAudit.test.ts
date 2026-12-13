import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { auditAssembly } from "./assemblyAudit";
import type { Body } from "./types";

function body(name: string, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0): Body {
  return { name, geo, matrix: new THREE.Matrix4().makeTranslation(x, y, z), material: "steel_plain", volume: 1, explode: [0, 0, 0] };
}

describe("приближённая диагностика сборки", () => {
  it("пропускает разнесённые тела, обнаруживает пересечение и контакт", () => {
    const g = new THREE.BoxGeometry(2, 2, 2);
    const before = Array.from(g.getIndex()!.array);
    expect(auditAssembly({ bodies: [body("a", g), body("b", g, 5)] })).toEqual([]);
    expect(auditAssembly({ bodies: [body("a", g), body("b", g, 1)] })[0]?.kind).toBe("surface");
    expect(auditAssembly({ bodies: [body("a", g), body("b", g, 2)] })[0]?.kind).toBe("surface");
    expect(Array.from(g.getIndex()!.array)).toEqual(before);
    g.dispose();
  });
  it("выявляет полностью вложенное тело", () => {
    const outer = new THREE.BoxGeometry(10, 10, 10), inner = new THREE.BoxGeometry(1, 1, 1);
    expect(auditAssembly({ bodies: [body("outer", outer), body("inner", inner)] })).toEqual([{ first: "outer", second: "inner", kind: "contained" }]);
    outer.dispose(); inner.dispose();
  });
  it("учитывает матрицы поворота и копии одной сетки", () => {
    const g = new THREE.BoxGeometry(4, 1, 1);
    const a = body("a", g), b = body("b", g, 0, 1.5);
    b.matrix.multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    expect(auditAssembly({ bodies: [a, b] })[0]?.kind).toBe("surface");
    g.dispose();
  });
});
