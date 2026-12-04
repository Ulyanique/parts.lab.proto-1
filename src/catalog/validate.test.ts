import { describe, expect, it } from "vitest";
import { registry } from "./index";
import { validateCatalog } from "./validate";

describe("validateCatalog", () => {
  it("каталог без ошибок", () => {
    expect(validateCatalog(registry)).toEqual([]);
  });

  it("находит неизвестный материал и ошибку в выражении", () => {
    const bad = {
      id: "x",
      category: "fasteners",
      title: "X",
      standards: [{ code: "ISO 1" }],
      params: [],
      bodies: [{ name: "b", material: "нет-такого", tree: { op: "box", size: ["1+", 1, 1] } }],
    };
    const issues = validateCatalog({ x: bad });
    expect(issues.some((i) => i.message.includes("неизвестный материал"))).toBe(true);
    expect(issues.some((i) => i.message.includes("size[0]"))).toBe(true);
  });

  it("находит неизвестную операцию и отсутствующий компонент", () => {
    const base = { category: "fasteners", title: "X", standards: [{ code: "ISO 1" }], params: [] };
    const a = { ...base, id: "a", bodies: [{ name: "b", material: "steel_plain", tree: { op: "lathe" } }], assembly: [{ name: "A", part: "нет" }] };
    const issues = validateCatalog({ a });
    expect(issues.some((i) => i.message.includes("неизвестная операция"))).toBe(true);
    expect(issues.some((i) => i.message.includes("не найден в каталоге"))).toBe(true);
  });

  it("требует значение по умолчанию для внутреннего параметра", () => {
    const def = { id: "x", category: "fasteners", title: "X", standards: [{ code: "ISO 1" }], params: [{ id: "h", label: "H", type: "number" as const, hidden: true }] };
    expect(validateCatalog({ x: def }).some((i) => i.message.includes("скрытому параметру нужен default"))).toBe(true);
  });

  it("находит цикл сборок", () => {
    const base = { category: "fasteners", title: "X", standards: [{ code: "ISO 1" }], params: [] };
    const a = { ...base, id: "a", assembly: [{ name: "A", part: "b" }] };
    const b = { ...base, id: "b", assembly: [{ name: "B", part: "a" }] };
    expect(validateCatalog({ a, b }).some((i) => i.message.includes("цикл"))).toBe(true);
  });
});
