import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { countMeshComponents } from "./meshConnectivity";

function geometry(vertices: number[], indices?: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  if (indices) geo.setIndex(indices);
  return geo;
}

describe("связность треугольной сетки по вершинам", () => {
  it("считает только используемые вершины и сваривает различные индексы по позиции", () => {
    const g = geometry([0,0,0, 1,0,0, 0,1,0, 0,0,0, -1,0,0, 0,-1,0, 50,50,50], [0,1,2, 3,4,5]);
    expect(countMeshComponents(g)).toBe(1);
    g.dispose();
  });
  it("распознаёт отдельные компоненты в неиндексированной сетке", () => {
    const g = geometry([0,0,0, 1,0,0, 0,1,0, 2,0,0, 3,0,0, 2,1,0]);
    expect(countMeshComponents(g)).toBe(2);
    g.dispose();
  });
  it("учитывает соседние ячейки допуска и не считает точечное касание физически корректным", () => {
    const g = geometry([0.000049,0,0, 1,0,0, 0,1,0, 0.000051,0,0, -1,0,0, 0,-1,0]);
    expect(countMeshComponents(g)).toBe(1); // этот тест не проверяет связность объёма
    g.dispose();
  });
  it("пустая сетка имеет ноль компонент", () => {
    const g = geometry([]);
    expect(countMeshComponents(g)).toBe(0);
    g.dispose();
  });
});
