import type { PartDef, Registry } from "../engine/types";

const mods = import.meta.glob("./*.json", { eager: true, import: "default" }) as Record<string, PartDef>;

export const registry: Registry = {};
for (const m of Object.values(mods)) registry[m.id] = m;

export const CATEGORIES: { id: string; name: string }[] = [
  { id: "fasteners", name: "Крепёж" },
  { id: "bearings", name: "Подшипники" },
  { id: "seals", name: "Уплотнения" },
  { id: "springs", name: "Пружины" },
  { id: "components", name: "Компоненты подшипника" },
];

export const ORDER = ["iso4017", "iso4014", "iso4762", "iso4032", "iso7089", "din127", "iso2338", "brg_6000", "iso3290_ball", "brg_inner_ring", "brg_outer_ring", "brg_cage", "brg_seal", "iso3601_oring", "din2095_spring"];
