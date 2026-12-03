import * as THREE from "three";

/* ---------- процедурная микротекстура (шероховатость/рельеф) ---------- */

let noiseTex: THREE.CanvasTexture | null = null;

function makeNoise(size = 512): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const acc = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < 6; o++) {
    const g = 8 << o;
    const grid = new Float32Array(g * g).map(() => Math.random());
    const at = (x: number, y: number) => grid[((y % g) + g) % g * g + (((x % g) + g) % g)];
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * g, fy = (y / size) * g;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const v = at(x0, y0) * (1 - sx) * (1 - sy) + at(x0 + 1, y0) * sx * (1 - sy) + at(x0, y0 + 1) * (1 - sx) * sy + at(x0 + 1, y0 + 1) * sx * sy;
        acc[y * size + x] += v * amp;
      }
    total += amp;
    amp *= 0.55;
  }
  for (let i = 0; i < size * size; i++) {
    const n = acc[i] / total;
    const v = Math.round(255 * (0.78 + 0.22 * n));
    img.data[4 * i] = v; img.data[4 * i + 1] = v; img.data[4 * i + 2] = v; img.data[4 * i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Кубическая проекция UV по доминирующей оси нормали (1 тайл = tile мм) */
export function assignBoxUV(geo: THREE.BufferGeometry, tile = 14) {
  if (geo.getAttribute("uv")) return;
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u: number, v: number;
    if (az >= ax && az >= ay) { u = p.getX(i); v = p.getY(i); }
    else if (ax >= ay) { u = p.getY(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getZ(i); }
    uv[2 * i] = u / tile;
    uv[2 * i + 1] = v / tile;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/* ---------- каталог внешнего вида ---------- */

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
  bump?: number;
  specular?: number;
}

const LOOKS: Record<string, Look> = {
  steel_zinc: { color: 0xc6ced6, metalness: 1, roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.25, bump: 0.35 },
  steel_yzinc: { color: 0xd6bf6a, metalness: 1, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.2, bump: 0.3 },
  steel_black: { color: 0x2b2d31, metalness: 1, roughness: 0.46, clearcoat: 0.2, clearcoatRoughness: 0.45, bump: 0.5 },
  steel_plain: { color: 0xb4b8bd, metalness: 1, roughness: 0.3, bump: 0.5 },
  stainless_a2: { color: 0xcfd2d6, metalness: 1, roughness: 0.3, bump: 0.3 },
  stainless_a4: { color: 0xc4c9cf, metalness: 1, roughness: 0.34, bump: 0.3 },
  bearing_steel: { color: 0xdfe3e8, metalness: 1, roughness: 0.13, bump: 0.15 },
  spring_steel: { color: 0x7d8187, metalness: 1, roughness: 0.27, bump: 0.2 },
  brass: { color: 0xe3b556, metalness: 1, roughness: 0.27, bump: 0.3 },
  bronze: { color: 0xb77b48, metalness: 1, roughness: 0.34, bump: 0.3 },
  aluminium: { color: 0xcfd2d6, metalness: 1, roughness: 0.42, bump: 0.3 },
  ceramic: { color: 0x17181b, metalness: 0, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04, ior: 2.0, bump: 0.05 },
  nbr: { color: 0x19191b, metalness: 0, roughness: 0.78, sheen: 0.5, sheenColor: 0x3a3b3f, sheenRoughness: 0.6, bump: 0.8 },
  rubber: { color: 0x19191b, metalness: 0, roughness: 0.78, sheen: 0.5, sheenColor: 0x3a3b3f, sheenRoughness: 0.6, bump: 0.8 },
  fkm: { color: 0x3b2a1e, metalness: 0, roughness: 0.7, sheen: 0.4, sheenColor: 0x6a5545, sheenRoughness: 0.6, bump: 0.8 },
  epdm: { color: 0x131416, metalness: 0, roughness: 0.82, sheen: 0.4, sheenColor: 0x303236, sheenRoughness: 0.7, bump: 0.8 },
  silicone: { color: 0xd8d1c4, metalness: 0, roughness: 0.55, sheen: 0.4, sheenColor: 0xffffff, sheenRoughness: 0.5, bump: 0.2 },
  nylon: { color: 0xe6dfc9, metalness: 0, roughness: 0.48, clearcoat: 0.12, clearcoatRoughness: 0.5, bump: 0.4 },
};

const cache = new Map<string, THREE.MeshPhysicalMaterial>();

export function getMaterial(id: string, textures = true): THREE.MeshPhysicalMaterial {
  const key = id + (textures ? "" : ":plain");
  const hit = cache.get(key);
  if (hit) return hit;
  const L = LOOKS[id] ?? LOOKS.steel_plain;
  const m = new THREE.MeshPhysicalMaterial({
    color: L.color,
    metalness: L.metalness,
    roughness: L.roughness,
    clearcoat: L.clearcoat ?? 0,
    clearcoatRoughness: L.clearcoatRoughness ?? 0,
    sheen: L.sheen ?? 0,
    sheenColor: new THREE.Color(L.sheenColor ?? 0x000000),
    sheenRoughness: L.sheenRoughness ?? 0.5,
    ior: L.ior ?? 1.5,
    envMapIntensity: 1,
  });
  if (textures) {
    noiseTex ??= makeNoise();
    m.roughnessMap = noiseTex;
    m.bumpMap = noiseTex;
    m.bumpScale = (L.bump ?? 0.3) * 0.6;
  }
  m.name = id;
  cache.set(key, m);
  return m;
}

/* ---------- студийное окружение для PMREM ---------- */

export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(60, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `varying vec3 vP; void main(){
        float h = normalize(vP).y;
        vec3 top = vec3(0.30,0.31,0.33);
        vec3 hor = vec3(0.10,0.105,0.11);
        vec3 bot = vec3(0.035,0.035,0.04);
        vec3 c = h>0.0 ? mix(hor, top, pow(h,0.7)) : mix(hor, bot, pow(-h,0.5));
        gl_FragColor = vec4(c,1.0);
      }`,
    })
  );
  scene.add(dome);

  const panel = (w: number, h: number, pos: [number, number, number], intensity: number, tint = 0xffffff) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(intensity), side: THREE.DoubleSide, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  panel(34, 34, [0, 46, 4], 7); // верхний софтбокс
  panel(10, 40, [-44, 12, 18], 6.5, 0xfff4e6); // левый ключевой
  panel(7, 36, [46, 10, -10], 4.5, 0xe4efff); // правый холодный
  panel(40, 8, [0, 8, -50], 4, 0xffffff); // контровой
  panel(26, 6, [10, 6, 48], 1.8, 0xffffff); // фронтальный заполняющий
  panel(60, 60, [0, -40, 0], 0.5, 0x8a8f98); // отражение от пола

  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.015, 0.1, 200);
  pm.dispose();
  // временная сцена больше не нужна — освобождаем её геометрии и материалы
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  });
  return rt;
}
