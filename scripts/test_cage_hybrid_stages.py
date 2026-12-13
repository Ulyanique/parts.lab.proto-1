#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("stages", Path(__file__).with_name("audit-cage-hybrid-stages.py"))
stages = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stages)


class StageTraceTest(unittest.TestCase):
    def test_coordinate_key_ignores_orientation_not_coordinates(self):
        a = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]
        self.assertEqual(stages.key(a), stages.key(a[::-1]))
        self.assertNotEqual(stages.key(a), stages.key([(0,0,0),(1,0,0),(0,1.000001,0)]))

    def test_run_coverage_and_duplicates(self):
        r = [{"start": 0, "end": 2, "kind": "ring", "backside": False}, {"start": 2, "end": 3, "kind": "web", "index": 4, "backside": False}]
        owners = stages.runs_by_face(r, 3)
        self.assertEqual([o["kind"] for o in owners], ["ring", "ring", "web"])
        self.assertEqual(owners[2]["index"], 4)
        for bad in ([r[0]], [r[0], {**r[1], "start": 1}], [{**r[0], "end": 4}]):
            with self.assertRaises(ValueError): stages.runs_by_face(bad, 3)


if __name__ == "__main__": unittest.main()
