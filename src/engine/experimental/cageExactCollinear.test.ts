import { describe, expect, it } from "vitest";
import { collinearFloat32, float32Units } from "../../../scripts/cage-exact-collinear";

describe("точная коллинеарность Float32", () => {
  it("использует целые единицы минимального subnormal, включая знак и нормальные числа", () => {
    expect(float32Units(0)).toBe(0n); expect(float32Units(-0)).toBe(0n);
    expect(float32Units(2**-149)).toBe(1n); expect(float32Units(-(2**-149))).toBe(-1n);
    expect(float32Units(1)).toBe(1n << 149n); expect(float32Units(2**-126)).toBe(1n << 23n);
    expect(() => float32Units(0.1)).toThrow(); expect(() => float32Units(Infinity)).toThrow();
  });
  it("различает точный T-стык и сколь угодно близкую неточную точку", () => {
    expect(collinearFloat32([0,0,0], [2,2,2], [1,1,1])).toBe(true);
    expect(collinearFloat32([0,0,0], [2,2,2], [1,1,Math.fround(1+2**-23)])).toBe(false);
    expect(collinearFloat32([0,0,0], [1,0,0], [0.5,2**-149,0])).toBe(false);
    expect(collinearFloat32([1,1,1], [1,1,1], [1,1,1])).toBe(false);
  });
});
