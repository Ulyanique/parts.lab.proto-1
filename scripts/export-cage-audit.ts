/** Генерирует временные STL для независимого анализа. Рабочее ядро не меняется. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import Module from "manifold-3d";
import { buildPart, defaultParams, resolveScope } from "../src/engine/build";
import { ev } from "../src/engine/expr";
import { buildExperimentalCage } from "../src/engine/experimental/cageManifold";
import type { PartDef } from "../src/engine/types";

const cage = JSON.parse(fs.readFileSync("src/catalog/brg_cage.json", "utf8")) as PartDef;
const bearing = JSON.parse(fs.readFileSync("src/catalog/brg_6000.json", "utf8")) as PartDef;
const entry = bearing.assembly!.find((e) => e.part === cage.id)!;
const wasm = await Module(); wasm.setup();
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "parts-cage-audit-"));
const material = new THREE.MeshBasicMaterial();
const manifest: { name: string; implementation: string; params: Record<string, string | number>; file?: string; error?: string }[] = [];
function save(name: string, params: Record<string, string | number>, implementation: "current" | "experimental") {
  let geo: THREE.BufferGeometry | undefined;
  const item: typeof manifest[number] = { name, implementation, params };
  try {
    geo = implementation === "current" ? buildPart(cage, params, { [cage.id]: cage }).bodies[0].geo : buildExperimentalCage(wasm, cage, params);
    const mesh = new THREE.Mesh(geo, material); mesh.updateMatrixWorld(true);
    const stl = new STLExporter().parse(mesh, { binary: true }) as DataView;
    item.file = `${name}-${implementation}.stl`;
    fs.writeFileSync(path.join(directory, item.file), Buffer.from(stl.buffer, stl.byteOffset, stl.byteLength), { flag: "wx" });
  } catch (error) {
    item.error = String(error);
    console.error(`${name}/${implementation}: ${item.error}`);
  } finally { geo?.dispose(); manifest.push(item); }
}
try {
  save("default", defaultParams(cage), "current");
  save("default", defaultParams(cage), "experimental");
  for (const size of Object.keys(bearing.table!)) for (const seal of ["none", "zz", "2rs"]) {
    const { scope } = resolveScope(bearing, { ...defaultParams(bearing), size, seal });
    const params: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(entry.params ?? {})) params[key] = ev(value, scope) as string | number;
    save(`${size}-${seal}`, params, "experimental");
  }
  for (const dm of [10, 40, 100, 300]) for (const Z of [5, 8, 16, 24]) for (const ratio of [0.3, 0.7, 0.98]) {
    const Dw = +(dm * Math.sin(Math.PI / Z) * ratio).toFixed(6);
    if (Dw < 1.5 || Dw > 30) continue;
    save(`boundary-${dm}-${Z}-${ratio}`, { ...defaultParams(cage), dm, Dw, Z }, "experimental");
  }
  fs.writeFileSync(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`Каталог: ${directory}; моделей: ${manifest.length}; ошибок: ${manifest.filter((x) => x.error).length}.`);
  console.log("Отказы сохранены в manifest.json; STL содержат только сепаратор, без трансформаций сборки.");
} finally { material.dispose(); }
