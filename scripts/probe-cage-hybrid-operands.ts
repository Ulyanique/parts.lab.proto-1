/* Измерение входных сеток, а не исправление модели. */
import fs from "node:fs";
import * as THREE from "three";
import { buildTree, defaultParams, resolveScope } from "../src/engine/build";
import type { PartDef } from "../src/engine/types";
import { adjustWebHeight, type WebHeightProbe } from "./cage-web-height-probe";

const probe = (process.argv[2] ?? "baseline") as WebHeightProbe;
if (!["baseline", "top-aligned", "bottom-up", "bottom-down"].includes(probe)) throw new Error("Неизвестный probe");
const d = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const params = { ...defaultParams(d), dm: 258.0513, Dw: 10.08268, Z: 8, heightLimit: 1000 };
const { scope } = resolveScope(d, params);
const base = d.bodies![0].tree!.children![0];
const ring = base.children![0], web = base.children![1].child!;
const full = { ...ring, path: [["M", "dm/2-0.13*Dw", "-0.3*Dw"], ["L", "dm/2+0.13*Dw", "-0.3*Dw"], ["L", "dm/2+0.13*Dw", "ztop"], ["L", "dm/2-0.13*Dw", "ztop"], ["Z"]] };
const describe = (name: string, node: unknown, angle: number) => {
  const g = buildTree(node, scope, false);
  try {
    if (angle) g.applyMatrix4(new THREE.Matrix4().makeRotationZ(angle));
    if (name.startsWith("web-")) adjustWebHeight(g, Number(scope.ztop), probe);
    const p = g.getAttribute("position"), zs = new Set<number>();
    for (let i = 0; i < p.count; i++) zs.add(p.getZ(i));
    g.computeBoundingBox(); return { name, minZ: g.boundingBox!.min.z, maxZ: g.boundingBox!.max.z, zLevels: [...zs].sort((a,b)=>a-b) };
  } finally { g.dispose(); }
};
console.log(JSON.stringify({ probe, params: { dm: params.dm, Dw: params.Dw, Z: params.Z, heightLimit: params.heightLimit }, scope: { ztop: scope.ztop, wt: scope.wt }, operands: [describe("ring", full, 0), ...Array.from({ length: 8 }, (_, i) => describe(`web-${i}`, web, Math.PI / 8 + 2*Math.PI*i/8))], limitation: "Input Float32 buildTree positions before Manifold merge/union; equal bounds do not prove cause." }, null, 2));
