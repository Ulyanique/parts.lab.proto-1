import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MAT_DATA } from "../engine/materialData";
import { getMaterial } from "./materials";
import { patchSurfaceShader } from "./materials/surface";
import { buildStudio, STUDIO_DOME } from "./materials/studio";

const zinc = { steel_zinc: [0xbdc5cd, 0.3, 0.12], steel_yzinc: [0xcdb56e, 0.27, 0.2] } as const;
const vertex = "#include <common>\n#include <begin_vertex>";
const fragment = "#include <common>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>";

describe("материалы и студия", () => {
  it("предоставляет PBR для всех существующих ID и сохраняет физические плотности", () => {
    for (const [id, data] of Object.entries(MAT_DATA)) {
      expect(getMaterial(id, false).name).toBe(id);
      expect(data.density).toBeGreaterThan(0);
    }
    expect(MAT_DATA.fkm.density).toBe(1.85);
    expect(MAT_DATA.stainless_a2.density).toBe(7.93);
  });
  it.each(Object.entries(zinc))("%s: микрорельеф в предпросмотре, экспорт без шейдера", (id, values) => {
    const preview = getMaterial(id), plain = getMaterial(id, false);
    expect(preview.color.getHex()).toBe(values[0]);
    expect(preview.roughness).toBe(values[1]);
    expect(preview.clearcoat).toBe(values[2]);
    expect(plain.color.equals(preview.color)).toBe(true);
    expect(plain.roughness).toBe(preview.roughness);
    expect(plain.bumpMap).toBeNull();
    expect(plain.customProgramCacheKey()).not.toBe(preview.customProgramCacheKey());
    const shader = { uniforms: {}, vertexShader: vertex, fragmentShader: fragment };
    preview.onBeforeCompile(shader as never, {} as never);
    expect(shader.fragmentShader).toContain("float sGrain = 0.0");
    expect(shader.fragmentShader).toContain("normal = normalize(abs(sDet) * normal - sGrad)");
    expect(shader.fragmentShader).toContain("mix(iridescenceThicknessMinimum, iridescenceThicknessMaximum, sFilm)");
  });
  it("контролирует точки вставки при обновлении three.js", () => {
    expect(() => patchSurfaceShader(vertex, fragment)).not.toThrow();
    expect(() => patchSurfaceShader(vertex, fragment.replace("#include <normal_fragment_maps>", ""))).toThrow();
  });
  it("жёлтый цинк сохраняет параметры иризации в PBR-экспорте", () => {
    const m = getMaterial("steel_yzinc", false);
    expect(m.iridescence).toBe(0.5);
    expect(m.iridescenceIOR).toBe(1.5);
    expect(m.iridescenceThicknessMinimum).toBe(300);
    expect(m.iridescenceThicknessMaximum).toBe(420);
  });
  it("подшипниковая сталь и латунь используют новый визуальный стиль", () => {
    expect(getMaterial("bearing_steel", false).roughness).toBe(0.26);
    expect(getMaterial("brass", false).color.getHex()).toBe(0xd9bf7c);
  });
  it("студия имеет освещённый купол и мягкие панели", () => {
    const scene = buildStudio();
    expect(scene.children).toHaveLength(12);
    expect(STUDIO_DOME.horizon[0]).toBeGreaterThan(0.2);
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
  });
});
