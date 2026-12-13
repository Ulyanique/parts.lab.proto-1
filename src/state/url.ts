import { defaultParams } from "../engine/build";
import type { PartDef, Registry } from "../engine/types";

/**
 * Состояние интерфейса в адресе страницы: #<деталь>?<параметры>.
 * В ссылку попадают только параметры, отличные от значений по умолчанию,
 * поэтому на деталь без изменений ссылка выглядит как #iso4017.
 */

export interface UrlState {
  partId: string;
  /** переопределённые параметры по деталям */
  store: Record<string, Record<string, string | number>>;
}

export function readUrl(hash: string, registry: Registry, fallback: string): UrlState {
  const [rawId, query] = hash.replace(/^#/, "").split("?");
  const id = registry[rawId] ? rawId : registry[fallback] ? fallback : Object.keys(registry)[0];
  const store: UrlState["store"] = {};
  if (query && registry[rawId]) {
    const sp = new URLSearchParams(query);
    const values: Record<string, string | number> = {};
    for (const p of registry[rawId].params) {
      if (p.hidden) continue;
      const v = sp.get(p.id);
      if (v === null || v === "") continue;
      values[p.id] = p.type === "choice" || p.type === "number" ? Number(v) : v;
    }
    const material = sp.get("material");
    if (material && registry[rawId].materials?.includes(material)) values.material = material;
    if (Object.keys(values).length) store[rawId] = values;
  }
  return { partId: id, store };
}

export function buildHash(def: PartDef, params: Record<string, string | number>): string {
  const defaults = defaultParams(def);
  const sp = new URLSearchParams();
  for (const p of def.params) {
    if (p.hidden) continue;
    const v = params[p.id];
    if (v !== undefined && v !== defaults[p.id]) sp.set(p.id, String(v));
  }
  if (params.material !== undefined && def.materials && params.material !== def.material && params.material !== def.materials[0]) {
    sp.set("material", String(params.material));
  }
  const query = sp.toString();
  return `#${def.id}${query ? `?${query}` : ""}`;
}
