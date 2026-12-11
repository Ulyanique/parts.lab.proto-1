#!/usr/bin/env python3
import random
import unittest
from triangle_intersection_exact import classify


class TriangleTest(unittest.TestCase):
    def check_pair(self, a, b, kind):
        # Symmetry and orientation invariance; translate both by exact integer vector.
        for x, y in ((a, b), (b, a), (a[::-1], b), (a, b[::-1])):
            self.assertEqual(classify(x, y)["kind"], kind)
            moved = lambda t: [(p[0]+8, p[1]-4, p[2]+2) for p in t]
            self.assertEqual(classify(moved(x), moved(y))["kind"], kind)

    def test_non_coplanar(self):
        a = [(0,0,0), (4,0,0), (0,4,0)]
        self.check_pair(a, [(1,1,-1),(1,1,1),(3,1,0)], "noncoplanar_interior_segment")
        self.check_pair(a, [(1,1,0),(2,1,0),(1,1,1)], "noncoplanar_boundary_segment")
        self.check_pair(a, [(1,1,0),(1,1,1),(2,1,1)], "point_contact")
        self.check_pair(a, [(1,1,2**-20),(1,1,1),(2,1,1)], "disjoint")
        self.check_pair(a, [(1,1,-2**-20),(1,1,1),(2,1,1)], "noncoplanar_interior_segment")

    def test_coplanar(self):
        a = [(0,0,0),(4,0,0),(0,4,0)]
        self.check_pair(a, [(1,1,0),(5,1,0),(1,5,0)], "coplanar_area_overlap")
        self.check_pair(a, [(0,0,0),(4,0,0),(4,-1,0)], "coplanar_segment_contact")
        self.check_pair(a, [(4,0,0),(5,0,0),(4,-1,0)], "point_contact")
        self.check_pair(a, [(4+2**-20,0,0),(5,0,0),(5,-1,0)], "disjoint")
        self.check_pair(a, [(0,0,2**-20),(4,0,2**-20),(0,4,2**-20)], "disjoint")

    def test_degenerate_rejected(self):
        with self.assertRaises(ValueError): classify([(0,0,0),(1,1,1),(2,2,2)], [(0,0,0),(1,0,0),(0,1,0)])

    def test_deterministic_random_symmetries(self):
        rng = random.Random(1729)
        checked = 0
        for _ in range(250):
            make = lambda: [tuple(rng.randint(-4, 4) for _ in range(3)) for _ in range(3)]
            a, b = make(), make()
            try: expected = classify(a, b)["kind"]
            except ValueError: continue
            self.check_pair(a, b, expected)
            checked += 1
        self.assertGreater(checked, 225)


if __name__ == "__main__": unittest.main()
