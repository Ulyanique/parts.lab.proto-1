#!/usr/bin/env python3
"""Independent audit of actual downloads from the isolated integration-test app."""
import argparse
import importlib.util
from pathlib import Path

import numpy as np
import trimesh

spec = importlib.util.spec_from_file_location('assembly_audit', Path(__file__).with_name('audit-assembly-exports-independent.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def cage_check(mesh):
    mesh = audit.cage_audit.exact_mesh(mesh.vertices, mesh.faces)
    pairs, _, _ = audit.cage_audit.collision_pairs(mesh)
    assert mesh.is_watertight and mesh.is_winding_consistent and mesh.is_volume
    assert audit.cage_audit.bad_vertex_links(mesh) == 0 and pairs == 0
    assert len(trimesh.graph.connected_components(mesh.face_adjacency, nodes=np.arange(len(mesh.faces)))) == 1
    return mesh


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    directory = parser.parse_args().directory
    audit.cage_audit.controls()
    current = audit.load(directory, 'bearing-worker-current')
    experimental = audit.load(directory, 'bearing-worker-experimental')
    fallback = audit.load(directory, 'bearing-fallback-experimental')
    assert current[0]['parameters'] == experimental[0]['parameters'] == fallback[0]['parameters']
    assert set(current[2]) == set(experimental[2]) == set(fallback[2])
    for node in current[2]:
        if node != 'Сепаратор':
            assert audit.max_nearest(current[2][node].vertices, experimental[2][node].vertices) < 1e-8, node
        assert audit.max_nearest(experimental[2][node].vertices, fallback[2][node].vertices) < 1e-8, node
    assert not audit.contacts(experimental[2])
    cage = cage_check(experimental[2]['Сепаратор'])
    old = audit.cage_audit.exact_mesh(current[2]['Сепаратор'].vertices, current[2]['Сепаратор'].faces)
    assert not old.is_watertight
    assert audit.max_nearest(experimental[1].vertices, fallback[1].vertices) < 1e-8
    cage_stl = trimesh.load(directory / 'cage-worker-experimental.stl', force='mesh', process=False)
    standalone = cage_check(cage_stl)
    old_stl = trimesh.load(directory / 'cage-worker-current.stl', force='mesh', process=False)
    old_stl = audit.cage_audit.exact_mesh(old_stl.vertices, old_stl.faces)
    assert not old_stl.is_watertight
    print(f'6000/2RS: production-like UI, {len(experimental[2])} тел, текущий сепаратор watertight={old.is_watertight}, кандидат watertight={cage.is_watertight}; FCL контактов поверхностей между телами 0.')
    print(f'Отдельный сепаратор: STL текущий граней={len(old_stl.faces)}, кандидат={len(standalone.faces)}, watertight={standalone.is_watertight}.')
    print(f'Кандидат: STL/GLB расстояние использованных вершин {experimental[3]:.9g} мм; координаты Worker и fallback совпадают с допуском 1e-8 мм.')
    print('Проверка FCL не обнаруживает вложенность и пропускает пары с общей вершиной; здесь только одна сборка и один отдельный сепаратор.')


if __name__ == '__main__':
    main()
