import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MAT_DATA } from "../engine/materialData";
import { getMaterial } from "./materials";
import { noiseField } from "./materials/noise";
import { assignMaterialUV } from "./materials/uv";

const zinc = { steel_zinc: [0xbdc5cd, 0.3, 0.12], steel_yzinc: [0xd6b04a, 0.27, 0.2] } as const;

describe("материалы и UV", () => {
  it("предоставляет PBR для всех существующих ID и сохраняет физические плотности", () => {
    for (const [id, data] of Object.entries(MAT_DATA)) {
      expect(getMaterial(id, false).name).toBe(id);
      expect(data.density).toBeGreaterThan(0);
    }
    expect(MAT_DATA.fkm.density).toBe(1.85);
    expect(MAT_DATA.stainless_a2.density).toBe(7.93);
  });
  it.each(Object.entries(zinc))("%s: цинк с микрорельефом, экспорт без шейдера", (id, values) => {
    const preview = getMaterial(id), plain = getMaterial(id, false);
    expect(preview.color.getHex()).toBe(values[0]);
    expect(preview.roughness).toBe(values[1]);
    expect(preview.clearcoat).toBe(values[2]);
    expect(plain.color.equals(preview.color)).toBe(true);
    expect(plain.roughness).toBe(preview.roughness);
    expect(plain.bumpMap).toBeNull();
    expect(plain.customProgramCacheKey()).not.toBe(preview.customProgramCacheKey());
    const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>" };
    preview.onBeforeCompile(shader as never, {} as never);
    expect(shader.fragmentShader).toContain("float microH = microHeight");
    expect(shader.fragmentShader).toContain("normal = normalize(abs(mDet) * normal - mGrad)");
  });
  it("жёлтый цинк сохраняет параметры иризации в PBR-экспорте", () => {
    const m = getMaterial("steel_yzinc", false);
    expect(m.iridescence).toBe(0.35);
    expect(m.iridescenceIOR).toBe(1.5);
    expect(m.iridescenceThicknessMinimum).toBe(180);
    expect(m.iridescenceThicknessMaximum).toBe(520);
  });
  it.each(["turned", "iso"] as const)("%s: шум детерминирован и не однотонен", (kind) => {
    const a = noiseField(kind, 32, 32);
    expect(a).toEqual(noiseField(kind, 32, 32));
    expect(new Set(a).size).toBeGreaterThan(10);
  });
  it("две UV-развёртки доступны на общей геометрии независимо от материала", () => {
    const g = new THREE.BoxGeometry(4, 5, 6);
    assignMaterialUV(g);
    const uv = g.getAttribute("uv"), uv1 = g.getAttribute("uv1");
    expect(uv.count).toBe(g.getAttribute("position").count);
    expect(uv1.count).toBe(uv.count);
    expect(uv.array).not.toEqual(uv1.array);
    assignMaterialUV(g);
    expect(g.getAttribute("uv")).toBe(uv);
    expect(g.getAttribute("uv1")).toBe(uv1);
    g.dispose();
  });
});
