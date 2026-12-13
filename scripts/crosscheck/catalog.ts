import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** Нейтральное представление только для сравнения, не формат импорта моделей. */
type ObjectValue = Record<string, unknown>;
export type Rows = Record<string, Record<string, number>>;
export interface Part { id: string; standards: string[]; rows: Rows }
export type Catalog = Map<string, Part>;
const object = (value: unknown): value is ObjectValue => value !== null && typeof value === "object" && !Array.isArray(value);

function read(path: string): ObjectValue {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!object(value)) throw new Error(`${path}: ожидается объект`);
  return value;
}

function rows(value: unknown): Rows {
  if (!object(value)) return {};
  const result: Rows = {};
  for (const [key, row] of Object.entries(value)) {
    if (!object(row)) continue;
    result[key] = Object.fromEntries(Object.entries(row).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])));
  }
  return result;
}

function merge(base: Rows, extra: Rows): Rows {
  const result: Rows = { ...base };
  for (const [key, row] of Object.entries(extra)) result[key] = { ...result[key], ...row };
  return result;
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith(".json")).map((d) => join(dir, d.name)).sort();
}

/** Читает JSON-описания, именованные таблицы, ссылки и наследование соседних форматов. */
export function loadCatalog(dir: string): Catalog {
  const partsDir = existsSync(join(dir, "parts")) ? join(dir, "parts") : dir;
  const definitions = new Map<string, ObjectValue>();
  for (const file of files(partsDir)) {
    const def = read(file);
    if (typeof def.id !== "string" || !("params" in def || "bodies" in def || "assembly" in def || "extends" in def || "solids" in def || "components" in def)) continue;
    if (definitions.has(def.id)) throw new Error(`Повторный id ${def.id}: ${file}`);
    definitions.set(def.id, def);
  }
  if (!definitions.size) throw new Error(`${partsDir}: детали не найдены`);
  const tables = new Map<string, Rows>();
  const named = join(dir, "tables.json");
  if (existsSync(named)) for (const [id, value] of Object.entries(read(named))) tables.set(id, rows(value));
  const tableDir = join(dir, "tables");
  if (existsSync(tableDir)) for (const file of files(tableDir)) {
    const data = read(file);
    if (!Array.isArray(data.cols) || !data.cols.every((col) => typeof col === "string") || !object(data.rows)) continue;
    const cols = data.cols as string[];
    const converted: Rows = {};
    for (const [key, values] of Object.entries(data.rows)) {
      if (!Array.isArray(values)) throw new Error(`${file}: строка ${key} не массив`);
      converted[key] = Object.fromEntries(cols.flatMap((col, index) => typeof values[index] === "number" && Number.isFinite(values[index]) ? [[col, values[index]]] : []));
    }
    tables.set(typeof data.id === "string" ? data.id : basename(file, ".json"), converted);
  }
  const cache: Catalog = new Map();
  const resolve = (id: string, stack: string[]): Part => {
    const cached = cache.get(id);
    if (cached) return cached;
    if (stack.includes(id)) throw new Error(`Цикл наследования: ${[...stack, id].join(" → ")}`);
    const def = definitions.get(id);
    if (!def) throw new Error(`Не найден родитель ${id}`);
    const base = typeof def.extends === "string" ? resolve(def.extends, [...stack, id]) : undefined;
    let table: Rows;
    const ref = typeof def.table === "string" ? def.table : object(def.table) && typeof def.table.ref === "string" ? def.table.ref : undefined;
    if (ref) {
      const found = tables.get(ref);
      if (!found) throw new Error(`${id}: таблица ${ref} не найдена`);
      table = found;
    } else table = rows(def.table);
    table = merge(merge(base?.rows ?? {}, table), rows(def.rows));
    if (Array.isArray(def.dropRows)) for (const key of def.dropRows) if (typeof key === "string") delete table[key];
    const standards = Array.isArray(def.standards) ? def.standards.flatMap((s) => object(s) && typeof s.code === "string" ? [s.code] : []) :
      Array.isArray(def.designations) ? def.designations.filter((s): s is string => typeof s === "string") : [];
    const part = { id, standards: standards.length ? standards : base?.standards ?? [], rows: table };
    cache.set(id, part);
    return part;
  };
  for (const id of definitions.keys()) resolve(id, []);
  return cache;
}
