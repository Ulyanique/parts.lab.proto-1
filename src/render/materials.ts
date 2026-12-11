import * as THREE from "three";
import { buildStudio } from "./materials/studio";
import { applySurface, type Micro } from "./materials/surface";

/** Стиль proto-3 76e188dd. Не меняет физические данные и идентификаторы proto-1. */
interface Look {
  color: number;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  ior?: number;
  iridescence?: number;
  iridescenceIOR?: number;
  iridescenceThicknessRange?: [number, number];
  micro?: Micro;
}

const steelMicro: Micro = { scale: 30, bump: 0.003, rough: 0.09, mottle: 5.5, mottleAmp: 0.027 };
const stainlessMicro: Micro = { scale: 40, bump: 0.002, rough: 0.07, mottle: 6.6, mottleAmp: 0.018 };
const rubberMicro: Micro = { scale: 26, bump: 0.01, rough: 0.1, mottle: 1.5, mottleAmp: 0.05 };
const LOOKS: Record<string, Look> = {
  steel_zinc: { color: 0xbdc5cd, metalness: 1, roughness: 0.3, clearcoat: 0.12, clearcoatRoughness: 0.35, micro: { scale: 22, bump: 0.004, rough: 0.1, mottle: 3.08, mottleAmp: 0.045, tint: 0.035 } },
  steel_yzinc: { color: 0xcdb56e, metalness: 1, roughness: 0.27, clearcoat: 0.2, clearcoatRoughness: 0.3, iridescence: 0.5, iridescenceIOR: 1.5, iridescenceThicknessRange: [300, 420], micro: { scale: 22, bump: 0.004, rough: 0.08, mottle: 2.42, mottleAmp: 0.054, tint: 0.05 } },
  steel_black: { color: 0x2c2e31, metalness: 0.9, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.32, micro: { scale: 28, bump: 0.003, rough: 0.12, mottle: 4.4, mottleAmp: 0.027 } },
  steel_plain: { color: 0x8c9095, metalness: 1, roughness: 0.4, micro: steelMicro },
  stainless_a2: { color: 0xcdd0d3, metalness: 1, roughness: 0.27, micro: stainlessMicro },
  stainless_a4: { color: 0xc4c9cf, metalness: 1, roughness: 0.3, micro: stainlessMicro },
  bearing_steel: { color: 0xbcc0c4, metalness: 1, roughness: 0.26, micro: { scale: 60, bump: 0.0008, rough: 0.025, mottle: 4, mottleAmp: 0.015 } },
  spring_steel: { color: 0x7d8187, metalness: 1, roughness: 0.27, micro: steelMicro },
  brass: { color: 0xd9bf7c, metalness: 1, roughness: 0.22, micro: { scale: 36, bump: 0.0025, rough: 0.06, mottle: 4.84, mottleAmp: 0.023, tint: 0.015 } },
  bronze: { color: 0xb77b48, metalness: 1, roughness: 0.34, micro: steelMicro },
  aluminium: { color: 0xcfd2d6, metalness: 1, roughness: 0.42, micro: steelMicro },
  ceramic: { color: 0x25272b, metalness: 0, roughness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.08, ior: 2.0 },
  nbr: { color: 0x141414, metalness: 0, roughness: 0.78, micro: rubberMicro },
  rubber: { color: 0x141414, metalness: 0, roughness: 0.78, micro: rubberMicro },
  fkm: { color: 0x3a2616, metalness: 0, roughness: 0.7, micro: { ...rubberMicro, tint: 0.03 } },
  epdm: { color: 0x131416, metalness: 0, roughness: 0.82, micro: rubberMicro },
  silicone: { color: 0xd8d1c4, metalness: 0, roughness: 0.55, micro: rubberMicro },
  nylon: { color: 0xc9a566, metalness: 0, roughness: 0.52, micro: { scale: 18, bump: 0.012, rough: 0.12, mottle: 1.2, mottleAmp: 0.04, tint: 0.03 } },
};
const cache = new Map<string, THREE.MeshPhysicalMaterial>();

/** GLB получает базовый PBR, без процедурного шейдера. */
export function getMaterial(id: string, preview = true): THREE.MeshPhysicalMaterial {
  const key = id + (preview ? "" : ":plain");
  const hit = cache.get(key);
  if (hit) return hit;
  const look = LOOKS[id] ?? LOOKS.steel_plain;
  const material = new THREE.MeshPhysicalMaterial({
    color: look.color, metalness: look.metalness, roughness: look.roughness,
    clearcoat: look.clearcoat ?? 0, clearcoatRoughness: look.clearcoatRoughness ?? 0.1,
    ior: look.ior ?? 1.5, iridescence: look.iridescence ?? 0, iridescenceIOR: look.iridescenceIOR ?? 1.3,
    iridescenceThicknessMinimum: look.iridescenceThicknessRange?.[0] ?? 100,
    iridescenceThicknessMaximum: look.iridescenceThicknessRange?.[1] ?? 400, envMapIntensity: 1,
  });
  if (preview) applySurface(material, look.micro);
  material.name = id;
  cache.set(key, material);
  return material;
}

/** PMREM по студии proto-3 76e188dd; временные ресурсы освобождаются даже при ошибке. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = buildStudio();
  const pm = new THREE.PMREMGenerator(renderer);
  try {
    return pm.fromScene(scene, 0.015);
  } finally {
    pm.dispose();
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
  }
}
