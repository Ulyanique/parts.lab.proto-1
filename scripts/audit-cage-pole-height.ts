/* Диагностические срезы вокруг касания верхней плоскости полюса сферы case 24. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import type { PartDef } from "../src/engine/types";
import { buildTree, resolveScope } from "../src/engine/build";
import { repairGeometry } from "../src/engine/topology";
import { sourceNormalTrial } from "./cage-source-normal-trial";
import { guardMetrics } from "./cage-guard-metrics";

const def = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const tree = def.bodies?.[0]?.tree, ring = tree?.children?.[0]?.children?.[0], web = tree?.children?.[0]?.children?.[1]?.child, sphere = tree?.children?.[1]?.child;
if (!ring || !web || !sphere) throw new Error("Структура каталога изменилась");
const base = { dm: 35.2163, Dw: 2.75128, Z: 18 }, radius = 0.54 * base.Dw;
const deltas = [-0.001, -0.0001, -0.00001, -0.000001, -0.0000001, 0, 0.0000001, 0.000001, 0.00001, 0.0001, 0.001];
const wasm = await Module(); wasm.setup();
const out = fs.mkdtempSync(path.join(os.tmpdir(), "cage-pole-height-")), material = new THREE.MeshBasicMaterial(), rows = [], manifest = [];
const extrema = (node: unknown, scope: ReturnType<typeof resolveScope>["scope"]) => { const g = buildTree(node, scope, false); try { g.computeBoundingBox(); return { min: g.boundingBox!.min.z, max: g.boundingBox!.max.z }; } finally { g.dispose(); } };
const write = (g: THREE.BufferGeometry, file: string) => { const m = new THREE.Mesh(g, material); m.updateMatrixWorld(true); const b = new STLExporter().parse(m, { binary: true }) as DataView; fs.writeFileSync(path.join(out, file), Buffer.from(b.buffer, b.byteOffset, b.byteLength), { flag: "wx" }); };
try {
  for (let i = 0; i < deltas.length; i++) {
    const delta = deltas[i], params = { ...base, heightLimit: radius + delta };
    const { scope } = resolveScope(def, params);
    const fullRing = { ...ring, path: [["M", "dm/2-0.13*Dw", "-0.3*Dw"], ["L", "dm/2+0.13*Dw", "-0.3*Dw"], ["L", "dm/2+0.13*Dw", "ztop"], ["L", "dm/2-0.13*Dw", "ztop"], ["Z"]] };
    const operands = { ring: extrema(fullRing, scope), web: extrema(web, scope), sphere: extrema(sphere, scope) };
    let raw: THREE.BufferGeometry | undefined, error: string | undefined;
    try { const t = sourceNormalTrial(wasm, def, params, false, g => { raw = g.clone(); }, undefined, "hybrid"); t.geometry.dispose(); }
    catch (e) { if (!(e instanceof Error) || e.message !== "Сетка распалась на компоненты") throw e; error = e.message; }
    if (!raw) throw new Error("Нет сырой сетки");
    let fixed: THREE.BufferGeometry | undefined;
    try {
      fixed = repairGeometry(raw); if (fixed === raw) throw new Error("Пустая сетка");
      const name = `sample-${i}`, metric = guardMetrics(fixed);
      if (delta === 0) {
        const prior = JSON.parse(fs.readFileSync("docs/exchange/assets/cage-height-domain-2026-12-03/height-samples.json", "utf8"));
        assert.deepEqual(metric, prior.rows.find((x: { i: number; h: number }) => x.i === 24 && x.h === 0.54)?.metric, "Baseline изменён");
      }
      write(raw, `${name}-raw.stl`); write(fixed, `${name}.stl`);
      manifest.push({ name: "24", variant: name, filename: `${name}.stl` });
      rows.push({ name, deltaMm: delta, nominalRadiusMm: radius, params, effectiveZtop: Number(scope.ztop), operands, metric, ...(error ? { error } : {}) });
    } finally { if (fixed && fixed !== raw) fixed.dispose(); raw.dispose(); }
  }
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ limitation: "Finite samples of Float32 inputs and repaired meshes; not production or an interval proof.", rows }, null, 2));
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(out);
} finally { material.dispose(); }
