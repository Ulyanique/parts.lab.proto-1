import { describe, expect, it } from "vitest";
import { registry } from "../catalog";
import { defaultParams } from "../engine/build";
import { buildHash, readUrl } from "./url";

describe("адрес страницы", () => {
  it("читает деталь и параметры", () => {
    const s = readUrl("#iso4017?size=M8&length=30", registry, "iso7089");
    expect(s.partId).toBe("iso4017");
    expect(s.store.iso4017).toEqual({ size: "M8", length: 30 });
  });

  it("неизвестная деталь заменяется запасной", () => {
    expect(readUrl("#нет-такой", registry, "iso7089").partId).toBe("iso7089");
    expect(readUrl("", registry, "нет-такой").partId).toBe(Object.keys(registry)[0]);
  });

  it("параметры чужой детали игнорируются", () => {
    expect(readUrl("#iso7089?length=30", registry, "iso4017").store).toEqual({});
  });

  it("ссылка содержит только отличные от умолчания параметры", () => {
    const def = registry.iso4017;
    const defaults = defaultParams(def);
    expect(buildHash(def, defaults)).toBe("#iso4017");
    expect(buildHash(def, { ...defaults, size: "M8", length: 40 })).toBe("#iso4017?size=M8&length=40");
  });

  it("чтение и запись согласованы", () => {
    const def = registry.iso4017;
    const params = { ...defaultParams(def), size: "M8", length: 40 };
    const s = readUrl(buildHash(def, params), registry, "iso7089");
    expect(s.partId).toBe("iso4017");
    expect(s.store.iso4017).toEqual({ size: "M8", length: 40 });
  });
  it("внутренние параметры не раскрываются в URL и не считываются из него", () => {
    const def = registry.brg_cage;
    expect(buildHash(def, { ...defaultParams(def), heightLimit: 1 })).toBe("#brg_cage");
    expect(readUrl("#brg_cage?heightLimit=1&Z=10", registry, "iso4017").store.brg_cage).toEqual({ Z: 10 });
  });

});
