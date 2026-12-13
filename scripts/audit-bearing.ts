/** Более долгий перебор; пустой отчёт не гарантирует отсутствие всех пересечений. */
import fs from "node:fs";
import path from "node:path";
import { auditAssembly } from "../src/engine/assemblyAudit";
import { buildPart, defaultParams } from "../src/engine/build";
import { normalizeParams } from "../src/engine/params";
import type { PartDef, Registry } from "../src/engine/types";

const registry: Registry = {};
for (const f of fs.readdirSync("src/catalog")) {
  if (!f.endsWith(".json")) continue;
  const def = JSON.parse(fs.readFileSync(path.join("src/catalog", f), "utf8")) as PartDef;
  registry[def.id] = def;
}
const def = registry.brg_6000;
let count = 0, flagged = 0;
for (const size of Object.keys(def.table!)) for (const seal of ["none", "zz", "2rs"]) {
  const params = normalizeParams(def, { ...defaultParams(def), size, seal });
  const result = buildPart(def, params, registry);
  try {
    const contacts = auditAssembly(result);
    count++;
    if (contacts.length) {
      flagged++;
      console.log(`${size} ${seal}: ${contacts.map((c) => `${c.first}/${c.second} (${c.kind})`).join(", ")}`);
    }
  } finally {
    for (const geo of new Set(result.bodies.map((b) => b.geo))) geo.dispose();
  }
}
console.log(`Проверено вариантов: ${count}; с обнаруженными контактами/вложенностью: ${flagged}.`);
console.log("Проверка приблизительная и не различает допустимое касание и проникновение; чистый отчёт не доказывает отсутствие пересечений и z-fighting.");
if (flagged) process.exitCode = 1;
