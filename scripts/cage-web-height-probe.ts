/* Изменение только экспериментальной коробки: отдельный фактор на тестовой сетке. */
import type * as THREE from "three";

export type WebHeightProbe = "baseline" | "top-aligned" | "bottom-up" | "bottom-down";
export function adjustWebHeight(g: THREE.BufferGeometry, ztop: number, probe: WebHeightProbe): void {
  if (probe === "baseline") return;
  if (!Number.isFinite(ztop)) throw new Error("Неконечная высота");
  const p = g.getAttribute("position");
  if (!p || p.count === 0) throw new Error("Пустая геометрия");
  const levels = [...new Set(Array.from({ length: p.count }, (_, i) => p.getZ(i)))].sort((a, b) => a-b);
  if (levels.length !== 2) throw new Error("Ожидались ровно две z-плоскости коробки");
  const [lo, hi] = levels;
  const bottom = probe === "bottom-up" ? Math.fround(lo + 0.001) : probe === "bottom-down" ? Math.fround(lo - 0.001) : lo;
  const top = probe === "top-aligned" ? Math.fround(ztop) : hi;
  if (!(bottom < top)) throw new Error("Высота коробки неположительна");
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) === lo ? bottom : top);
  p.needsUpdate = true;
}
