#!/usr/bin/env python3
"""Независимый аудит временных STL source/guard; анализатор не исправляет сетки.
FCL пропускает пары с общими вершинами; нулевой результат не доказывает отсутствие пересечений.
"""
import argparse
import contextlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import trimesh

spec = importlib.util.spec_from_file_location("cage_audit", Path(__file__).with_name("audit-cage-independent.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("directory", type=Path)
args = parser.parse_args()
directory = args.directory.resolve()
manifest = json.loads((directory / "manifest.json").read_text())
with contextlib.redirect_stdout(sys.stderr):
    audit.controls()
results = []
for entry in manifest:
    target = (directory / entry["filename"]).resolve()
    if target.parent != directory:
        raise ValueError("Некорректный путь в manifest")
    raw = trimesh.load(target, force="mesh", process=False)
    mesh = audit.exact_mesh(raw.vertices, raw.faces)
    collisions, broad, examples = audit.collision_pairs(mesh)
    report = {
        "name": entry["name"], "variant": entry["variant"], "vertices": len(mesh.vertices), "faces": len(mesh.faces),
        "watertight": bool(mesh.is_watertight), "winding_consistent": bool(mesh.is_winding_consistent),
        "positive_volume": bool(mesh.is_volume), "volume": float(mesh.volume),
        "surface_components": len(trimesh.graph.connected_components(mesh.face_adjacency, nodes=np.arange(len(mesh.faces)))),
        "bad_vertex_links": audit.bad_vertex_links(mesh), "zero_area_faces": int(np.count_nonzero(mesh.area_faces == 0)),
        "fcl_nonadjacent_pairs": collisions, "broadphase_pairs": broad, "fcl_examples": examples,
    }
    report["passes_selected_checks"] = (report["watertight"] and report["winding_consistent"] and report["positive_volume"] and
        report["surface_components"] == 1 and report["bad_vertex_links"] == 0 and report["zero_area_faces"] == 0 and collisions == 0)
    results.append(report)
print(json.dumps({"trimesh": trimesh.__version__, "controls": "passed", "results": results}, indent=2))
if not all(r["passes_selected_checks"] for r in results):
    sys.exit(1)
