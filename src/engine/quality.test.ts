import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { inspectMeshQuality } from "./quality";
import type { BuildResult } from "./types";

function model(bodies: { name: string; geo: THREE.BufferGeometry }[]): BuildResult {
  return { bodies } as unknown as BuildResult;
}

describe("диагностика качества сетки", () => {
  it("не сообщает об ошибке у замкнутого куба", () => {
    expect(inspectMeshQuality(model([{ name: "куб", geo: new THREE.BoxGeometry(1, 1, 1) }]))).toEqual([]);
  });
  it("сообщает открытые рёбра и учитывает общую геометрию один раз", () => {
    const plane = new THREE.PlaneGeometry(1, 1);
    expect(inspectMeshQuality(model([{ name: "пластина", geo: plane }, { name: "копия", geo: plane }]))).toEqual([
      { body: "пластина", open: 4, multi: 0, degenerate: 0, twins: 0 },
    ]);
  });
  it("показывает вырожденный треугольник после контрольной сварки", () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 0, 0], 3));
    expect(inspectMeshQuality(model([{ name: "дефект", geo: g }]))).toEqual([
      { body: "дефект", open: 0, multi: 0, degenerate: 1, twins: 0 },
    ]);
  });
});
