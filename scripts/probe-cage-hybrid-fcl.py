#!/usr/bin/env python3
"""Describe sampled reported pairs; FCL contact may be crossing or tangency."""
import argparse
import importlib.util
import json
from pathlib import Path

import fcl
import numpy as np
import trimesh

spec = importlib.util.spec_from_file_location("cage_audit", Path(__file__).with_name("audit-cage-independent.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("stl", type=Path)
parser.add_argument("audit_json", type=Path)
args = parser.parse_args()
raw = trimesh.load(args.stl, force="mesh", process=False)
mesh = audit.exact_mesh(raw.vertices, raw.faces)
report = next(r for r in json.loads(args.audit_json.read_text())["results"] if r["name"] == "40" and r["variant"] == "hybrid")


def triangle_object(index, scale):
    shift = np.array([index * scale / 100.0, 0.0, 0.0])
    model = fcl.BVHModel(); model.beginModel(3, 1)
    model.addSubModel(mesh.triangles[index] - shift, np.array([[0, 1, 2]], dtype=np.int32))
    model.endModel()
    return model, fcl.CollisionObject(model, fcl.Transform(shift))


rows = []
for i, j in report["fcl_examples"]:
    t = mesh.triangles[[i, j]]
    nearest = float(np.linalg.norm(t[0][:, None, :] - t[1][None, :, :], axis=2).min())
    hits = []
    for scale in (0, 1, 100):
        a, b = triangle_object(i, scale), triangle_object(j, scale)
        hits.append(bool(fcl.collide(a[1], b[1], fcl.CollisionRequest(), fcl.CollisionResult())))
    rows.append({"faces": [i, j], "vertices_mm": t.tolist(), "areas_mm2": mesh.area_faces[[i, j]].tolist(), "nearest_vertices_mm": nearest, "normal_dot": float(np.dot(mesh.face_normals[i], mesh.face_normals[j])), "fcl_contacts_for_translation_scale_0_1_100": hits})
print(json.dumps({"note": "Face IDs refer to exact-coordinate reconstruction of the exported STL. Same FCL engine; not proof of penetration versus tangency.", "sampled_pairs": rows}, indent=2))
