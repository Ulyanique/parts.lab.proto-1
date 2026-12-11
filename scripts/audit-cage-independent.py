#!/usr/bin/env python3
"""Независимый аудит бинарных STL: exact-coordinate topology (trimesh) и выборочный класс столкновений (FCL).

Не ремонтирует сетки и не гарантирует отсутствие самопересечений: пары треугольников
с общей вершиной пропускаются; касания/копланарность и численные случаи зависят от FCL.
"""
import argparse
import json
import time
from pathlib import Path

import fcl
import numpy as np
import trimesh


def exact_mesh(vertices, faces):
    """Объединяет только побитно равные координаты STL; никакой допуск или ремонт не применяются."""
    unique, mapping = np.unique(np.asarray(vertices), axis=0, return_inverse=True)
    return trimesh.Trimesh(vertices=unique, faces=mapping[np.asarray(faces)], process=False)


def bad_vertex_links(mesh):
    """Для замкнутой 2-manifold-сетки link каждой вершины должен быть одним циклом."""
    links = [[] for _ in range(len(mesh.vertices))]
    for a, b, c in mesh.faces:
        links[a].append((b, c)); links[b].append((c, a)); links[c].append((a, b))
    invalid = 0
    for edges in links:
        if not edges:
            continue
        neighbors = {}
        for a, b in edges:
            neighbors.setdefault(a, []).append(b)
            neighbors.setdefault(b, []).append(a)
        if any(len(v) != 2 for v in neighbors.values()):
            invalid += 1
            continue
        stack = [next(iter(neighbors))]
        seen = set()
        while stack:
            vertex = stack.pop()
            if vertex in seen:
                continue
            seen.add(vertex)
            stack.extend(neighbors[vertex])
        if len(seen) != len(neighbors):
            invalid += 1
    return invalid


def collision_pairs(mesh):
    """FCL BVH на каждом треугольнике, broad-phase по всей сетке; общие вершины исключены."""
    faces, vertices = mesh.faces, mesh.vertices
    objects = []
    models = []
    for i, face in enumerate(faces):
        # FCL callback создаёт новые Python-обёртки; перевод позволяет восстановить ID.
        # Локальные координаты компенсируются трансформацией, мировая форма не меняется.
        shift = np.array([i / 100.0, 0.0, 0.0])
        model = fcl.BVHModel()
        model.beginModel(3, 1)
        model.addSubModel(np.asarray(vertices[face] - shift, dtype=np.float64), np.array([[0, 1, 2]], dtype=np.int32))
        model.endModel()
        models.append(model)  # lifetime до завершения broad-phase
        objects.append(fcl.CollisionObject(model, fcl.Transform(shift)))
    manager = fcl.DynamicAABBTreeCollisionManager()
    manager.registerObjects(objects)
    manager.setup()
    count, broad = 0, 0
    examples = []
    request = fcl.CollisionRequest()

    def test(first, second, _):
        nonlocal count, broad
        broad += 1
        i = round(first.getTranslation()[0] * 100)
        j = round(second.getTranslation()[0] * 100)
        if set(faces[i]).intersection(faces[j]):
            return False
        result = fcl.CollisionResult()
        if fcl.collide(first, second, request, result):
            count += 1
            if len(examples) < 5:
                examples.append([int(i), int(j)])
        return False

    manager.collide(None, test)
    return count, broad, examples


def controls():
    box = trimesh.creation.box()
    assert box.is_watertight and box.is_winding_consistent and box.is_volume
    assert bad_vertex_links(box) == 0 and collision_pairs(box)[0] == 0
    inverted = box.copy(); inverted.invert()
    assert inverted.is_watertight and inverted.is_winding_consistent and not inverted.is_volume
    disjoint = box.copy(); disjoint.apply_translation([3, 0, 0])
    two = trimesh.util.concatenate([box, disjoint])
    assert len(trimesh.graph.connected_components(two.face_adjacency, nodes=np.arange(len(two.faces)))) == 2
    vertices = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0.2, 0.2, -1], [0.2, 0.2, 1], [0.8, 0.2, 0]])
    crossing = exact_mesh(vertices, np.array([[0, 1, 2], [3, 4, 5]]))
    assert collision_pairs(crossing)[0] == 1, "FCL не обнаружил контрольное пересечение"
    second = box.copy(); second.apply_translation([1, 1, 1])
    touching = trimesh.util.concatenate([box, second])
    touching = exact_mesh(touching.vertices, touching.faces)
    assert bad_vertex_links(touching) > 0, "Точечное касание не распознано проверкой link"
    print("Контроли: коробка, инверсия, два тела, пересекающиеся треугольники и точечное касание прошли.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="каталог из npm run audit:cage:export")
    args = parser.parse_args()
    directory = args.directory.resolve()
    manifest = json.loads((directory / "manifest.json").read_text())
    controls()
    rejected, failures, checked, current_report = [], [], 0, None
    started = time.monotonic()
    for entry in manifest:
        if entry.get("error"):
            rejected.append(entry["name"])
            if entry["name"] not in {"boundary-40-24-0.98", "boundary-100-24-0.98"} or "25 компонентов" not in entry["error"]:
                failures.append({"name": entry["name"], "error": entry["error"]})
            continue
        file = (directory / entry["file"]).resolve()
        if file.parent != directory:
            raise ValueError("Недопустимый путь в manifest")
        raw = trimesh.load(file, force="mesh", process=False)
        mesh = exact_mesh(raw.vertices, raw.faces)
        collisions, broad, examples = collision_pairs(mesh)
        report = {
            "name": entry["name"], "implementation": entry["implementation"],
            "vertices": len(mesh.vertices), "faces": len(mesh.faces),
            "watertight": bool(mesh.is_watertight), "winding_consistent": bool(mesh.is_winding_consistent),
            "positive_volume": bool(mesh.is_volume), "volume": float(mesh.volume),
            "surface_components": len(trimesh.graph.connected_components(mesh.face_adjacency, nodes=np.arange(len(mesh.faces)))),
            "bad_vertex_links": bad_vertex_links(mesh), "zero_area_faces": int(np.count_nonzero(mesh.area_faces == 0)),
            "fcl_nonadjacent_pairs": collisions, "broadphase_pairs": broad, "fcl_examples": examples,
        }
        if entry["implementation"] == "current":
            current_report = report
        else:
            checked += 1
            if not (report["watertight"] and report["winding_consistent"] and report["positive_volume"] and
                    report["surface_components"] == 1 and report["bad_vertex_links"] == 0 and
                    report["zero_area_faces"] == 0 and report["fcl_nonadjacent_pairs"] == 0):
                failures.append(report)
                print("Отклонение:", json.dumps(report, ensure_ascii=False), flush=True)
    if len(manifest) != 131 or set(rejected) != {"boundary-40-24-0.98", "boundary-100-24-0.98"}:
        failures.append({"error": "Неполный набор или неожиданные отказы", "manifest_count": len(manifest), "rejected": rejected})
    print("Текущий default:", json.dumps(current_report, ensure_ascii=False))
    print(f"Кандидат: проверено {checked}; отклонений {len(failures)}; ожидаемых отказов {len(rejected)}; {time.monotonic()-started:.1f} с.")
    print("Нулевой результат FCL не доказывает отсутствия всех самопересечений; см. описание алгоритма и исключений.")
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
