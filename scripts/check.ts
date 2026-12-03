/**
 * Проверка каталога и геометрии: `npm run check [-- <id> [параметры JSON]]`.
 *
 * 1) структура каталога (src/catalog/validate.ts): типы параметров, ссылки на
 *    материалы и компоненты, синтаксис выражений, имя файла = id;
 * 2) сборка каждой детали с параметрами по умолчанию;
 * 3) замкнутость каждого тела: открытых рёбер должно быть 0, иначе STL
 *    не водонепроницаем и слайсеры считают тело открытым.
 *
 * Рёбра, общие более чем для двух треугольников (не-манифолдные), печатаются
 * для сведения: объём они не меняют, но некоторые CAD-системы их не любят.
 * Код возврата не нулевой, если есть ошибки каталога, сборки или открытые рёбра.
 */
import fs from "node:fs";
import path from "node:path";
import { buildPart, defaultParams } from "../src/engine/build";
import { normalizeParams } from "../src/engine/params";
import { analyzeTopology } from "../src/engine/topology";
import { validateCatalog } from "../src/catalog/validate";
import type { PartDef, Registry } from "../src/engine/types";
import { STLWriter } from "./stl";

const dir = path.resolve("src/catalog");
const reg: Registry = {};
let failed = false;
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith(".json")) continue;
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as PartDef;
  if (f !== `${j.id}.json`) {
    console.log(`✗ ${f}: имя файла должно совпадать с id (${j.id}.json)`);
    failed = true;
  }
  reg[j.id] = j;
}

const issues = validateCatalog(reg);
for (const i of issues) console.log(`✗ ${i.id}: ${i.message}`);
if (issues.length || failed) {
  console.log(`\nКаталог: ошибок ${issues.length}`);
  process.exit(1);
}
console.log(`Каталог: ${Object.keys(reg).length} деталей, ошибок нет\n`);

const only = process.argv[2];
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
let bodies = 0, openTotal = 0, multiTotal = 0;
for (const id of Object.keys(reg)) {
  if (only && only !== id) continue;
  const def = reg[id];
  const t0 = Date.now();
  try {
    const params = normalizeParams(def, { ...defaultParams(def), ...over });
    const r = buildPart(def, params, reg);
    const ms = Date.now() - t0;
    let vol = 0, open = 0, multi = 0, tris = 0;
    const seen = new Set<unknown>();
    for (const b of r.bodies) {
      vol += b.volume;
      if (seen.has(b.geo)) continue; // тела с общей геометрией проверяем один раз
      seen.add(b.geo);
      const t = analyzeTopology(b.geo);
      open += t.open;
      multi += t.multi;
      tris += t.tris;
    }
    bodies += r.bodies.length;
    openTotal += open;
    multiTotal += multi;
    const bad = !(vol > 0) || open > 0;
    if (bad) failed = true;
    console.log(
      `${bad ? "✗" : "✓"} ${id.padEnd(16)} ${`${ms} мс`.padEnd(9)} тел ${String(r.bodies.length).padEnd(3)} треуг. ${String(tris).padEnd(7)}` +
        ` объём ${vol.toFixed(1).padStart(9)} мм³  открытых рёбер ${open}  не-манифолдных ${multi}`
    );
    if (only) fs.writeFileSync(`/tmp/${id}.stl`, STLWriter(r.bodies));
  } catch (e) {
    failed = true;
    console.log(`✗ ${id} ОШИБКА ${(e as Error).stack}`);
  }
}
console.log(`\n${bodies} тел, открытых рёбер ${openTotal}, не-манифолдных ${multiTotal}`);
process.exit(failed ? 1 : 0);
