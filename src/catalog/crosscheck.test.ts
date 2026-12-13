import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadCatalog } from "../../scripts/crosscheck/catalog";
import { compareCatalogs } from "../../scripts/crosscheck/compare";

const dirs: string[] = [];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "parts-crosscheck-"));
  dirs.push(dir);
  return dir;
}
function json(dir: string, name: string, value: unknown) {
  writeFileSync(join(dir, name), JSON.stringify(value));
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("сверка каталогов", () => {
  it("сравнивает только общие числовые ячейки и показывает охват", () => {
    const a = fixture(), b = fixture();
    json(a, "part.json", { id: "part", params: [], table: { M3: { d: 3, k: 2, only: 1 }, M4: { d: 4 } } });
    json(b, "part.json", { id: "part", params: [], table: { M3: { d: 3, k: 2.5, other: 9 }, M5: { d: 5 } } });
    json(a, "a.json", { id: "a", params: [] });
    json(b, "b.json", { id: "b", params: [] });
    expect(compareCatalogs(loadCatalog(a), loadCatalog(b))).toEqual({
      common: ["part"], oursOnly: ["a"], theirsOnly: ["b"], comparedCells: 2,
      differences: [{ id: "part", row: "M3", column: "k", ours: 2, theirs: 2.5 }],
    });
  });
  it("поддерживает таблицы по ссылке, наследование и удаление строк", () => {
    const dir = fixture();
    mkdirSync(join(dir, "parts")); mkdirSync(join(dir, "tables"));
    json(join(dir, "tables"), "bolts.json", { id: "bolts", cols: ["d", "k"], rows: { M3: [3, 2], M4: [4, 3] } });
    json(join(dir, "parts"), "base.json", { id: "base", params: [], table: { ref: "bolts" }, standards: [{ code: "ISO 1" }] });
    json(join(dir, "parts"), "child.json", { id: "child", extends: "base", rows: { M3: { k: 2.5 } }, dropRows: ["M4"] });
    const parts = loadCatalog(dir);
    expect(parts.get("child")).toEqual({ id: "child", standards: ["ISO 1"], rows: { M3: { d: 3, k: 2.5 } } });
    expect(parts.get("base")?.rows.M4).toEqual({ d: 4, k: 3 });
  });
  it("поддерживает именованную таблицу и дополнения строк", () => {
    const dir = fixture();
    mkdirSync(join(dir, "parts"));
    json(dir, "tables.json", { metric: { M3: { d: 3, P: 0.5 } } });
    json(join(dir, "parts"), "part.json", { id: "part", params: [], table: "metric", rows: { M3: { k: 2 } } });
    expect(loadCatalog(dir).get("part")?.rows.M3).toEqual({ d: 3, P: 0.5, k: 2 });
  });
  it("не скрывает отсутствующую таблицу, циклы и пустой каталог", () => {
    const missing = fixture();
    json(missing, "p.json", { id: "p", params: [], table: "missing" });
    expect(() => loadCatalog(missing)).toThrow(/таблица missing не найдена/);
    const cycle = fixture();
    json(cycle, "a.json", { id: "a", extends: "b" });
    json(cycle, "b.json", { id: "b", extends: "a" });
    expect(() => loadCatalog(cycle)).toThrow(/Цикл наследования/);
    expect(() => loadCatalog(fixture())).toThrow(/детали не найдены/);
  });
});
