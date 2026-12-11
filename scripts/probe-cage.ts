/** Локальный эксперимент, не влияет на движок приложения или экспорт. */
import fs from "node:fs";
import * as THREE from "three";
import Module, { type Manifold } from "manifold-3d";
import { buildPart, buildTree, defaultParams, resolveScope } from "../src/engine/build";
import { volumeOf } from "../src/engine/mesh";
import { analyzeTopology, repairGeometry } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const override = process.argv[2] ? JSON.parse(process.argv[2]) as Record<string, string | number> : {};
const params = { ...defaultParams(def), ...override };
const { scope } = resolveScope(def, params);
const tree = def.bodies?.[0]?.tree;
const base = tree?.children?.[0], ring = base?.children?.[0], webs = base?.children?.[1], pockets = tree?.children?.[1];
if (def.bodies?.length !== 1 || tree?.op !== "subtract" || tree.children?.length !== 2 ||
    base?.op !== "union" || base.children?.length !== 2 || ring?.op !== "revolve" ||
    webs?.op !== "array" || webs.count !== "Z" || webs.start !== "180/Z" || webs.child?.op !== "box" ||
    pockets?.op !== "array" || pockets.count !== "Z" || pockets.start !== undefined || pockets.child?.op !== "sphere" ||
    [tree, base, webs, pockets].some((n) => n.t || n.rot || n.step || n.when)) {
  throw new Error("Структура дерева сепаратора изменилась; эксперимент нужно обновить.");
}
const Z = Number(scope.Z);
if (!Number.isInteger(Z) || Z < 5 || Z > 24) throw new Error("Z должен быть целым числом от 5 до 24");
const wasm = await Module();
wasm.setup();
const owned: Manifold[] = [];
const own = (m: Manifold) => { owned.push(m); return m; };
const toManifold = (node: unknown, angle: number) => {
  const g = buildTree(node, scope, false);
  try {
    if (angle) g.applyMatrix4(new THREE.Matrix4().makeRotationZ(angle));
    const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(g.getAttribute("position").array), triVerts: new Uint32Array(g.index!.array) });
    mesh.merge();
    const m = own(new wasm.Manifold(mesh));
    if (m.status() !== "NoError") throw new Error(`Входной операнд: ${m.status()}`);
    return m;
  } finally { g.dispose(); }
};
try {
  let current = toManifold(ring, 0);
  for (let i = 0; i < Z; i++) {
    const web = toManifold(webs.child, (Math.PI / Z) + 2 * Math.PI * i / Z);
    current = own(wasm.Manifold.union(current, web));
    if (current.status() !== "NoError") throw new Error(`Объединение: ${current.status()}`);
  }
  for (let i = 0; i < Z; i++) {
    const pocket = toManifold(pockets.child, 2 * Math.PI * i / Z);
    current = own(wasm.Manifold.difference(current, pocket));
    if (current.status() !== "NoError") throw new Error(`Вычитание: ${current.status()}`);
  }
  const mesh = current.getMesh();
  if (mesh.numProp !== 3 || current.isEmpty()) throw new Error("Пустой или неподдерживаемый результат ядра");
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(mesh.vertProperties), 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
  g.computeVertexNormals();
  const fixed = repairGeometry(g);
  const old = buildPart(def, params, { [def.id]: def }).bodies[0].geo;
  console.log("Параметры:", JSON.stringify(params));
  console.log("Текущий CSG:", analyzeTopology(old), "объём мм³", volumeOf(old));
  console.log("Manifold до ремонта:", analyzeTopology(g), "объём мм³", volumeOf(g));
  console.log("Manifold после ремонта:", analyzeTopology(fixed), "объём мм³", volumeOf(fixed));
  console.log("Это отдельный эксперимент: в приложении по-прежнему используется прежнее ядро. Нормали/экспорт/все входы и производительность ещё требуют проверки.");
  old.dispose(); fixed.dispose(); g.dispose();
} finally {
  for (const m of owned) m.delete();
}
