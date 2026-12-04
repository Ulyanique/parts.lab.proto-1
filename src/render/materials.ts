import * as THREE from "three";
import { noiseCanvas, type NoiseKind } from "./materials/noise";
import { applyZincMicro, type ZincMicro } from "./materials/zinc";

/** Визуальные параметры proto-3; цинковые покрытия — proto-2. Идентификаторы и плотности не меняются. */
interface Look {
  color: number;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  sheenColor?: number;
  sheenRoughness?: number;
  ior?: number;
  iridescence?: number;
  iridescenceIOR?: number;
  iridescenceThicknessRange?: [number, number];
  texture?: NoiseKind;
  bump?: number;
  zincMicro?: ZincMicro;
}

const LOOKS: Record<string, Look> = {
  steel_zinc: { color: 0xbdc5cd, metalness: 1, roughness: 0.3, clearcoat: 0.12, clearcoatRoughness: 0.35, zincMicro: { scale: 22, bump: 0.004, rough: 0.1, mottle: 3.08, mottleAmp: 0.045 } },
  steel_yzinc: { color: 0xd6b04a, metalness: 1, roughness: 0.27, clearcoat: 0.2, clearcoatRoughness: 0.3, iridescence: 0.35, iridescenceIOR: 1.5, iridescenceThicknessRange: [180, 520], zincMicro: { scale: 22, bump: 0.004, rough: 0.08, mottle: 2.42, mottleAmp: 0.054 } },
  steel_black: { color: 0x34363a, metalness: 0.85, roughness: 0.36, texture: "turned", bump: 0.08 },
  steel_plain: { color: 0x8c9095, metalness: 1, roughness: 0.4, texture: "turned", bump: 0.1 },
  stainless_a2: { color: 0xcdd0d3, metalness: 1, roughness: 0.27, texture: "turned", bump: 0.06 },
  stainless_a4: { color: 0xc4c9cf, metalness: 1, roughness: 0.3, texture: "turned", bump: 0.06 },
  bearing_steel: { color: 0xd9dbde, metalness: 1, roughness: 0.12, texture: "turned", bump: 0.02 },
  spring_steel: { color: 0x7d8187, metalness: 1, roughness: 0.27, texture: "turned", bump: 0.05 },
  brass: { color: 0xe3b660, metalness: 1, roughness: 0.22, texture: "turned", bump: 0.04 },
  bronze: { color: 0xb77b48, metalness: 1, roughness: 0.34, texture: "turned", bump: 0.06 },
  aluminium: { color: 0xcfd2d6, metalness: 1, roughness: 0.42, texture: "turned", bump: 0.08 },
  ceramic: { color: 0x25272b, metalness: 0, roughness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.08, ior: 2.0 },
  nbr: { color: 0x141414, metalness: 0, roughness: 0.78, sheen: 0.35, texture: "iso", bump: 0.35 },
  rubber: { color: 0x141414, metalness: 0, roughness: 0.78, sheen: 0.35, texture: "iso", bump: 0.35 },
  fkm: { color: 0x3a2616, metalness: 0, roughness: 0.7, sheen: 0.35, texture: "iso", bump: 0.3 },
  epdm: { color: 0x131416, metalness: 0, roughness: 0.82, sheen: 0.4, texture: "iso", bump: 0.3 },
  silicone: { color: 0xd8d1c4, metalness: 0, roughness: 0.55, sheen: 0.4, texture: "iso", bump: 0.1 },
  nylon: { color: 0xc9a566, metalness: 0, roughness: 0.52, sheen: 0.3, texture: "iso", bump: 0.25 },
};

const cache = new Map<string, THREE.MeshPhysicalMaterial>();
const textures = new Map<NoiseKind, THREE.CanvasTexture>();

function getTexture(kind: NoiseKind): THREE.CanvasTexture {
  const cached = textures.get(kind);
  if (cached) return cached;
  const texture = new THREE.CanvasTexture(noiseCanvas(kind));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  if (kind === "turned") { texture.channel = 1; texture.repeat.set(1, 1 / 2.5); }
  else texture.repeat.set(1 / 6, 1 / 6);
  textures.set(kind, texture);
  return texture;
}

/** Экспорт получает те же основные PBR-параметры, но без процедурных текстур и шейдера. */
export function getMaterial(id: string, withTexture = true): THREE.MeshPhysicalMaterial {
  const key = id + (withTexture ? "" : ":plain");
  const hit = cache.get(key);
  if (hit) return hit;
  const look = LOOKS[id] ?? LOOKS.steel_plain;
  const material = new THREE.MeshPhysicalMaterial({
    color: look.color, metalness: look.metalness, roughness: look.roughness,
    clearcoat: look.clearcoat ?? 0, clearcoatRoughness: look.clearcoatRoughness ?? 0.1,
    sheen: look.sheen ?? 0, sheenColor: new THREE.Color(look.sheenColor ?? 0x595b5c), sheenRoughness: look.sheenRoughness ?? 0.55,
    ior: look.ior ?? 1.5, iridescence: look.iridescence ?? 0, iridescenceIOR: look.iridescenceIOR ?? 1.3,
    iridescenceThicknessMinimum: look.iridescenceThicknessRange?.[0] ?? 100,
    iridescenceThicknessMaximum: look.iridescenceThicknessRange?.[1] ?? 400, envMapIntensity: 1,
  });
  if (withTexture && look.zincMicro) applyZincMicro(material, look.zincMicro);
  if (withTexture && look.texture) {
    const texture = getTexture(look.texture);
    material.roughnessMap = texture;
    material.bumpMap = texture;
    material.bumpScale = (look.bump ?? 0.05) * (look.texture === "turned" ? 0.04 : 1);
  }
  material.name = id;
  cache.set(key, material);
  return material;
}

/** Студия proto-3 (MIT, Ulyanique, a25180c4). Возвращаем target целиком для корректного освобождения GPU. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(60, 40, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.07, 0.072, 0.076), side: THREE.BackSide }));
  room.position.y = 14;
  scene.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.14, 0.14, 0.15) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -5.99; scene.add(floor);
  const panel = (w: number, h: number, pos: [number, number, number], c: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }));
    mesh.position.set(...pos); mesh.lookAt(0, 0, 0); scene.add(mesh);
  };
  panel(22, 22, [0, 30, 0], [4.2, 4.2, 4.3]);
  panel(16, 10, [-24, 9, 18], [9, 8.7, 8.2]);
  panel(4, 22, [26, 8, 4], [9, 9.5, 10.5]);
  panel(26, 3, [0, 4, -26], [5, 5, 5]);
  panel(3, 18, [-27, 6, -10], [3.5, 3.6, 3.8]);
  panel(14, 5, [14, -2, 24], [1.6, 1.6, 1.7]);
  [3.2, 6.5, 2.4, 5.2, 3.8, 7].forEach((k, i) => {
    const a = i / 6 * Math.PI * 2 + 0.5;
    panel(3 + i % 3, 20, [Math.cos(a) * 27, 5, Math.sin(a) * 27], [k, k, k * 1.04]);
  });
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
