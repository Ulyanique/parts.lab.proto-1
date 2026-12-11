/* Номинальная арифметика размеров каталога, не проверка сборки/столкновений. */
import fs from "node:fs";
import { resolveScope } from "../src/engine/build";
import { ev } from "../src/engine/expr";
import type { PartDef } from "../src/engine/types";
const bearing = JSON.parse(fs.readFileSync("src/catalog/brg_6000.json", "utf8")) as PartDef;
const cage = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const entry = bearing.assembly?.find(x => x.part === "brg_cage");
if (!entry?.params || !["dm", "Dw", "Z", "heightLimit"].every(k => k in entry.params!)) throw new Error("Нет параметров сепаратора сборки");
const entries = [];
for (const size of Object.keys(bearing.table ?? {})) for (const seal of ["none", "zz", "2rs"] as const) {
  const { scope: b } = resolveScope(bearing, { size, seal });
  const params = Object.fromEntries(["dm", "Dw", "Z", "heightLimit"].map(k => [k, Number(ev(entry.params![k], b))])) as { dm: number; Dw: number; Z: number; heightLimit: number };
  const limit = params.heightLimit;
  const { scope: c } = resolveScope(cage, params);
  entries.push({ size, seal, params, zs: Number(b.zs), ztop: Number(c.ztop), idealCrossSectionRiskLevel: Math.sqrt(0.54**2 - 0.13**2) * params.Dw, aboveLimit: Number(c.ztop) > limit + 1e-12, limitOverDw: limit / params.Dw, topOverDw: Number(c.ztop) / params.Dw, upperFaceMargin: seal === "none" ? null : Number(b.zs) - Number(c.ztop) });
}
console.log(JSON.stringify({ note: "Only nominal expression evaluation. The ideal cross-section comparison is a heuristic, not an intersection or fit check.", entries }, null, 2));
