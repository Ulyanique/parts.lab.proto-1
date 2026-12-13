import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { inspectNormals, nearestOrientedTriangle } from "../../../scripts/repair-normal-diagnostics";
import { traceWeldTriangle } from "../../../scripts/trace-repair-weld";

function triangle(points: number[], normals = [0, 0, 1, 0, 0, 1, 0, 0, 1]) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geo;
}

describe("диагностика тонких граней", () => {
  it("отличает правильную, перевёрнутую и вырожденную грани", () => {
    const good = triangle([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const reversed = triangle([0, 0, 0, 0, 1, 0, 1, 0, 0]);
    const zero = triangle([0, 0, 0, 1, 0, 0, 0, 0, 0]);
    try {
      expect(inspectNormals(good).low).toHaveLength(0);
      expect(inspectNormals(reversed).low[0].dot).toBe(-1);
      expect(inspectNormals(zero).low[0].area).toBe(0);
      const nearest = nearestOrientedTriangle(good, [[0, 1, 0], [0, 0, 0], [1, 0, 0]]);
      expect(nearest.maxVertexDistance).toBe(0);
      expect(nearest.faceDotMeanNormal).toBe(1);
    } finally { good.dispose(); reversed.dispose(); zero.dispose(); }
  });
  it("реплика сварки сохраняет первое совпадение и отвергает неверный индекс", () => {
    const geo = triangle([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    try {
      expect(traceWeldTriangle(geo, 0).map(x => x.collapsedRepresentative)).toEqual([[0, 0, 0], [1, 0, 0], [0, 1, 0]]);
      expect(() => traceWeldTriangle(geo, 1)).toThrow();
    } finally { geo.dispose(); }
  });
});
