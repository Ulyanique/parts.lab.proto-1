import fs from "node:fs";
import path from "node:path";
import type { PartDef, Registry } from "../src/engine/types";

const registry: Registry = {};
for (const f of fs.readdirSync("src/catalog")) {
  if (!f.endsWith(".json")) continue;
  const def = JSON.parse(fs.readFileSync(path.join("src/catalog", f), "utf8")) as PartDef;
  registry[def.id] = def;
}
import { auditAssembly } from "../src/engine/assemblyAudit";
import { buildPart, defaultParams } from "../src/engine/build";
import { normalizeParams } from "../src/engine/params";

const id = process.argv[2] ?? "brg_6000";
const def = registry[id];
if (!def) throw new Error(`Нет детали ${id}`);
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const result = buildPart(def, normalizeParams(def, { ...defaultParams(def), ...over }), registry);
const pairs = auditAssembly(result);
console.log(`${result.designation}: ${result.bodies.length} тел; подозрительных пар: ${pairs.length}`);
for (const pair of pairs) console.log(`- ${pair.first} / ${pair.second}: ${pair.kind === "surface" ? "пересечение или касание поверхностей" : "возможная вложенность"}`);
console.log("Это приближённая проверка: допустимые касания не отделяются от пересечений; отрицательный результат не гарантирует отсутствие дефектов или z-fighting.");
