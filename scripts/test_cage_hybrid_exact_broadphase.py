#!/usr/bin/env python3
"""Brute-force comparison for the exact-AABB candidate generator."""
import importlib.util
from pathlib import Path
import random
import unittest

import numpy as np
import trimesh

spec = importlib.util.spec_from_file_location("hybrid_exact", Path(__file__).with_name("audit-cage-hybrid-exact.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
candidates = audit.candidates


class BroadPhaseTest(unittest.TestCase):
    def test_candidates_vs_brute_force(self):
        rng = random.Random(217)
        vertices = np.array([[rng.randint(-5, 5) for _ in range(3)] for _ in range(65)], dtype=float)
        faces = np.array([rng.sample(range(len(vertices)), 3) for _ in range(120)])
        mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
        low, high = mesh.triangles.min(axis=1), mesh.triangles.max(axis=1)
        expected = {(i, j) for i in range(len(faces)) for j in range(i+1, len(faces))
                    if not set(faces[i]).intersection(faces[j]) and np.all(low[i] <= high[j]) and np.all(low[j] <= high[i])}
        actual = list(candidates(mesh))
        self.assertEqual(set(actual), expected)
        self.assertEqual(len(actual), len(set(actual)))


if __name__ == "__main__": unittest.main()
