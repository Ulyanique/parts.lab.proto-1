/** Дополнительные направленные точки; физическая допустимость ими не подтверждается. */
import fs from "node:fs";
import Module from "manifold-3d";
import { buildPart, defaultParams } from "../src/engine/build";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import { analyzeTopology } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const wasm = await Module(); wasm.setup();
const cases: { name: string; params: Record<string, number>; reject?: string }[] = [
  { name: "минимальный dm", params: { dm: 5, Dw: 1.5, Z: 5 } },
  { name: "максимальный dm", params: { dm: 300, Dw: 1.5, Z: 24 } },
  { name: "максимальный Dw", params: { dm: 300, Dw: 30, Z: 5 } },
  { name: "heightLimit 0", params: { heightLimit: 0 }, reject: "распалась на 8 компонентов" },
  { name: "heightLimit 1", params: { heightLimit: 1 }, reject: "распалась на 8 компонентов" },
  { name: "heightLimit максимум", params: { heightLimit: 1000 } },
  { name: "касание шариков", params: { dm: 40, Z: 8, Dw: 40 * Math.sin(Math.PI / 8) }, reject: "шарики соприкасаются" },
  { name: "пересечение шариков", params: { dm: 40, Z: 8, Dw: 40 * Math.sin(Math.PI / 8) + 0.001 }, reject: "шарики соприкасаются" },
  { name: "Z ниже", params: { Z: 4 }, reject: "Z должно" },
  { name: "Z дробное", params: { Z: 8.5 }, reject: "Z должно" },
  { name: "Z выше", params: { Z: 25 }, reject: "Z должно" },
  { name: "высота отрицательная", params: { heightLimit: -1 }, reject: "ограничение высоты" },
];
let discrepancies = 0;
for (const c of cases) {
  const params = { ...defaultParams(def), ...c.params };
  const outputs: string[] = [];
  for (const mode of ["current", "experimental"] as const) {
    try {
      const geometry = mode === "current" ? buildPart(def, params, { [def.id]: def }).bodies[0].geo : buildExperimentalCage(wasm, def, params);
      try {
        const topology = analyzeTopology(geometry);
        outputs.push(`${mode}: built ${JSON.stringify(topology)}`);
        if (c.reject || (mode === "experimental" && (topology.open || topology.multi || topology.degenerate || topology.twins))) discrepancies++;
      } finally { geometry.dispose(); }
    } catch (error) {
      const message = (error as Error).message;
      outputs.push(`${mode}: rejected ${message}`);
      if (!c.reject || !message.includes(c.reject)) discrepancies++;
    }
  }
  console.log(`${c.name}: ${outputs.join(" | ")}`);
}
console.log(`Случаев ${cases.length}, неожиданных исходов и дефектов топологии кандидата ${discrepancies}; физическая допустимость не подтверждена.`);
if (discrepancies) process.exitCode = 1;
