import * as THREE from "three";

/** UV proto-3 (MIT, Ulyanique, a25180c4); каналы независимы от материала общих геометрий. */
export function assignMaterialUV(geo: THREE.BufferGeometry): void {
  if (geo.userData.partsLabMaterialUV && geo.getAttribute("uv") && geo.getAttribute("uv1")) return;
  const p = geo.getAttribute("position"), n = geo.getAttribute("normal");
  if (!p || !n) throw new Error("Для UV нужны позиции и нормали");
  const iso = new Float32Array(p.count * 2), turned = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = Math.abs(n.getZ(i));
    iso[2 * i] = x + 0.37 * z;
    iso[2 * i + 1] = y - 0.53 * z;
    turned[2 * i] = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    turned[2 * i + 1] = z * (1 - w) + Math.hypot(x, y) * w;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(iso, 2));
  geo.setAttribute("uv1", new THREE.BufferAttribute(turned, 2));
  geo.userData.partsLabMaterialUV = true;
}
