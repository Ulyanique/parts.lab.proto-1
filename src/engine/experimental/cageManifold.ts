import * as THREE from "three";
import type { Manifold, ManifoldToplevel } from "manifold-3d";
import { buildTree, defaultParams, resolveScope } from "../build";
import { validateCageParameters } from "../cageParameters";
import { countMeshComponents } from "../meshConnectivity";
import { repairGeometry } from "../topology";
import type { PartDef } from "../types";
import { creaseNormals } from "./creaseNormals";

/** Экспериментальная сборка текущего дерева сепаратора; не меняет рабочее ядро. */
export function buildExperimentalCage(wasm: ManifoldToplevel, def: PartDef, override: Record<string, string | number> = {}): THREE.BufferGeometry {
  const params = { ...defaultParams(def), ...override };
  validateCageParameters(params);
  const { scope } = resolveScope(def, params);
  const tree = def.bodies?.[0]?.tree;
  const base = tree?.children?.[0], ring = base?.children?.[0], webs = base?.children?.[1], pockets = tree?.children?.[1];
  if (def.bodies?.length !== 1 || tree?.op !== "subtract" || tree.children?.length !== 2 ||
      base?.op !== "union" || base.children?.length !== 2 || ring?.op !== "revolve" ||
      webs?.op !== "array" || webs.count !== "Z" || webs.start !== "180/Z" || webs.child?.op !== "box" ||
      pockets?.op !== "array" || pockets.count !== "Z" || pockets.start !== undefined || pockets.child?.op !== "sphere" ||
      [tree, base, webs, pockets].some((n) => n.t || n.rot || n.step || n.when)) throw new Error("Структура дерева сепаратора изменилась; эксперимент нужно обновить.");
  const z = Number(scope.Z);
  if (!Number.isInteger(z) || z < 5 || z > 24) throw new Error("Z должен быть целым числом от 5 до 24");
  const owned = new Set<Manifold>();
  const own = (m: Manifold) => { owned.add(m); return m; };
  const release = (m: Manifold) => { if (owned.delete(m)) m.delete(); };
  const convert = (node: unknown, angle: number) => {
    const g = buildTree(node, scope, false);
    try {
      if (angle) g.applyMatrix4(new THREE.Matrix4().makeRotationZ(angle));
      const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(g.getAttribute("position").array), triVerts: new Uint32Array(g.getIndex()!.array) });
      mesh.merge();
      const m = own(new wasm.Manifold(mesh));
      if (m.status() !== "NoError") throw new Error(`Входной операнд: ${m.status()}`);
      return m;
    } finally { g.dispose(); }
  };
  const combine = (op: "union" | "difference", first: Manifold, second: Manifold) => {
    const next = own(wasm.Manifold[op](first, second));
    if (next.status() !== "NoError") throw new Error(`${op}: ${next.status()}`);
    release(first); release(second);
    return next;
  };
  try {
    let current = convert(ring, 0);
    for (let i = 0; i < z; i++) current = combine("union", current, convert(webs.child, Math.PI / z + 2 * Math.PI * i / z));
    for (let i = 0; i < z; i++) current = combine("difference", current, convert(pockets.child, 2 * Math.PI * i / z));
    const mesh = current.getMesh();
    if (mesh.numProp !== 3 || current.isEmpty()) throw new Error("Пустой или неподдерживаемый результат ядра");
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(mesh.vertProperties), 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.triVerts), 1));
    try {
      const shaded = creaseNormals(geometry, Math.PI / 6);
      try {
        const repaired = repairGeometry(shaded);
        // При пустом результате repairGeometry возвращает входной объект.
        // Его нельзя возвращать наружу: finally ниже освобождает shaded.
        if (repaired === shaded) throw new Error("Ремонт не создал непустую сетку");
        try {
          const components = countMeshComponents(repaired);
          if (components !== 1) throw new Error(`Сепаратор: сетка распалась на ${components} компонентов (проверка по вершинам).`);
          return repaired;
        } catch (error) { repaired.dispose(); throw error; }
      } finally { shaded.dispose(); }
    } finally { geometry.dispose(); }
  } finally {
    for (const m of owned) m.delete();
  }
}
