import { ev } from "./expr";
import { resolveScope } from "./build";
import type { ParamDef, PartDef } from "./types";

/** Параметры для внешних форматов, без внутренних параметров компонента. */
export function publicParams(def: PartDef, params: Record<string, string | number>): Record<string, string | number> {
  const hidden = new Set(def.params.filter((p) => p.hidden).map((p) => p.id));
  return Object.fromEntries(Object.entries(params).filter(([key]) => !hidden.has(key)));
}

export const optValue = (o: any) => (typeof o === "object" && o !== null ? o.v : o);
export const optLabel = (o: any) => (typeof o === "object" && o !== null ? o.label ?? String(o.v) : String(o));

/** Список допустимых значений параметра с учётом фильтра по таблице размеров */
export function paramOptions(def: PartDef, params: Record<string, string | number>, p: ParamDef): any[] {
  if (p.type === "table") return Object.keys(def.table ?? {});
  const opts = p.options ?? [];
  if (!p.filter) return opts;
  const { scope } = resolveScope(def, params);
  const ok = opts.filter((o) => {
    scope.v = optValue(o);
    return !!ev(p.filter!, scope);
  });
  return ok.length ? ok : opts;
}

export function normalizeParams(def: PartDef, params: Record<string, string | number>) {
  const out = { ...params };
  for (const p of def.params) {
    if (p.type === "choice" || p.type === "table" || p.type === "select") {
      const list = paramOptions(def, out, p).map(optValue);
      if (!list.includes(out[p.id])) {
        if (p.type === "choice") {
          const cur = Number(out[p.id]);
          out[p.id] = list.reduce((a, b) => (Math.abs(Number(b) - cur) < Math.abs(Number(a) - cur) ? b : a), list[0]);
        } else out[p.id] = list[0];
      }
    } else if (p.type === "number") {
      let v = Number(out[p.id]);
      if (!isFinite(v)) v = Number(p.default ?? 0);
      if (typeof p.min === "number") v = Math.max(p.min, v);
      if (typeof p.max === "number") v = Math.min(p.max, v);
      out[p.id] = v;
    }
  }
  return out;
}
