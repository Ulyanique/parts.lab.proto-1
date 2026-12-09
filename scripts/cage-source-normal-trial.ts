/* Исследовательский вариант: нормали операндов как свойства Manifold. Не используется приложением. */
import * as THREE from "three";
import type { Manifold, ManifoldToplevel, Mesh } from "manifold-3d";
import { buildTree, defaultParams, resolveScope } from "../src/engine/build";
import { validateCageParameters } from "../src/engine/cageParameters";
import { countMeshComponents } from "../src/engine/meshConnectivity";
import { repairGeometry } from "../src/engine/topology";
import type { PartDef } from "../src/engine/types";
import { adjustWebHeight, type WebHeightProbe } from "./cage-web-height-probe";

export type TrialResult = { geometry: THREE.BufferGeometry; runs: { kind: string; triangles: number; backside: boolean }[]; rawLowDot?: { count: number; maxArea: number } };
type Origin = { kind: string; index?: number };
type StageObserver = (stage: string, mesh: Mesh, origins: ReadonlyMap<number, Origin>) => void;
export function sourceNormalTrial(wasm: ManifoldToplevel, def: PartDef, override: Record<string, string | number> = {}, inspectRaw = false, observeRaw?: (geometry: THREE.BufferGeometry, runs: TrialResult["runs"]) => void, repairMesh: (geometry: THREE.BufferGeometry) => THREE.BufferGeometry = repairGeometry, form: "crown" | "ring" | "hybrid" = "crown", observeStage?: StageObserver, webProbe: WebHeightProbe = "baseline"): TrialResult {
  if (webProbe !== "baseline" && form !== "hybrid") throw new Error("Геометрический probe разрешён только для гибрида");
  const params = { ...defaultParams(def), ...override }; validateCageParameters(params);
  const { scope } = resolveScope(def, params);
  const tree = def.bodies?.[0]?.tree, base = tree?.children?.[0], ring = base?.children?.[0], webs = base?.children?.[1], pockets = tree?.children?.[1];
  if (def.bodies?.length !== 1 || tree?.op !== "subtract" || tree.children?.length !== 2 ||
      base?.op !== "union" || base.children?.length !== 2 || ring?.op !== "revolve" ||
      webs?.op !== "array" || webs.count !== "Z" || webs.start !== "180/Z" || webs.child?.op !== "box" ||
      pockets?.op !== "array" || pockets.count !== "Z" || pockets.start !== undefined || pockets.child?.op !== "sphere" ||
      [tree, base, webs, pockets].some(n => n.t || n.rot || n.step || n.when)) throw new Error("Структура дерева изменилась");
  const z = Number(scope.Z);
  const owned = new Set<Manifold>(), origins = new Map<number, Origin>();
  const own = (m: Manifold) => { owned.add(m); return m; };
  const release = (m: Manifold) => { if (owned.delete(m)) m.delete(); };
  const convert = (node: unknown, angle: number, kind: string, index?: number) => {
    const g = buildTree(node, scope, false);
    try {
      if (angle) g.applyMatrix4(new THREE.Matrix4().makeRotationZ(angle));
      if (kind === "web") adjustWebHeight(g, Number(scope.ztop), webProbe);
      const p = g.getAttribute("position"), n = g.getAttribute("normal");
      if (!p || !n || p.count !== n.count || !g.getIndex()) throw new Error("Операнд без нормалей или индекса");
      const properties = new Float32Array(p.count * 6);
      for (let i = 0; i < p.count; i++) properties.set([p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i)], i * 6);
      const id = wasm.Manifold.reserveIDs(1); if (origins.has(id)) throw new Error("Дублированный originalID"); origins.set(id, { kind, ...(index === undefined ? {} : { index }) });
      const input = new wasm.Mesh({ numProp: 6, vertProperties: properties, triVerts: new Uint32Array(g.getIndex()!.array), runIndex: new Uint32Array([0]), runOriginalID: new Uint32Array([id]) });
      input.merge();
      const m = own(new wasm.Manifold(input));
      if (m.status() !== "NoError") throw new Error(`Операнд: ${m.status()}`);
      return m;
    } finally { g.dispose(); }
  };
  const combine = (op: "union" | "difference", a: Manifold, b: Manifold) => {
    const result = own(wasm.Manifold[op](a, b)); if (result.status() !== "NoError") throw new Error(`${op}: ${result.status()}`);
    release(a); release(b); return result;
  };
  try {
    // Отдельный опыт: полновысотное кольцо, без перемычек или с прежними перемычками.
    // Добавление перемычек не гарантирует связность после вычитания сфер.
    const baseRing = form !== "crown" ? { ...ring, path: [["M", "dm/2-0.13*Dw", "-0.3*Dw"], ["L", "dm/2+0.13*Dw", "-0.3*Dw"], ["L", "dm/2+0.13*Dw", "ztop"], ["L", "dm/2-0.13*Dw", "ztop"], ["Z"]] } : ring;
    let result = convert(baseRing, 0, "ring");
    // Наблюдатель предназначен только для изолированного исследования и вызывается синхронно.
    const snapshot = (stage: string) => { if (observeStage) observeStage(stage, result.getMesh(0), origins); };
    snapshot("base-ring");
    if (form !== "ring") for (let i = 0; i < z; i++) { result = combine("union", result, convert(webs.child, Math.PI / z + 2 * Math.PI * i / z, "web", i)); snapshot(`union-web-${i}`); }
    for (let i = 0; i < z; i++) { result = combine("difference", result, convert(pockets.child, 2 * Math.PI * i / z, "pocket", i)); snapshot(`subtract-pocket-${i}`); }
    // 0 — индекс первой дополнительной группы normal, не абсолютный индекс interleaved-буфера.
    const mesh = result.getMesh(0);
    if (result.isEmpty() || mesh.numProp !== 6 || mesh.vertProperties.length % 6 || mesh.triVerts.length % 3 || mesh.runIndex.length !== mesh.runOriginalID.length + 1 || mesh.runIndex[0] !== 0 || mesh.runIndex[mesh.runIndex.length - 1] !== mesh.triVerts.length) throw new Error("Пустой результат или неверные свойства/границы runs");
    for (let i = 0; i < mesh.runOriginalID.length; i++) {
      if (mesh.runIndex[i] % 3 || mesh.runIndex[i + 1] % 3 || mesh.runIndex[i + 1] < mesh.runIndex[i]) throw new Error("Некорректный диапазон run");
    }
    const runs = Array.from(mesh.runOriginalID, (id, i) => {
      const origin = origins.get(id); if (!origin) throw new Error(`Неизвестный originalID ${id}`);
      const kind = origin.kind;
      const backside = mesh.backside(i);
      if (backside !== (kind === "pocket")) throw new Error(`Неожиданная ориентация ${kind}`);
      return { kind, triangles: (mesh.runIndex[i + 1] - mesh.runIndex[i]) / 3, backside };
    });
    const p = new Float32Array(mesh.triVerts.length * 3), n = new Float32Array(p.length);
    for (let run = 0; run < runs.length; run++) {
      for (let i = mesh.runIndex[run]; i < mesh.runIndex[run + 1]; i++) {
        const v = mesh.triVerts[i], offset = 6 * v;
        if (offset + 5 >= mesh.vertProperties.length) throw new Error("Индекс вершины вне буфера");
        for (let k = 0; k < 6; k++) if (!Number.isFinite(mesh.vertProperties[offset + k])) throw new Error("Неконечное свойство вершины");
        p.set(mesh.vertProperties.subarray(offset, offset + 3), 3 * i);
        for (let k = 0; k < 3; k++) n[3 * i + k] = mesh.vertProperties[offset + 3 + k];
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.BufferAttribute(n, 3));
    let rawLowDot: TrialResult["rawLowDot"];
    if (inspectRaw) {
      rawLowDot = { count: 0, maxArea: 0 };
      for (let i = 0; i < p.length; i += 9) {
        const a = new THREE.Vector3().fromArray(p, i), b = new THREE.Vector3().fromArray(p, i + 3), c = new THREE.Vector3().fromArray(p, i + 6);
        const face = b.sub(a).cross(c.sub(a)), area = face.length() / 2;
        const mean = new THREE.Vector3().fromArray(n, i).add(new THREE.Vector3().fromArray(n, i + 3)).add(new THREE.Vector3().fromArray(n, i + 6)).normalize();
        if (face.normalize().dot(mean) <= 0.9) { rawLowDot.count++; rawLowDot.maxArea = Math.max(rawLowDot.maxArea, area); }
      }
    }
    try {
      // Наблюдатель вызывается синхронно: геометрия принадлежит стенду и после вызова удаляется.
      observeRaw?.(g, runs);
      const fixed = repairMesh(g);
      if (fixed === g) throw new Error("Пустая сетка после ремонта");
      try {
        if (countMeshComponents(fixed) !== 1) throw new Error("Сетка распалась на компоненты");
        const normals = fixed.getAttribute("normal");
        for (let i = 0; i < normals.count; i++) {
          const len = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
          if (!Number.isFinite(len) || len < 0.9 || len > 1.01) throw new Error(`Недопустимая нормаль ${len}`);
        }
        return { geometry: fixed, runs, ...(rawLowDot ? { rawLowDot } : {}) };
      } catch (e) { fixed.dispose(); throw e; }
    } finally { g.dispose(); }
  } finally { for (const m of owned) m.delete(); }
}
