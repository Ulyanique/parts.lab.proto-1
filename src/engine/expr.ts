/**
 * Минимальный вычислитель выражений для JSON-каталога.
 *
 * Раньше выражения компилировались через `new Function` + `with`, то есть
 * каталог мог выполнить произвольный JS в странице. Теперь это собственный
 * разборщик: поддерживается подмножество JS (числа, строки, идентификаторы,
 * вызовы, поля и индексы, унарные/бинарные/логические операции, тернарный
 * оператор, массивы). Переменные берутся из scope, математические функции —
 * из MATH. Неизвестная переменная — ошибка, а не обращение к глобальному
 * объекту.
 */
export type Scope = Record<string, any>;
type Fn = (s: Scope) => any;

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

/** Имена, доступные в выражениях помимо scope и MATH */
const GLOBALS: Record<string, any> = { NaN, Infinity, undefined, Math, isFinite, parseFloat, parseInt, Number, String, Boolean, Array };

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function lookup(s: Scope, name: string): any {
  if (hasOwn(s, name)) return s[name];
  if (hasOwn(MATH, name)) return MATH[name];
  if (hasOwn(GLOBALS, name)) return GLOBALS[name];
  throw new ReferenceError(`переменная «${name}» не определена`);
}

export function makeScope(vars: Scope = {}): Scope {
  const s = Object.create(MATH);
  Object.assign(s, vars);
  return s;
}

/* ------------------------------------------------------------------ */
/* Лексер                                                               */
/* ------------------------------------------------------------------ */

type Tok =
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "tpl"; v: (string | Fn)[] }
  | { t: "id"; v: string }
  | { t: "op"; v: string }
  | { t: "eof"; v: "" };

const OPS = [
  ">>>", "===", "!==", "**", "<<", ">>", "<=", ">=", "==", "!=", "&&", "||", "??", "?.",
  "+", "-", "*", "/", "%", "<", ">", "!", "~", "&", "|", "^", "?", ":", "(", ")", "[", "]", ",", ".",
];
const NUM_RE = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const ID_RE = /^[A-Za-z_$][A-Za-z0-9_$]*/;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") { i++; continue; }
    if ((c >= "0" && c <= "9") || (c === "." && src[i + 1] >= "0" && src[i + 1] <= "9")) {
      const m = NUM_RE.exec(src.slice(i));
      if (!m) throw new SyntaxError(`некорректное число в позиции ${i}`);
      out.push({ t: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < n && src[j] !== c) {
        if (src[j] !== "\\") { s += src[j++]; continue; }
        const e = src[j + 1];
        if (e === "n") { s += "\n"; j += 2; }
        else if (e === "t") { s += "\t"; j += 2; }
        else if (e === "r") { s += "\r"; j += 2; }
        else if (e === "x") { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 4), 16)); j += 4; }
        else if (e === "u") { s += String.fromCharCode(parseInt(src.slice(j + 2, j + 6), 16)); j += 6; }
        else { s += e; j += 2; }
      }
      if (j >= n) throw new SyntaxError("незакрытая строка");
      out.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    if (c === "`") {
      // шаблонная строка: `текст ${выражение} текст`
      const parts: (string | Fn)[] = [];
      let j = i + 1;
      let s = "";
      const flush = () => { if (s) { parts.push(s); s = ""; } };
      while (j < n && src[j] !== "`") {
        if (src[j] === "\\") { s += src[j + 1] ?? ""; j += 2; continue; }
        if (src[j] === "$" && src[j + 1] === "{") {
          flush();
          let depth = 1;
          let k = j + 2;
          while (k < n && depth > 0) {
            const q = src[k];
            if (q === "'" || q === '"' || q === "`") {
              const quote = q;
              k++;
              while (k < n && src[k] !== quote) k += src[k] === "\\" ? 2 : 1;
            } else if (q === "{") depth++;
            else if (q === "}") depth--;
            k++;
          }
          if (depth > 0) throw new SyntaxError("незакрытая подстановка ${…}");
          parts.push(parse(src.slice(j + 2, k - 1)));
          j = k;
          continue;
        }
        s += src[j++];
      }
      if (j >= n) throw new SyntaxError("незакрытая шаблонная строка");
      flush();
      out.push({ t: "tpl", v: parts });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = ID_RE.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new SyntaxError(`недопустимый символ «${c}» в позиции ${i}`);
    out.push({ t: "op", v: op });
    i += op.length;
  }
  out.push({ t: "eof", v: "" });
  return out;
}

/* ------------------------------------------------------------------ */
/* Разбор в замыкания                                                  */
/* ------------------------------------------------------------------ */

/** Уровни бинарных операторов по возрастанию приоритета */
const LEVELS: string[][] = [
  ["||", "??"],
  ["&&"],
  ["|"],
  ["^"],
  ["&"],
  ["==", "!=", "===", "!=="],
  ["<", "<=", ">", ">=", "in", "instanceof"],
  ["<<", ">>", ">>>"],
  ["+", "-"],
  ["*", "/", "%"],
];

function combine(op: string, l: Fn, r: Fn): Fn {
  switch (op) {
    // логические — с коротким замыканием
    case "&&": return (s) => { const a = l(s); return a ? r(s) : a; };
    case "||": return (s) => { const a = l(s); return a ? a : r(s); };
    case "??": return (s) => { const a = l(s); return a ?? r(s); };
    case "==": return (s) => l(s) == r(s);
    case "!=": return (s) => l(s) != r(s);
    case "===": return (s) => l(s) === r(s);
    case "!==": return (s) => l(s) !== r(s);
    case "<": return (s) => l(s) < r(s);
    case "<=": return (s) => l(s) <= r(s);
    case ">": return (s) => l(s) > r(s);
    case ">=": return (s) => l(s) >= r(s);
    case "in": return (s) => l(s) in r(s);
    case "instanceof": return (s) => l(s) instanceof r(s);
    case "<<": return (s) => l(s) << r(s);
    case ">>": return (s) => l(s) >> r(s);
    case ">>>": return (s) => l(s) >>> r(s);
    case "+": return (s) => l(s) + r(s);
    case "-": return (s) => l(s) - r(s);
    case "*": return (s) => l(s) * r(s);
    case "/": return (s) => l(s) / r(s);
    case "%": return (s) => l(s) % r(s);
    case "&": return (s) => l(s) & r(s);
    case "|": return (s) => l(s) | r(s);
    case "^": return (s) => l(s) ^ r(s);
    case "**": return (s) => l(s) ** r(s);
    default: throw new SyntaxError(`неизвестный оператор «${op}»`);
  }
}

function parse(src: string): Fn {
  const toks = tokenize(src);
  let p = 0;
  const isOp = (v: string) => toks[p].t === "op" && toks[p].v === v;
  const isKw = (v: string) => toks[p].t === "id" && toks[p].v === v;
  const eat = (v: string) => {
    if (!isOp(v)) throw new SyntaxError(`ожидалось «${v}»${toks[p].t === "eof" ? " (конец выражения)" : `, встречено «${toks[p].v}»`}`);
    p++;
  };
  const tryEat = (v: string) => {
    if (!isOp(v)) return false;
    p++;
    return true;
  };

  const primary = (): Fn => {
    const t = toks[p++];
    if (t.t === "num" || t.t === "str") {
      const v = t.v;
      return () => v;
    }
    if (t.t === "tpl") {
      const parts = t.v;
      return (s) => parts.map((p) => (typeof p === "string" ? p : p(s))).join("");
    }
    if (t.t === "id") {
      if (t.v === "true") return () => true;
      if (t.v === "false") return () => false;
      if (t.v === "null") return () => null;
      if (t.v === "undefined") return () => undefined;
      return (s) => lookup(s, t.v);
    }
    if (t.t === "op" && t.v === "(") {
      const f = conditional();
      eat(")");
      return f;
    }
    if (t.t === "op" && t.v === "[") {
      const items: Fn[] = [];
      if (!isOp("]")) do items.push(conditional()); while (tryEat(","));
      eat("]");
      return (s) => items.map((f) => f(s));
    }
    throw new SyntaxError(t.t === "eof" ? "неожиданный конец выражения" : `неожиданный фрагмент «${t.v}»`);
  };

  /** поля, индексы и вызовы; объект и метод вычисляются один раз */
  const member = (): Fn => {
    let f = primary();
    let method: { obj: Fn; key: string | Fn; optional: boolean } | null = null;
    for (;;) {
      if (tryEat(".")) {
        const t = toks[p++];
        if (t.t !== "id") throw new SyntaxError("ожидалось имя поля");
        const key = t.v;
        const obj = f;
        f = (s) => { const o = obj(s); return o == null ? undefined : o[key]; };
        method = { obj, key, optional: false };
      } else if (tryEat("[")) {
        const k = conditional();
        eat("]");
        const obj = f;
        f = (s) => { const o = obj(s); return o == null ? undefined : o[k(s)]; };
        method = { obj, key: k, optional: false };
      } else if (tryEat("?.")) {
        if (tryEat("[")) {
          const k = conditional();
          eat("]");
          const obj = f;
          f = (s) => { const o = obj(s); return o == null ? undefined : o[k(s)]; };
          method = { obj, key: k, optional: true };
        } else {
          const t = toks[p++];
          if (t.t !== "id") throw new SyntaxError("ожидалось имя поля");
          const key = t.v;
          const obj = f;
          f = (s) => { const o = obj(s); return o == null ? undefined : o[key]; };
          method = { obj, key, optional: true };
        }
      } else if (isOp("(")) {
        p++;
        const args: Fn[] = [];
        if (!isOp(")")) do args.push(conditional()); while (tryEat(","));
        eat(")");
        const m = method;
        const callee = f;
        if (m) {
          f = (s) => {
            const o = m.obj(s);
            if (o == null && m.optional) return undefined;
            const fn = o[typeof m.key === "string" ? m.key : m.key(s)];
            if (typeof fn !== "function") throw new TypeError("выражение не является функцией");
            return fn.apply(o, args.map((a) => a(s)));
          };
        } else {
          f = (s) => {
            const fn = callee(s);
            if (typeof fn !== "function") throw new TypeError("выражение не является функцией");
            return fn(...args.map((a) => a(s)));
          };
        }
        method = null;
      } else break;
    }
    return f;
  };

  const unary = (): Fn => {
    if (isOp("!") || isOp("-") || isOp("+") || isOp("~")) {
      const op = toks[p++].v;
      const f = unary();
      return (s) => (op === "!" ? !f(s) : op === "-" ? -f(s) : op === "+" ? +f(s) : ~f(s));
    }
    if (isKw("typeof") || isKw("void")) {
      const kw = toks[p++].v;
      const f = unary();
      return (s) => (kw === "typeof" ? typeof f(s) : void f(s));
    }
    return member();
  };

  const binary = (level: number): Fn => {
    if (level >= LEVELS.length) {
      const left = unary();
      if (!tryEat("**")) return left;
      const right = binary(level); // правоассоциативно
      return combine("**", left, right);
    }
    let left = binary(level + 1);
    for (;;) {
      const t = toks[p];
      const name = t.t === "id" ? t.v : t.t === "op" ? t.v : "";
      if (!LEVELS[level].includes(name)) break;
      p++;
      left = combine(name, left, binary(level + 1));
    }
    return left;
  };

  const conditional = (): Fn => {
    const c = binary(0);
    if (!tryEat("?")) return c;
    const a = conditional();
    eat(":");
    const b = conditional();
    return (s) => (c(s) ? a(s) : b(s));
  };

  const f = conditional();
  if (toks[p].t !== "eof") throw new SyntaxError(`неожиданный фрагмент «${toks[p].v}»`);
  return f;
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

const cache = new Map<string, Fn>();

/** Компилирует выражение (с кэшем). Синтаксическая ошибка — исключение. */
export function compileExpr(e: string): Fn {
  let f = cache.get(e);
  if (!f) {
    try {
      f = parse(e);
    } catch (err) {
      throw new Error(`Синтаксическая ошибка в выражении «${e}»: ${(err as Error).message}`, { cause: err });
    }
    cache.set(e, f);
  }
  return f;
}

/** Сообщение о синтаксической ошибке или null, если выражение компилируется */
export function exprError(e: unknown): string | null {
  if (typeof e !== "string") return null;
  try {
    compileExpr(e);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

export function ev(e: any, scope: Scope): any {
  if (Array.isArray(e)) return e.map((x) => ev(x, scope));
  if (typeof e !== "string") return e;
  try {
    return compileExpr(e)(scope);
  } catch (err) {
    throw new Error(`Ошибка вычисления «${e}»: ${(err as Error).message}`, { cause: err });
  }
}

export const num = (e: any, scope: Scope, def = 0): number => {
  if (e === undefined || e === null) return def;
  const v = ev(e, scope);
  if (typeof v !== "number" || !isFinite(v)) throw new Error(`Выражение «${e}» не является числом (${v})`);
  return v;
};
