#!/usr/bin/env python3
"""FCL surface-only check of isolated bearing assemblies; no containment proof."""
import argparse
import json
from pathlib import Path

import fcl
import numpy as np
import trimesh


def obj(mesh):
    model = fcl.BVHModel()
    model.beginModel(len(mesh.vertices), len(mesh.faces))
    model.addSubModel(np.asarray(mesh.vertices, dtype=np.float64), np.asarray(mesh.faces, dtype=np.int32))
    model.endModel()
    return model, fcl.CollisionObject(model)


def collide(a, b):
    return bool(fcl.collide(a, b, fcl.CollisionRequest(), fcl.CollisionResult()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory.resolve()
    manifest = json.loads((directory / "manifest.json").read_text())
    box = trimesh.creation.box()
    other = box.copy(); other.apply_translation([0.5, 0, 0])
    far = box.copy(); far.apply_translation([3, 0, 0])
    inner = trimesh.creation.box(extents=[0.5, 0.5, 0.5])
    models = [obj(m) for m in (box, other, far, inner)]
    assert collide(models[0][1], models[1][1]) and not collide(models[0][1], models[2][1])
    assert not collide(models[0][1], models[3][1]), "Expected containment blind spot"
    results = []
    for entry in manifest:
        objects = []
        for b in entry["bodies"]:
            target = (directory / b["file"]).resolve()
            if target.parent != directory: raise ValueError("Bad path")
            mesh = trimesh.load(target, force="mesh", process=False)
            model, collision = obj(mesh)
            objects.append((b["name"], model, collision))
        cages = [a for a in objects if a[0] == "Сепаратор"]
        if len(cages) != 1: raise ValueError("Expected one cage")
        cage = cages[0][2]
        hits, distances = [], []
        for name, _model, other_obj in objects:
            if name == "Сепаратор": continue
            hit = collide(cage, other_obj)
            if hit: hits.append(name)
            d = fcl.distance(cage, other_obj, fcl.DistanceRequest(enable_nearest_points=True), fcl.DistanceResult())
            distances.append({"body": name, "surface_distance_mm": float(d) if np.isfinite(d) and d >= 0 else None})
        results.append({"name": entry["name"], "form": entry["form"], "surface_contacts": hits, "surface_distances": distances, "in_project_contacts": entry["contacts"]})
    print(json.dumps({"controls": "overlap and separation detected; containment intentionally not detected", "results": results}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
