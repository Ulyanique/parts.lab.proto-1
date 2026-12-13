#!/usr/bin/env python3
"""Control the independent sufficient proof for coplanar positive-area overlap."""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('witness', Path(__file__).with_name('verify-cage-hybrid-witness.py'))
witness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(witness)

class CoplanarAreaWitness(unittest.TestCase):
    def test_interior_vertex(self):
        witness.verify_coplanar_area_with_interior_vertex([[[0, 0, 0], [4, 0, 0], [0, 4, 0]], [[1, 1, 0], [5, 1, 0], [1, 5, 0]]])
    def test_disjoint_and_noncoplanar_rejected(self):
        first = [[0, 0, 0], [4, 0, 0], [0, 4, 0]]
        with self.assertRaises(AssertionError): witness.verify_coplanar_area_with_interior_vertex([first, [[5, 5, 0], [6, 5, 0], [5, 6, 0]]])
        with self.assertRaises(AssertionError): witness.verify_coplanar_area_with_interior_vertex([first, [[1, 1, 0], [2, 1, 1], [1, 2, 0]]])
    def test_no_interior_vertex_is_inconclusive(self):
        first = [[0, 0, 0], [2, 0, 0], [0, 2, 0]]
        with self.assertRaisesRegex(AssertionError, 'inconclusive'): witness.verify_coplanar_area_with_interior_vertex([first, first])

if __name__ == '__main__': unittest.main()
