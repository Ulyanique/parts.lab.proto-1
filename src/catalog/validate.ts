import { exprError } from "../engine/expr";
import { MAT_DATA } from "../engine/materialData";
import type { PartDef, Registry } from "../engine/types";

/**
 * Проверка каталога: структура детали, ссылки на материалы и компоненты,
 * синтаксис выражений. Вызывается в scripts/check.ts (CI) и в режиме разработки
 * при загрузке каталога — чтобы ошибка в новом JSON-файле была видна сразу,
 * а не как «NaN» в модели.
 */

export interface CatalogIssue {
  id: string;
  message: string;
}

const PARAM_TYPES = new Set(["table", "choice", "select", "number"]);
const TREE_OPS = new Set(["revolve", "cylinder", "sphere", "torus", "prism", "box", "thread", "helix", "helixRect", "union", "subtract", "intersect", "array"]);

const isNum = (v: unknown) => typeof v === "number" && isFinite(v);

function checkTree(node: any, path: string, out: string[]) {
  if (!node || typeof node !== "object") {
    out.push(`${path}: узел дерева должен быть объектом`);
    return;
  }
  if (!TREE_OPS.has(node.op)) {
    out.push(`${path}: неизвестная операция «${node.op}»`);
    return;
  }
  // выражения: всё, что может быть строкой-выражением
  const exprKeys = ["r", "z0", "z1", "seg", "lat", "sec", "sides", "af", "rot", "count", "start", "R", "wire", "rise", "perTurn", "b", "s", "turns", "major", "minor", "pitch", "majorFlat", "minorFlat", "nTheta"];
  for (const k of exprKeys) {
    const err = exprError(node[k]);
    if (err) out.push(`${path}.${k}: ${err}`);
  }
  for (const k of ["size", "t", "step", "pitch"]) {
    if (Array.isArray(node[k])) node[k].forEach((x: unknown, i: number) => {
      const err = exprError(x);
      if (err) out.push(`${path}.${k}[${i}]: ${err}`);
    });
  }
  if (node.op === "revolve") {
    if (!Array.isArray(node.path) || node.path.length < 3) out.push(`${path}.path: нужен замкнутый контур из команд M, L, A, Z`);
    else node.path.forEach((c: unknown, i: number) => {
      if (!Array.isArray(c) || typeof c[0] !== "string") out.push(`${path}.path[${i}]: команда должна быть массивом [операция, ...]`);
      else for (const x of c.slice(1)) {
        const err = exprError(x);
        if (err) out.push(`${path}.path[${i}]: ${err}`);
      }
    });
  }
  if (node.op === "box" && !Array.isArray(node.size)) out.push(`${path}.size: нужен массив [x, y, z]`);
  if (node.op === "union" || node.op === "subtract" || node.op === "intersect") {
    if (!Array.isArray(node.children) || !node.children.length) out.push(`${path}.children: нужен непустой массив операндов`);
    else node.children.forEach((c: unknown, i: number) => checkTree(c, `${path}.children[${i}]`, out));
  }
  if (node.op === "array") {
    if (!node.child) out.push(`${path}.child: нужен узел`);
    else checkTree(node.child, `${path}.child`, out);
  }
}

function checkMaterial(m: unknown, path: string, out: string[]) {
  if (typeof m !== "string" || !m) {
    out.push(`${path}: материал не задан`);
    return;
  }
  if (m.startsWith("=")) {
    const err = exprError(m.slice(1));
    if (err) out.push(`${path}: ${err}`);
  } else if (!MAT_DATA[m]) out.push(`${path}: неизвестный материал «${m}»`);
}

function checkPart(def: PartDef, reg: Registry): string[] {
  const out: string[] = [];
  if (!def.id || typeof def.id !== "string") out.push("id: не задан");
  if (!def.title) out.push("title: не задано");
  if (!def.category) out.push("category: не задана");
  if (!Array.isArray(def.standards) || !def.standards.length) out.push("standards: нужен хотя бы один стандарт");
  else def.standards.forEach((s, i) => {
    if (!s?.code) out.push(`standards[${i}].code: не задан`);
  });

  if (!Array.isArray(def.params)) out.push("params: нужен массив");
  else {
    const ids = new Set<string>();
    for (const p of def.params) {
      if (!p.id) { out.push("params: параметр без id"); continue; }
      if (ids.has(p.id)) out.push(`params.${p.id}: дубликат`);
      ids.add(p.id);
      if (!p.label) out.push(`params.${p.id}: не задан label`);
      if (p.hidden !== undefined && typeof p.hidden !== "boolean") out.push(`params.${p.id}: hidden должен быть boolean`);
      if (p.hidden && p.default === undefined) out.push(`params.${p.id}: скрытому параметру нужен default`);
      if (!PARAM_TYPES.has(p.type)) out.push(`params.${p.id}: неизвестный тип «${p.type}»`);
      if (p.type === "table" && !def.table) out.push(`params.${p.id}: тип table, но у детали нет table`);
      if ((p.type === "choice" || p.type === "select") && (!p.options || !p.options.length)) out.push(`params.${p.id}: нужны options`);
      if (p.type === "number") {
        if (typeof p.min === "number" && typeof p.max === "number" && p.min > p.max) out.push(`params.${p.id}: min > max`);
        if (p.default !== undefined && !isNum(Number(p.default))) out.push(`params.${p.id}: default не число`);
      }
      const err = exprError(p.filter);
      if (err) out.push(`params.${p.id}.filter: ${err}`);
    }
    if (def.tableParam && !def.params.some((p) => p.id === def.tableParam && p.type === "table")) out.push(`tableParam: «${def.tableParam}» не является параметром типа table`);
  }

  if (def.table) {
    for (const [row, cols] of Object.entries(def.table)) {
      for (const [k, v] of Object.entries(cols)) {
        if (!isNum(v)) out.push(`table.${row}.${k}: значение не число (${String(v)})`);
      }
    }
  }

  const mats = [...(def.material ? [def.material] : []), ...(def.materials ?? [])];
  for (const m of mats) {
    if (!MAT_DATA[m]) out.push(`materials: неизвестный материал «${m}»`);
  }

  for (const [k, e] of Object.entries(def.vars ?? {})) {
    const err = exprError(e);
    if (err) out.push(`vars.${k}: ${err}`);
  }
  const dErr = exprError(def.designation);
  if (dErr) out.push(`designation: ${dErr}`);
  for (const d of def.dims ?? []) {
    const err = exprError(d.v);
    if (err) out.push(`dims.${d.k}: ${err}`);
  }

  if (!def.bodies && !def.assembly) out.push("нужны bodies или assembly");
  for (const [i, b] of (def.bodies ?? []).entries()) {
    if (!b.name) out.push(`bodies[${i}].name: не задано`);
    checkMaterial(b.material, `bodies[${i}].material`, out);
    checkTree(b.tree, `bodies[${i}].tree`, out);
  }
  for (const [i, e] of (def.assembly ?? []).entries()) {
    if (!e.name) out.push(`assembly[${i}].name: не задано`);
    if (!reg[e.part]) out.push(`assembly[${i}].part: компонент «${e.part}» не найден в каталоге`);
    else if (e.part === def.id) out.push(`assembly[${i}].part: деталь ссылается сама на себя`);
    if (e.material) checkMaterial(e.material, `assembly[${i}].material`, out);
    for (const k of ["when", "t", "rot", "explode"] as const) {
      const v = e[k];
      if (Array.isArray(v)) v.forEach((x, j) => {
        const err = exprError(x);
        if (err) out.push(`assembly[${i}].${k}[${j}]: ${err}`);
      });
      else {
        const err = exprError(v);
        if (err) out.push(`assembly[${i}].${k}: ${err}`);
      }
    }
    for (const [k, x] of Object.entries(e.params ?? {})) {
      const err = exprError(x);
      if (err) out.push(`assembly[${i}].params.${k}: ${err}`);
    }
    if (e.array) {
      const err = exprError(e.array.count);
      if (err) out.push(`assembly[${i}].array.count: ${err}`);
    }
  }
  return out;
}

/** Циклические ссылки сборок: a → b → a */
function findCycles(reg: Registry): string[] {
  const out: string[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, stack: string[]) => {
    const st = state.get(id);
    if (st === 2) return;
    if (st === 1) {
      out.push(`цикл сборки: ${[...stack.slice(stack.indexOf(id)), id].join(" → ")}`);
      return;
    }
    state.set(id, 1);
    for (const e of reg[id].assembly ?? []) if (reg[e.part]) visit(e.part, [...stack, id]);
    state.set(id, 2);
  };
  for (const id of Object.keys(reg)) visit(id, []);
  return out;
}

export function validateCatalog(reg: Registry): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  for (const [id, def] of Object.entries(reg)) {
    if (def.id !== id) issues.push({ id, message: `ключ каталога «${id}» не совпадает с id «${def.id}»` });
    for (const message of checkPart(def, reg)) issues.push({ id, message });
  }
  for (const message of findCycles(reg)) issues.push({ id: "каталог", message });
  return issues;
}
