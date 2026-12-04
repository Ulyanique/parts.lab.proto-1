import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { registry } from "../catalog";
import { buildPart, defaultParams, resolveScope } from "./build";
import { validateCageParameters } from "./cageParameters";
import { ev } from "./expr";

describe("необходимые условия приближённого сепаратора", () => {
  const valid = { dm: 33.5, Dw: 7.938, Z: 8 };
  it("проверяет конечные положительные размеры и целое число карманов", () => {
    expect(() => validateCageParameters(valid)).not.toThrow();
    for (const dm of [0, -1, Infinity, NaN]) expect(() => validateCageParameters({ ...valid, dm })).toThrow("конечными положительными");
    for (const Z of [4, 5.5, 25, NaN]) expect(() => validateCageParameters({ ...valid, Z })).toThrow("целым числом");
    for (const heightLimit of [-1, Infinity, NaN]) expect(() => validateCageParameters({ ...valid, heightLimit })).toThrow("ограничение высоты");
  });
  it("отклоняет нулевой и отрицательный внутренний радиус профиля", () => {
    expect(() => validateCageParameters({ dm: 2.6, Dw: 10, Z: 5 })).toThrow("радиус кольца");
    expect(() => validateCageParameters({ dm: 5, Dw: 30, Z: 5 })).toThrow("радиус кольца");
  });
  it("отклоняет касание и пересечение шариков, но не гарантирует корректность сепаратора", () => {
    const dm = 20, Z = 8, chord = dm * Math.sin(Math.PI / Z);
    expect(() => validateCageParameters({ dm, Z, Dw: chord })).toThrow("шарики соприкасаются");
    expect(() => validateCageParameters({ dm, Z, Dw: chord + 0.001 })).toThrow("шарики соприкасаются");
    expect(() => validateCageParameters({ dm, Z, Dw: chord - 0.001 })).not.toThrow();
  });
  it("применяется к прямой сборке, включая дробное Z из ссылки/API", () => {
    const cage = registry.brg_cage;
    expect(() => buildPart(cage, { ...valid, Z: 7.5 }, registry)).toThrow("целым числом");
    expect(() => buildPart(cage, { ...valid, dm: 5, Dw: 30 }, registry)).toThrow("радиус кольца");
  });
  it("отклоняет распад сетки на компоненты при ранее проходивших условиях параметров", () => {
    const dm = 40, Z = 24, Dw = dm * Math.sin(Math.PI / Z) * 0.999;
    expect(() => validateCageParameters({ dm, Dw, Z })).not.toThrow();
    expect(() => buildPart(registry.brg_cage, { dm, Dw, Z }, registry)).toThrow("сетка распалась на 25 компонентов");
  }, 30_000);
  it("все табличные подшипники проходят эти необходимые условия", () => {
    const bearing = registry.brg_6000, cage = registry.brg_cage;
    const entry = bearing.assembly!.find((part) => part.part === cage.id)!;
    for (const size of Object.keys(bearing.table!)) for (const seal of ["none", "zz", "2rs"]) {
      const { scope } = resolveScope(bearing, { ...defaultParams(bearing), size, seal });
      const args = Object.fromEntries(Object.entries(entry.params!).map(([key, value]) => [key, ev(value, scope)]));
      expect(() => validateCageParameters(args), `${size} ${seal}`).not.toThrow();
    }
  });
  it("освобождает созданные уникальные геометрии при ошибке следующего компонента", () => {
    const spy = vi.spyOn(THREE.BufferGeometry.prototype, "dispose");
    try {
      const def = structuredClone(registry.brg_6000);
      def.assembly = [
        { name: "Шайба", part: "iso7089", array: { count: 2 } },
        { name: "Сепаратор", part: "brg_cage", params: { dm: 5, Dw: 30, Z: 5 } },
      ];
      expect(() => buildPart(def, {}, registry)).toThrow("радиус кольца");
      expect(spy).toHaveBeenCalledTimes(1);
    } finally { spy.mockRestore(); }
  });
});
