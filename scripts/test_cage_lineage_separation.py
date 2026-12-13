#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest

s=importlib.util.spec_from_file_location('sat',Path(__file__).with_name('verify-cage-lineage-separation.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)

class Separation(unittest.TestCase):
    def test_parallel_and_tiny_gap(self):
        a=[[0,0,0],[1,0,0],[0,1,0]]
        b=[[0,0,2**-30],[1,0,2**-30],[0,1,2**-30]]
        self.assertIsNotNone(m.separate([a,b]))
        self.assertIsNotNone(m.separate([b,a]))
    def test_coplanar_separate_and_touching(self):
        a=[[0,0,0],[1,0,0],[0,1,0]]
        b=[[2,0,0],[3,0,0],[2,1,0]]
        c=[[1,0,0],[2,0,0],[1,1,0]]
        self.assertIsNotNone(m.separate([a,b]))
        self.assertIsNone(m.separate([a,c]))
        self.assertIsNone(m.separate([a,a]))
    def test_degenerate_not_certified(self):
        with self.assertRaises(ValueError): m.separate([[[0,0,0],[1,0,0],[2,0,0]],[[0,0,1],[1,0,1],[0,1,1]]])

if __name__=='__main__':unittest.main()
