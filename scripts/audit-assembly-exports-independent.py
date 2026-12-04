#!/usr/bin/env python3
"""Trimesh/FCL audit of saved production browser exports and experimental assembly exports.

This checks selected models, not mechanical compliance or a complete intersection proof.
"""
import argparse
import importlib.util
import json
from pathlib import Path

import fcl
import numpy as np
import trimesh
from scipy.spatial import cKDTree

spec = importlib.util.spec_from_file_location('cage_audit', Path(__file__).with_name('audit-cage-independent.py'))
cage_audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cage_audit)


def max_nearest(a, b):
    return max(float(cKDTree(a).query(b, workers=1)[0].max()), float(cKDTree(b).query(a, workers=1)[0].max()))


def load(directory, name):
    doc = json.loads((directory / f'{name}.json').read_text())
    stl = trimesh.load(directory / f'{name}.stl', force='mesh', process=False)
    scene = trimesh.load(directory / f'{name}.glb', force='scene', process=False)
    assert doc['part'] == 'brg_6000' and doc['units'] == 'mm'
    assert len(scene.graph.nodes_geometry) == sum(part['count'] for part in doc['bodies'])
    meshes = {}
    # GLB is Y-up metres. Invert the exporter's rotation and scale back to Z-up mm.
    y_up_to_z_mm = np.array([[1000, 0, 0, 0], [0, 0, -1000, 0], [0, 1000, 0, 0], [0, 0, 0, 1]], dtype=float)
    for node in scene.graph.nodes_geometry:
        transform, geom = scene.graph[node]
        mesh = scene.geometry[geom].copy()
        expected_material = 'steel_plain' if node == 'Сепаратор' else ('nbr' if node.startswith('Уплотнение') else 'bearing_steel')
        assert mesh.visual.material.name == expected_material, (name, node, mesh.visual.material.name)
        mesh.apply_transform(y_up_to_z_mm @ transform)
        assert node not in meshes
        meshes[node] = mesh
    assert 'Сепаратор' in meshes
    all_mesh = trimesh.util.concatenate(list(meshes.values()))
    size = np.array(doc['bounding_box_mm'])
    assert np.allclose(stl.extents, size, atol=0.001, rtol=0), (name, stl.extents, size)
    assert np.allclose(all_mesh.extents, size, atol=0.001, rtol=0), (name, all_mesh.extents, size)
    assert np.allclose(size, [doc['dimensions']['D'], doc['dimensions']['D'], doc['dimensions']['B']], atol=0.001, rtol=0)
    assert abs(stl.volume - doc['volume_mm3']) < max(0.01, doc['volume_mm3'] * 2e-6)
    assert abs(all_mesh.volume - doc['volume_mm3']) < max(0.01, doc['volume_mm3'] * 2e-6)
    assert len(stl.faces) == len(all_mesh.faces)
    # GLB may contain unreferenced vertices; STL stores only the indexed triangles.
    surface_distance = max_nearest(stl.vertices[stl.faces.reshape(-1)], all_mesh.vertices[all_mesh.faces.reshape(-1)])
    assert surface_distance < 0.0002, (name, surface_distance)
    # Independent position check: every ball centre is on the expected pitch circle and z=0.
    balls = [m for key, m in meshes.items() if key.startswith('Шарик ')]
    assert len(balls) == doc['dimensions']['Z']
    centres = np.array([m.bounds.mean(axis=0) for m in balls])
    assert np.allclose(np.linalg.norm(centres[:, :2], axis=1), doc['dimensions']['dm'] / 2, atol=0.001, rtol=0)
    assert np.allclose(centres[:, 2], 0, atol=0.001, rtol=0)
    return doc, stl, meshes, surface_distance


def contacts(meshes):
    """FCL mesh-vs-mesh surfaces only, not volumetric containment."""
    objects = []
    for name, mesh in meshes.items():
        model = fcl.BVHModel()
        model.beginModel(len(mesh.vertices), len(mesh.faces))
        model.addSubModel(np.asarray(mesh.vertices, dtype=np.float64), np.asarray(mesh.faces, dtype=np.int32))
        model.endModel()
        objects.append((name, model, fcl.CollisionObject(model)))
    pairs = []
    for i, (first, _, a) in enumerate(objects):
        for second, _, b in objects[i + 1:]:
            result = fcl.CollisionResult()
            if fcl.collide(a, b, fcl.CollisionRequest(), result):
                pairs.append([first, second])
    return pairs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('production', type=Path)
    parser.add_argument('candidate', type=Path)
    args = parser.parse_args()
    cases = ['6000-none', '6000-2rs', '6300-2rs', '6308-none']
    cage_audit.controls()
    box = trimesh.creation.box(); overlap = box.copy(); overlap.apply_translation([0.5, 0, 0])
    separate = box.copy(); separate.apply_translation([3, 0, 0])
    enclosed = trimesh.creation.box(extents=[0.5, 0.5, 0.5])
    assert contacts({'a': box, 'b': overlap}) == [['a', 'b']]
    assert contacts({'a': box, 'b': separate}) == []
    # Explicitly demonstrate this surface test's containment blind spot.
    assert contacts({'a': box, 'b': enclosed}) == []
    print('Контроли FCL двух тел: пересечение и раздельные тела; вложенность поверхностным тестом не обнаружена.', flush=True)
    worst, flagged = 0, []
    for name in cases:
        original = load(args.production, name)
        candidate = load(args.candidate, name)
        assert original[0]['parameters'] == candidate[0]['parameters']
        assert set(original[2]) == set(candidate[2])
        for node in original[2]:
            if node == 'Сепаратор':
                continue
            assert max_nearest(original[2][node].vertices, candidate[2][node].vertices) < 1e-8, (name, node)
        cage = candidate[2]['Сепаратор']
        m = cage_audit.exact_mesh(cage.vertices, cage.faces)
        pairs, _, _ = cage_audit.collision_pairs(m)
        assert m.is_watertight and m.is_winding_consistent and m.is_volume
        assert len(trimesh.graph.connected_components(m.face_adjacency, nodes=np.arange(len(m.faces)))) == 1
        assert cage_audit.bad_vertex_links(m) == 0 and pairs == 0
        old = original[2]['Сепаратор']
        old_mesh = cage_audit.exact_mesh(old.vertices, old.faces)
        old_links = cage_audit.bad_vertex_links(old_mesh)
        candidate_contacts = contacts(candidate[2])
        current_contacts = contacts(original[2])
        if candidate_contacts:
            flagged.append((name, candidate_contacts))
        worst = max(worst, original[3], candidate[3])
        print(f'{name}: тел={len(candidate[2])}, STL/GLB вершинное расстояние={candidate[3]:.9g} мм, FCL контакты production={current_contacts}, кандидат={candidate_contacts}; сепаратор текущий watertight={old_mesh.is_watertight}, bad_vertex_links={old_links}; кандидат прошёл критерии')
    normal = load(args.production, '6000-2rs')
    for suffix in ['fallback', 'csp']:
        fallback = load(args.production, f'6000-2rs-{suffix}')
        assert normal[0] == fallback[0]
        assert max_nearest(normal[1].vertices, fallback[1].vertices) < 1e-8
        assert set(normal[2]) == set(fallback[2])
        for node in normal[2]:
            assert max_nearest(normal[2][node].vertices, fallback[2][node].vertices) < 1e-8
    print(f'Worker/fallback/CSP 6000-2rs: JSON, координаты STL и GLB совпали; максимум расстояния STL/GLB в основных случаях = {worst:.9g} мм.')
    print('FCL проверяет пересечения поверхностей и не доказывает отсутствия вложенных тел, допустимости контактов или самопересечений с общими вершинами.')
    if flagged:
        raise SystemExit(f'FCL обнаружил контактные пары кандидата: {flagged}')


if __name__ == '__main__':
    main()
