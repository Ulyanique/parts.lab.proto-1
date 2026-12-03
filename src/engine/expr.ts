/**
 * Минимальный вычислитель выражений для JSON-каталога.
 * Выражение — обычное JS-выражение; переменные берутся из scope,
 * доступны математические функции (sin, cos, sqrt, min, max, ...).
 */
export type Scope = Record<string, any>;

const MATH: Record<string, any> = {
  PI: Math.PI,
  sin: (a: number) => Math.sin(a),
  cos: (a: number) => Math.cos(a),
  tan: (a: number) => Math.tan(a),
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  sqrt: Math.sqrt,
  abs: Math.abs,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  // тригонометрия в градусах
  sind: (a: number) => Math.sin((a * Math.PI) / 180),
  cosd: (a: number) => Math.cos((a * Math.PI) / 180),
  tand: (a: number) => Math.tan((a * Math.PI) / 180),
  rad: (a: number) => (a * Math.PI) / 180,
  deg: (a: number) => (a * 180) / Math.PI,
  clamp: (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)),
};

const cache = new Map<string, Function>();

export function makeScope(vars: Scope = {}): Scope {
  const s = Object.create(MATH);
  Object.assign(s, vars);
  return s;
}

export function ev(e: any, scope: Scope): any {
  if (Array.isArray(e)) return e.map((x) => ev(x, scope));
  if (typeof e !== "string") return e;
  let f = cache.get(e);
  if (!f) {
    try {
      // eslint-disable-next-line no-new-func
      f = new Function("__s", `with(__s){ return (${e}); }`);
    } catch (err) {
      throw new Error(`Синтаксическая ошибка в выражении «${e}»: ${(err as Error).message}`);
    }
    cache.set(e, f);
  }
  try {
    return f(scope);
  } catch (err) {
    throw new Error(`Ошибка вычисления «${e}»: ${(err as Error).message}`);
  }
}

export const num = (e: any, scope: Scope, def = 0): number => {
  if (e === undefined || e === null) return def;
  const v = ev(e, scope);
  if (typeof v !== "number" || !isFinite(v)) throw new Error(`Выражение «${e}» не является числом (${v})`);
  return v;
};
