#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest
s=importlib.util.spec_from_file_location('check',Path(__file__).with_name('verify-cage-exact-edge-candidates.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class ExactCandidates(unittest.TestCase):
    def test_known_candidates(self):
        self.assertTrue(m.collinear([0,0,0],[2,2,2],[1,1,1]))
        self.assertFalse(m.collinear([0,0,0],[1,0,0],[.5,2**-149,0]))
        self.assertFalse(m.collinear([1,1,1],[1,1,1],[1,1,1]))
if __name__=='__main__':unittest.main()
