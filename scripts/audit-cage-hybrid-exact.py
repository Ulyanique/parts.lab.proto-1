#!/usr/bin/env python3
"""Independently classify all exact-AABB candidates for a selected STL, excluding shared vertices.

Triangle arithmetic is rational over exact binary STL Float32 values. FCL is compared
only as a second detector; solid-volume semantics and excluded pairs are not assessed.
"""
import argparse
import hashlib
import importlib.util
import json
from collections import Counter
from pathlib import Path

import fcl
import numpy as np
import trimesh
from triangle_intersection_exact import classify

spec = importlib.util.spec_from_file_location("cage_audit", Path(__file__).with_name("audit-cage-independent.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def fcl_pairs(mesh):
    faces, vertices = mesh.faces, mesh.vertices
    objects, models = [], []
    for i, face in enumerate(faces):
        shift = np.array([i / 100.0, 0.0, 0.0])
        model = fcl.BVHModel(); model.beginModel(3, 1)
        model.addSubModel(np.asarray(vertices[face] - shift, dtype=np.float64), np.array([[0, 1, 2]], dtype=np.int32))
        model.endModel(); models.append(model)
        objects.append(fcl.CollisionObject(model, fcl.Transform(shift)))
    manager = fcl.DynamicAABBTreeCollisionManager(); manager.registerObjects(objects); manager.setup()
    hits = set(); request = fcl.CollisionRequest()
    def test(a, b, _):
        i, j = round(a.getTranslation()[0] * 100), round(b.getTranslation()[0] * 100)
        if set(faces[i]).intersection(faces[j]): return False
        if fcl.collide(a, b, request, fcl.CollisionResult()): hits.add(tuple(sorted((int(i), int(j)))))
        return False
    manager.collide(None, test)
    return hits


def candidates(mesh):
    # Float64 bounds are exact min/max of finite binary Float32 vertices. No padding or arithmetic transforms.
    boxes = mesh.triangles; low, high = boxes.min(axis=1), boxes.max(axis=1)
    order = np.argsort(low[:, 0], kind="stable")
    faces = mesh.faces
    for pos, i in enumerate(order):
        following = order[pos+1:]
        end = np.searchsorted(low[order, 0], high[i, 0], side="right") - pos - 1
        js = following[:max(0, end)]
        mask = (low[js, 1] <= high[i, 1]) & (high[js, 1] >= low[i, 1]) & (low[js, 2] <= high[i, 2]) & (high[js, 2] >= low[i, 2])
        for j in js[mask]:
            if not set(faces[i]).intersection(faces[j]): yield tuple(sorted((int(i), int(j))))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stl", type=Path)
    parser.add_argument("--raw", type=Path, help="Optional STL before repair, for exact triangle-coordinate comparison")
    args = parser.parse_args()
    raw = trimesh.load(args.stl, force="mesh", process=False)
    mesh = audit.exact_mesh(raw.vertices, raw.faces)
    if np.any(mesh.area_faces == 0): raise ValueError("Degenerate faces not supported")
    fcl_hits = fcl_pairs(mesh)
    rows, candidate_count, counts = [], 0, Counter()
    for i, j in candidates(mesh):
        candidate_count += 1
        result = classify(mesh.triangles[i], mesh.triangles[j])
        kind = result["kind"]
        counts[kind] += 1
        if kind != "disjoint" or (i, j) in fcl_hits:
            t = mesh.triangles[[i, j]]
            result["points_rational"] = [[str(v) for v in p] for p in result.get("points", [])]
            result["points_mm"] = [[float(v) for v in p] for p in result.pop("points", [])]
            rows.append({"faces": [i, j], "fcl_hit": (i, j) in fcl_hits, "vertices_mm": t.tolist(), "areas_mm2": mesh.area_faces[[i,j]].tolist(), "nearest_vertices_mm": float(np.linalg.norm(t[0][:, None, :] - t[1][None, :, :], axis=2).min()), **result})
    exact_pairs = {tuple(row["faces"]) for row in rows if row["kind"] != "disjoint"}
    data = {"stl_sha256": hashlib.sha256(args.stl.read_bytes()).hexdigest(), "faces": len(mesh.faces), "candidate_pairs": candidate_count, "classification_counts": dict(counts), "fcl_pair_count": len(fcl_hits), "exact_contact_pairs": len(exact_pairs), "fcl_only": len(fcl_hits - exact_pairs), "exact_only": len(exact_pairs - fcl_hits), "limitations": "Closed triangles, exact Float32 STL coordinates and exact AABB; excludes pairs sharing a vertex; no volumetric conclusion, tolerance or full-manifold certificate.", "pairs": rows}
    if args.raw:
        before = trimesh.load(args.raw, force="mesh", process=False)
        def tri_key(tri): return tuple(sorted(tuple(p) for p in tri))
        raw_faces = {tri_key(t) for t in before.triangles}
        involved = {i for pair in exact_pairs for i in pair}
        present = sorted(i for i in involved if tri_key(mesh.triangles[i]) in raw_faces)
        data["raw_comparison"] = {"raw_stl_sha256": hashlib.sha256(args.raw.read_bytes()).hexdigest(), "involved_distinct_faces": len(involved), "identical_coordinate_faces_present_in_raw": len(present), "missing_repaired_face_ids": sorted(involved - set(present)), "note": "Identical coordinate triples occur in raw STL; orientation, original face identity and internal CSG precision are not inferred."}
    print(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == "__main__": main()
