#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest

def load(filename):
    spec=importlib.util.spec_from_file_location('module',Path(__file__).with_name(filename))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

trace=load('audit-cage-pole-repair-stages.py')
summary=load('summarize-cage-pole-repair-exact.py')

class CoordinateMatching(unittest.TestCase):
    def test_orientation_and_order_ignored_but_position_not(self):
        a=[[0,0,0],[1,0,0],[0,1,0]]; b=[[0,0,1],[1,0,1],[0,1,1]]
        self.assertEqual(trace.key(a),trace.key(a[::-1]))
        self.assertNotEqual(trace.key(a),trace.key([[0,0,0],[1,0,0],[0,1.001,0]]))
        self.assertEqual(summary.pair_key({'vertices_mm':[a,b]}),summary.pair_key({'vertices_mm':[b[::-1],a[::-1]]}))
        self.assertNotEqual(summary.pair_key({'vertices_mm':[a,b]}),summary.pair_key({'vertices_mm':[a,a]}))

if __name__=='__main__': unittest.main()
