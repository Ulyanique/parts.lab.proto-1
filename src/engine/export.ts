import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { getMaterial } from "../render/materials";
import { MAT_DATA } from "./materialData";
import { publicParams } from "./params";
import type { Stats } from "./stats";
import type { BuildResult } from "./types";

const safe = (s: string) => s.replace(/[^\p{L}\p{N}._×-]+/gu, "_").replace(/_+/g, "_");

/** Группа в системе координат детали (мм, ось Z — ось детали) */
export function exportGroup(res: BuildResult, withMaterials: boolean): THREE.Group {
  const g = new THREE.Group();
  g.name = res.designation;
  for (const b of res.bodies) {
    const mat = withMaterials ? getMaterial(b.material, false) : new THREE.MeshStandardMaterial();
    const m = new THREE.Mesh(b.geo, mat);
    m.name = b.name;
    m.matrixAutoUpdate = false;
    m.matrix.copy(b.matrix);
    g.add(m);
  }
  g.updateMatrixWorld(true);
  return g;
}

function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export type ExportKind = "stl" | "obj" | "glb" | "json";

export async function exportModel(kind: ExportKind, res: BuildResult, stats: Stats) {
  const base = safe(res.designation);
  if (kind === "stl") {
    const d = new STLExporter().parse(exportGroup(res, false), { binary: true }) as DataView;
    download(d.buffer as ArrayBuffer, `${base}.stl`, "model/stl");
  } else if (kind === "obj") {
    const t = new OBJExporter().parse(exportGroup(res, false));
    download(t, `${base}.obj`, "text/plain");
  } else if (kind === "glb") {
    const inner = exportGroup(res, true);
    const wrap = new THREE.Group();
    wrap.rotation.x = -Math.PI / 2; // Z-up → Y-up
    wrap.scale.setScalar(0.001); // мм → м
    wrap.add(inner);
    wrap.updateMatrixWorld(true);
    const buf = (await new GLTFExporter().parseAsync(wrap, { binary: true })) as ArrayBuffer;
    download(buf, `${base}.glb`, "model/gltf-binary");
  } else {
    const doc = {
      generator: "Каталог деталей — параметрический генератор",
      part: res.def.id,
      designation: res.designation,
      standards: res.def.standards.map((s) => s.code),
      parameters: publicParams(res.def, res.params),
      dimensions: Object.fromEntries(res.dims.map((d) => [d.k, d.value])),
      units: "mm",
      volume_mm3: +stats.volume.toFixed(3),
      mass_g: +stats.mass.toFixed(3),
      bounding_box_mm: stats.size.map((x) => +x.toFixed(3)),
      bodies: stats.parts.map((p) => ({ name: p.name, count: p.count, material: MAT_DATA[p.material]?.name ?? p.material, mass_g: +p.mass.toFixed(4) })),
    };
    download(JSON.stringify(doc, null, 2), `${base}.json`, "application/json");
  }
}
