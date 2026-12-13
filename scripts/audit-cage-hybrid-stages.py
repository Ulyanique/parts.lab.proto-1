#!/usr/bin/env python3
"""Track exact final contact triangles back through recorded raw Boolean stages.

This records coordinate identity, not material ancestry or mathematical causality.
"""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import trimesh
from triangle_intersection_exact import classify


def key(triangle):
    return tuple(sorted(tuple(float(v) for v in point) for point in triangle))


def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()


def runs_by_face(runs, count):
    owners = [None] * count
    for r in runs:
        start, end = r["start"], r["end"]
        if not (0 <= start <= end <= count): raise ValueError("Bad run bounds")
        for i in range(start, end):
            if owners[i] is not None: raise ValueError("Overlapping runs")
            owners[i] = {k: v for k, v in r.items() if k not in ("start", "end")}
    if any(x is None for x in owners): raise ValueError("Incomplete runs")
    return owners


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("prior", type=Path, help="Exact classifier output from repaired STL")
    args = parser.parse_args()
    directory = args.directory.resolve()
    manifest = json.loads((directory / "manifest.json").read_text())
    prior = json.loads(args.prior.read_text())
    if sha(directory / "final-repaired.stl") != prior["stl_sha256"]: raise ValueError("Repaired STL differs from prior exact audit")
    if sha(directory / "final-raw.stl") != prior["raw_comparison"]["raw_stl_sha256"]: raise ValueError("Raw STL differs from prior exact audit")
    pairs = prior["pairs"]
    if any(p["kind"] == "disjoint" or len(p["faces"]) != 2 for p in pairs): raise ValueError("Unexpected prior pair")
    targets = {int(i): key(t) for p in pairs for i, t in zip(p["faces"], p["vertices_mm"])}
    if any(len(set(v)) != 3 for v in targets.values()): raise ValueError("Degenerate target")
    stages = []
    for stage in manifest["stages"]:
        filename = (directory / stage["file"]).resolve()
        if filename.parent != directory or sha(filename) != stage["sha256"]: raise ValueError("Stage path/hash")
        mesh = trimesh.load(filename, force="mesh", process=False)
        if len(mesh.faces) != stage["triangles"]: raise ValueError("Stage triangle count")
        owners = runs_by_face(stage["runs"], len(mesh.faces))
        found = defaultdict(list)
        target_keys = set(targets.values())
        for index, tri in enumerate(mesh.triangles):
            k = key(tri)
            if k in target_keys: found[k].append({"face": index, **owners[index]})
        mapped = {str(face): found[k] for face, k in targets.items() if found[k]}
        matched_pairs = [p for p in pairs if all(str(i) in mapped for i in p["faces"])]
        for p in matched_pairs:
            i, j = (mapped[str(face)][0]["face"] for face in p["faces"])
            if classify(mesh.triangles[i], mesh.triangles[j])["kind"] != p["kind"]: raise ValueError("Contact classification changed")
        pair_ids = [p["faces"] for p in matched_pairs]
        stages.append({"stage": stage["stage"], "sha256": stage["sha256"], "triangles": stage["triangles"], "target_faces_found": len(mapped), "target_pairs_found": len(pair_ids), "face_matches": mapped, "pairs": pair_ids})
    first = []
    for p in pairs:
        indices = p["faces"]
        stage = next((s for s in stages if indices in s["pairs"]), None)
        first.append({"faces": indices, "kind": p["kind"], "first_stage": stage["stage"] if stage else None,
                      "matches": [stage["face_matches"][str(i)] for i in indices] if stage else []})
    present = stages[-1]["target_faces_found"] == len(targets) and stages[-1]["target_pairs_found"] == len(pairs)
    if not present or not np.isfinite(np.asarray([v for target in targets.values() for pt in target for v in pt])).all(): raise ValueError("Incomplete target tracking")
    print(json.dumps({"params": manifest["params"], "raw_sha256": prior["raw_comparison"]["raw_stl_sha256"], "repaired_sha256": prior["stl_sha256"], "unique_target_faces": len(targets), "target_pairs": len(pairs), "stages": stages, "first_seen": first, "limitations": "Matches unordered exact coordinate triples in Float32 STL, preserving all duplicate matches; runs identify contributing operand surfaces, not original face identity or why intersection arose."}, ensure_ascii=False, indent=2))


if __name__ == "__main__": main()
