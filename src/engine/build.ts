import * as THREE from "three";
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from "three-bvh-csg";
import { ev, makeScope, num, Scope } from "./expr";
import { validateCageParameters } from "./cageParameters";
import { countMeshComponents } from "./meshConnectivity";
import { MB, box, helixCircle, helixRect, lathe, pathToSegs, prism, sphereSegs, threadRod, torus, triCount, volumeOf } from "./mesh";
import { repairGeometry } from "./topology";
import type { AsmEntry, Body, BuildResult, PartDef, Registry } from "./types";

/* ------------------------------------------------------------------ */
/* CSG                                                                 */
/* ------------------------------------------------------------------ */

const evaluator = new Evaluator();
evaluator.useGroups = false;
evaluator.attributes = ["position", "normal"];

/** Признак: при построении текущего тела применялся CSG (его результат нужно «чинить») */
let csgUsed = false;

function csg(op: number, a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  csgUsed = true;
  const A = new Brush(a);
  const B = new Brush(b);
  A.updateMatrixWorld();
  B.updateMatrixWorld();
  const r = evaluator.evaluate(A, B, op);
  const g = r.geometry as THREE.BufferGeometry;
  // убираем лишние атрибуты
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  return g;
}

const fold = (op: number, list: THREE.BufferGeometry[]) => list.reduce((acc, g) => csg(op, acc, g));
/** Список геометрий → одно тело. union возвращает список, чтобы не сворачивать CSG без нужды,
 *  но там, где нужен именно один операнд, список обязан быть слит: иначе пересекающиеся
 *  части дают двойной объём и вложенные оболочки. */
const merge = (list: THREE.BufferGeometry[]) => (list.length === 1 ? list[0] : fold(ADDITION, list));

/* ------------------------------------------------------------------ */
/* Дерево операций                                                     */
/* ------------------------------------------------------------------ */

function applyXform(g: THREE.BufferGeometry, node: any, scope: Scope) {
  if (node.rot) {
    const r = ev(node.rot, scope) as number[];
    const e = new THREE.Euler((r[0] * Math.PI) / 180, (r[1] * Math.PI) / 180, (r[2] * Math.PI) / 180, "XYZ");
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e));
  }
  if (node.t) {
    const t = ev(node.t, scope) as number[];
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(t[0], t[1], t[2]));
  }
  return g;
}

const active = (list: any[], scope: Scope) => list.filter((c) => c.when === undefined || !!ev(c.when, scope));

/** Возвращает список геометрий (объединение), чтобы не сворачивать CSG без нужды */
function evalNode(node: any, scope: Scope): THREE.BufferGeometry[] {
  const n = (k: string, d?: number) => num(node[k], scope, d);
  let out: THREE.BufferGeometry[];
  switch (node.op) {
    case "revolve": {
      const path = (node.path as any[][]).map((c) => [c[0], ...c.slice(1).map((x: any) => ev(x, scope))]);
      out = [lathe(pathToSegs(path), n("seg", 96))];
      break;
    }
    case "cylinder": {
      const r = n("r"), z0 = n("z0"), z1 = n("z1");
      out = [lathe(pathToSegs([["M", 0, z0], ["L", r, z0], ["L", r, z1], ["L", 0, z1], ["Z"]]), n("seg", 96))];
      break;
    }
    case "sphere":
      out = [lathe(sphereSegs(n("r"), n("lat", 32)), n("seg", 64))];
      break;
    case "torus":
      out = [torus(n("R"), n("r"), n("seg", 96), n("sec", 32))];
      break;
    case "prism":
      out = [prism(n("sides", 6), n("af"), n("z0"), n("z1"), n("rot", 0))];
      break;
    case "box": {
      const s = ev(node.size, scope) as number[];
      out = [box(s[0], s[1], s[2])];
      break;
    }
    case "thread":
      out = [
        threadRod({
          major: n("major"), minor: n("minor"), pitch: n("pitch"), z0: n("z0"), z1: n("z1"),
          majorFlat: n("majorFlat", 0.125), minorFlat: n("minorFlat", 0.25), nTheta: n("nTheta", 64),
        }),
      ];
      break;
    case "helix":
      out = [
        helixCircle({
          R: n("R"), wire: n("wire"), pitch: ev(node.pitch, scope), rise: node.rise !== undefined ? n("rise") : undefined,
          z0: n("z0", 0), perTurn: n("perTurn", 48),
        }),
      ];
      break;
    case "helixRect":
      out = [helixRect({ R: n("R"), b: n("b"), s: n("s"), turns: n("turns"), rise: n("rise"), perTurn: n("perTurn", 72) })];
      break;
    case "union":
    case "subtract":
    case "intersect": {
      const kids = active(node.children, scope).map((c: any) => evalNode(c, scope));
      if (!kids.length) throw new Error(`${node.op}: нет операндов`);
      if (node.op === "union") out = kids.flat();
      else {
        const first = merge(kids[0]);
        const rest = kids.slice(1).map(merge);
        out = [rest.reduce((acc, g) => csg(node.op === "subtract" ? SUBTRACTION : INTERSECTION, acc, g), first)];
      }
      break;
    }
    case "array": {
      const count = n("count");
      const child = merge(evalNode(node.child, scope));
      const start = node.start !== undefined ? n("start") : 0;
      out = [];
      for (let k = 0; k < count; k++) {
        const ang = ((start + (360 * k) / count) * Math.PI) / 180;
        const M = new THREE.Matrix4().makeRotationZ(ang);
        if (node.step) {
          const st = ev(node.step, scope) as number[];
          M.premultiply(new THREE.Matrix4().makeTranslation(st[0] * k, st[1] * k, st[2] * k));
        }
        out.push(child.clone().applyMatrix4(M));
      }
      break;
    }
    default:
      throw new Error(`Неизвестная операция «${node.op}»`);
  }
  if (node.rot || node.t) out.forEach((g) => applyXform(g, node, scope));
  return out;
}

export function buildTree(tree: any, scope: Scope, repair = true): THREE.BufferGeometry {
  csgUsed = false;
  const list = evalNode(tree, scope);
  // несвязанные части одного тела → объединяем CSG
  const g = merge(list);
  // CSG оставляет T-стыки: свариваем вершины, чтобы тело было замкнутым
  return repair && csgUsed ? repairGeometry(g) : g;
}

/* ------------------------------------------------------------------ */
/* Части и сборки                                                      */
/* ------------------------------------------------------------------ */

export function defaultParams(def: PartDef): Record<string, string | number> {
  const p: Record<string, string | number> = {};
  for (const d of def.params) {
    if (d.default !== undefined) p[d.id] = d.default;
    else if (d.type === "table" && def.table) p[d.id] = Object.keys(def.table)[0];
    else if (d.options && d.options.length) {
      const o = d.options[0];
      p[d.id] = typeof o === "object" ? o.v : o;
    }
  }
  return p;
}

export function resolveScope(def: PartDef, user: Record<string, string | number>): { scope: Scope; params: Record<string, string | number> } {
  const params = { ...defaultParams(def), ...user };
  const vars: Scope = { ...params };
  const tp = def.tableParam ?? def.params.find((p) => p.type === "table")?.id;
  if (def.table && tp) {
    const row = def.table[String(params[tp])] ?? Object.values(def.table)[0];
    Object.assign(vars, row);
  }
  if (def.material || def.materials) vars.material = params.material ?? def.material ?? def.materials![0];
  const scope = makeScope(vars);
  for (const [k, e] of Object.entries(def.vars ?? {})) scope[k] = ev(e, scope);
  return { scope, params };
}

const matOf = (m: string, scope: Scope) => (m.startsWith("=") ? String(ev(m.slice(1), scope)) : m);

/** Injectable cage builder for isolated experiments. The normal application supplies none. */
export interface BuildOptions {
  cageBuilder?: (def: PartDef, params: Record<string, string | number>) => THREE.BufferGeometry;
}

export function buildPart(def: PartDef, user: Record<string, string | number>, reg: Registry, depth = 0, options: BuildOptions = {}): BuildResult {
  if (depth > 6) throw new Error("Слишком глубокая вложенность сборки");
  const { scope, params } = resolveScope(def, user);
  if (def.id === "brg_cage") validateCageParameters(params);
  const bodies: Body[] = [];
  const owned = new Set<THREE.BufferGeometry>();
  try {
    let designation = def.title;
    if (def.designation) designation = String(ev(def.designation, scope));

    if (def.bodies) {
      for (const b of def.bodies) {
        const geo = def.id === "brg_cage" && options.cageBuilder ? options.cageBuilder(def, params) : buildTree(b.tree, scope);
        owned.add(geo);
        if (def.id === "brg_cage") {
          const components = countMeshComponents(geo);
          if (components !== 1) throw new Error(`Сепаратор: сетка распалась на ${components} компонентов (проверка по вершинам).`);
        }
        bodies.push({
          name: b.name, geo, matrix: new THREE.Matrix4(), material: matOf(b.material, scope),
          volume: volumeOf(geo), explode: [0, 0, 0],
        });
      }
    }
    if (def.assembly) {
      for (const e of def.assembly as AsmEntry[]) {
        if (e.when !== undefined && !ev(e.when, scope)) continue;
        const sub = reg[e.part];
        if (!sub) throw new Error(`Компонент «${e.part}» не найден в каталоге`);
        const subParams: Record<string, any> = {};
        for (const [k, x] of Object.entries(e.params ?? {})) subParams[k] = ev(x, scope);
        const res = buildPart(sub, subParams, reg, depth + 1, options);
        for (const body of res.bodies) owned.add(body.geo);
        const count = e.array ? num(e.array.count, scope) : 1;
        const start = e.array?.polar?.start !== undefined ? num(e.array.polar.start, scope) : 0;
        const t = (e.t ? ev(e.t, scope) : [0, 0, 0]) as number[];
        const rot = (e.rot ? ev(e.rot, scope) : [0, 0, 0]) as number[];
        const ex = (e.explode ? ev(e.explode, scope) : [0, 0, 0]) as [number, number, number];
        for (let k = 0; k < count; k++) {
          const M = new THREE.Matrix4().makeRotationZ((((start + (360 * k) / count) * Math.PI) / 180) * (e.array ? 1 : 0));
          M.multiply(new THREE.Matrix4().makeTranslation(t[0], t[1], t[2]));
          M.multiply(
            new THREE.Matrix4().makeRotationFromEuler(
              new THREE.Euler((rot[0] * Math.PI) / 180, (rot[1] * Math.PI) / 180, (rot[2] * Math.PI) / 180, "XYZ")
            )
          );
          for (const sb of res.bodies) {
            bodies.push({
              name: e.array ? `${e.name} ${k + 1}` : e.name,
              geo: sb.geo,
              matrix: M.clone().multiply(sb.matrix),
              material: e.material ? matOf(e.material, scope) : sb.material,
              volume: sb.volume,
              explode: ex,
            });
          }
        }
      }
    }
    const dims = (def.dims ?? []).map((d) => ({ k: d.k, name: d.name, value: Number(ev(d.v, scope)), unit: d.unit ?? "мм" }));
    let tris = 0;
    for (const b of bodies) tris += triCount(b.geo);
    return { def, params, designation, dims, bodies, isAssembly: !!def.assembly, tris };
  } catch (error) {
    // Части сборки уже могли быть построены до отказа следующего компонента.
    for (const geo of owned) geo.dispose();
    throw error;
  }
}

export { MB };
