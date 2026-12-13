import { describe, expect, it } from "vitest";
import { fitDistance } from "./cameraFit";

describe("кадрирование модели", () => {
  it("учитывает узкий экран и не меняет расстояние на широком", () => {
    const tall = fitDistance(10, 26, 0.45), square = fitDistance(10, 26, 1), wide = fitDistance(10, 26, 2);
    expect(tall).toBeGreaterThan(square);
    expect(wide).toBeCloseTo(square, 9);
    const horizontalHalf = Math.atan(Math.tan(13 * Math.PI / 180) * 0.45);
    expect(10 / tall).toBeLessThan(Math.sin(horizontalHalf));
  });
});
