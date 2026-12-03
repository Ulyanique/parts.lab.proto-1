import { validateCatalog } from "./validate";
import type { PartDef, Registry } from "../engine/types";

const mods = import.meta.glob("./*.json", { eager: true, import: "default" }) as Record<string, PartDef>;

export const registry: Registry = {};
for (const m of Object.values(mods)) registry[m.id] = m;

/** Названия категорий. Сами категории и порядок деталей выводятся из каталога:
 *  чтобы добавить деталь, достаточно положить JSON-файл в src/catalog. */
const CATEGORY_NAMES: Record<string, string> = {
  fasteners: "Крепёж",
  bearings: "Подшипники",
  seals: "Уплотнения",
  springs: "Пружины",
  components: "Компоненты подшипника",
};

/** Порядок деталей внутри категории; детали вне списка добавляются в конец */
const ORDER = [
  "iso4017", "iso4014", "iso4762", "iso4032", "iso7089", "din127", "iso2338",
  "brg_6000", "iso3290_ball", "brg_inner_ring", "brg_outer_ring", "brg_cage", "brg_seal",
  "iso3601_oring", "din2095_spring",
];

const known = ORDER.filter((id) => registry[id]);
const rest = Object.keys(registry).filter((id) => !known.includes(id)).sort();
export const PART_IDS = [...known, ...rest];

const used = new Set(Object.values(registry).map((p) => p.category));
const categoryIds = [...Object.keys(CATEGORY_NAMES).filter((c) => used.has(c)), ...[...used].filter((c) => !(c in CATEGORY_NAMES)).sort()];
export const CATEGORIES: { id: string; name: string }[] = categoryIds.map((id) => ({ id, name: CATEGORY_NAMES[id] ?? id }));

// В режиме разработки ошибки каталога сразу видны в консоли
if (import.meta.env.DEV) {
  for (const issue of validateCatalog(registry)) console.warn(`[каталог] ${issue.id}: ${issue.message}`);
}
