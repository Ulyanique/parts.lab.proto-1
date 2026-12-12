#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).parent))
s=importlib.util.spec_from_file_location('wt',Path(__file__).with_name('verify-cage-tolerance-witnesses.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)

class AreaWitness(unittest.TestCase):
    def test_crossing_triangles_without_inside_vertex(self):
        a=[[-2,-1,0],[2,-1,0],[0,2,0]];b=[[-2,1,0],[2,1,0],[0,-2,0]]
        m.area_witness([a,b]);m.area_witness([b,a[::-1]])
    def test_shared_edge_has_no_area(self):
        a=[[0,0,0],[1,0,0],[0,1,0]]; b=[[0,0,0],[1,0,0],[0,-1,0]]
        with self.assertRaises(AssertionError): m.area_witness([a,b])
    def test_noncoplanar_and_degenerate_rejected(self):
        a=[[0,0,0],[1,0,0],[0,1,0]]
        with self.assertRaises(ValueError): m.area_witness([a,[[0,0,1],[1,0,1],[0,1,1]]])
        with self.assertRaises(ValueError): m.area_witness([a,[[0,0,0],[1,0,0],[2,0,0]]])

if __name__=='__main__': unittest.main()
