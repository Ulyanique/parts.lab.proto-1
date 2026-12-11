import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { sampleSurfaceDeviation } from "./surfaceDeviation";

function triangle(z: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, z, 1, 0, z, 0, 1, z], 3));
  geometry.setIndex([0, 1, 2]);
  return geometry;
}

describe("выборочная симметричная оценка поверхностей", () => {
  it("распознаёт одинаковые сетки и измеряет сдвиг параллельных треугольников", () => {
    const a = triangle(0), b = triangle(2);
    try {
      const identical = sampleSurfaceDeviation(a, a);
      expect(identical.samples).toBe(8);
      expect(identical.max).toBeLessThan(1e-12);
      expect(identical.rms).toBeLessThan(1e-12);
      const result = sampleSurfaceDeviation(a, b);
      expect(result.samples).toBe(8);
      expect(result.max).toBeCloseTo(2, 8);
      expect(result.rms).toBeCloseTo(2, 8);
      expect(Array.from(a.getIndex()!.array)).toEqual([0, 1, 2]);
      expect(Array.from(b.getIndex()!.array)).toEqual([0, 1, 2]);
    } finally { a.dispose(); b.dispose(); }
  });
  it("проверяет обе стороны, включая лишний удалённый треугольник", () => {
    const a = triangle(0), b = new THREE.BufferGeometry();
    b.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 5, 1, 0, 5, 0, 1, 5], 3));
    try {
      const ab = sampleSurfaceDeviation(a, b), ba = sampleSurfaceDeviation(b, a);
      expect(ab.samples).toBe(12);
      expect(ab.max).toBeCloseTo(5, 8);
      expect(ba.max).toBeCloseTo(ab.max, 8);
      expect(ba.rms).toBeCloseTo(ab.rms, 8);
    } finally { a.dispose(); b.dispose(); }
  });
  it("отклоняет пустую или некорректную сетку и размер выборки", () => {
    const a = triangle(0), empty = new THREE.BufferGeometry();
    try {
      expect(() => sampleSurfaceDeviation(a, empty)).toThrow("непустая");
      expect(() => sampleSurfaceDeviation(a, a, 0)).toThrow("положительное");
      a.getAttribute("position").setX(0, NaN);
      expect(() => sampleSurfaceDeviation(a, a)).toThrow("Некорректные");
    } finally { a.dispose(); empty.dispose(); }
  });
});
