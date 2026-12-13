import { describe, expect, it } from "vitest";
import { faceChangeRejection } from "../../../scripts/cage-guard-criterion";

describe("экспериментальный критерий поворота грани", () => {
  const x = [1, 0, 0];
  const rotated = (degrees: number, scale = 1) => [Math.cos(degrees * Math.PI / 180) * scale, Math.sin(degrees * Math.PI / 180) * scale, 0];
  it("отклоняет переворот и строгое ограничение угла, сохраняя масштаб", () => {
    expect(faceChangeRejection(x, rotated(120))).toBe("flip");
    expect(faceChangeRejection(x, [0, 1, 0])).toBe("flip");
    expect(faceChangeRejection(x, rotated(45))).toBe(null);
    expect(faceChangeRejection(x, rotated(45, 1e-8), Math.cos(Math.PI / 6))).toBe("angle");
    expect(faceChangeRejection(x, rotated(20, 10), Math.cos(Math.PI / 6))).toBe(null);
  });
  it("не считает нулевую или неконечную грань определённой и проверяет порог", () => {
    expect(faceChangeRejection(x, [0, 0, 0])).toBe("undefined");
    expect(faceChangeRejection([NaN, 0, 0], x)).toBe("undefined");
    expect(() => faceChangeRejection(x, x, 1.1)).toThrow();
    expect(() => faceChangeRejection([1, 0], x)).toThrow();
  });
});
