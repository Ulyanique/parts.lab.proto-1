import { describe, expect, it } from "vitest";
import { ev, exprError, makeScope, num } from "./expr";

const s = makeScope({ d: 30, P: 3.5, seal: "2rs", size: "M30", row: { a: 2 }, arr: [1, 2, 3] });

describe("ev", () => {
  it("числа и арифметика с приоритетами JS", () => {
    expect(ev("1 + 2 * 3", s)).toBe(7);
    expect(ev("(1 + 2) * 3", s)).toBe(9);
    expect(ev("2 ** 3 ** 2", s)).toBe(512);
    expect(ev("-d / 2", s)).toBe(-15);
    expect(ev("10 % 3", s)).toBe(1);
    expect(ev("1e-3 + .5", s)).toBeCloseTo(0.501, 12);
  });

  it("переменные, поля и индексы", () => {
    expect(ev("d", s)).toBe(30);
    expect(ev("row.a", s)).toBe(2);
    expect(ev("arr[1]", s)).toBe(2);
    expect(ev("arr.length", s)).toBe(3);
  });

  it("математические функции", () => {
    expect(ev("clamp(0.04*d, 0.3, 0.5)", s)).toBe(0.5);
    expect(ev("tand(30)", s)).toBeCloseTo(Math.tan(Math.PI / 6), 12);
    expect(ev("max(1, 2, 3)", s)).toBe(3);
    expect(ev("sqrt(16) + abs(-2)", s)).toBe(6);
    expect(ev("PI > 3", s)).toBe(true);
  });

  it("сравнения, логика и тернарный оператор", () => {
    expect(ev("v >= lmin && v <= lmax", makeScope({ v: 30, lmin: 20, lmax: 40 }))).toBe(true);
    expect(ev("seal === 'zz'", s)).toBe(false);
    expect(ev("seal !== 'none'", s)).toBe(true);
    expect(ev("seal === 'zz' ? '-2Z' : (seal === '2rs' ? '-2RS' : '')", s)).toBe("-2RS");
    expect(ev("!0", s)).toBe(true);
  });

  it("короткое замыкание", () => {
    expect(ev("false && unknownVariable", s)).toBe(false);
    expect(ev("true || unknownVariable", s)).toBe(true);
    expect(ev("null ?? d", s)).toBe(30);
  });

  it("строки и шаблонные строки", () => {
    expect(ev("'din'", s)).toBe("din");
    expect(ev('"iso"', s)).toBe("iso");
    expect(ev("`${size}×${d}`", s)).toBe("M30×30");
  });

  it("массивы", () => {
    expect(ev("[1, d, 'x']", s)).toEqual([1, 30, "x"]);
    expect(ev([1, "d", [2]], s)).toEqual([1, 30, [2]]);
  });

  it("неизвестная переменная — ошибка, а не обращение к глобальному объекту", () => {
    expect(() => ev("nope + 1", s)).toThrow(/не определена/);
    expect(() => ev("window", s)).toThrow(/не определена/);
    expect(() => ev("globalThis", s)).toThrow(/не определена/);
    expect(() => ev("constructor", s)).toThrow(/не определена/);
    expect(() => ev("alert(1)", s)).toThrow(/не определена/);
  });

  it("синтаксические ошибки", () => {
    expect(exprError("1 +")).toBeTruthy();
    expect(exprError("'abc")).toBeTruthy();
    expect(exprError("d ? 1")).toBeTruthy();
    expect(exprError("`abc")).toBeTruthy();
    expect(exprError("d / 2")).toBeNull();
    expect(exprError(42)).toBeNull();
  });
});

describe("num", () => {
  it("число, значение по умолчанию, ошибка для нечисла", () => {
    expect(num("d/2", s)).toBe(15);
    expect(num(7, s)).toBe(7);
    expect(num(undefined, s, 3)).toBe(3);
    expect(() => num("'x'", s)).toThrow(/не является числом/);
  });
});
