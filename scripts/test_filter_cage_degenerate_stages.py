#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import struct
import unittest
spec = importlib.util.spec_from_file_location('flt', Path(__file__).with_name('filter-cage-degenerate-stages.py'))
f = importlib.util.module_from_spec(spec); spec.loader.exec_module(f)

class ExactDegenerateFiltering(unittest.TestCase):
    def test_collinear_vs_tiny_but_nonzero(self):
        self.assertTrue(f.degenerate([[0,0,0],[1,1,1],[2,2,2]]))
        self.assertFalse(f.degenerate([[0,0,0],[1,0,0],[1,2**-100,0]]))
    def test_stl_record_mapping(self):
        def rec(points): return struct.pack('<12fH', 0,0,1,*sum(points,()),0)
        one = rec(((0,0,0),(1,0,0),(0,1,0)))
        zero = rec(((0,0,0),(1,0,0),(2,0,0)))
        data = bytes(80)+struct.pack('<I',3)+zero+one+zero
        out,kept,removed = f.filter_bytes(data)
        self.assertEqual(kept,[1]); self.assertEqual(removed,[0,2]); self.assertEqual(out[84:],one)
        with self.assertRaises(ValueError): f.filter_bytes(data[:-1])

if __name__ == '__main__': unittest.main()
