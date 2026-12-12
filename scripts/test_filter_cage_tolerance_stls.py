#!/usr/bin/env python3
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

class FilterGroups(unittest.TestCase):
    def test_grouping_and_mapping(self):
        def tri(p): return struct.pack('<12fH',0,0,1,*sum(p,()),0)
        a=tri(((0,0,0),(1,0,0),(0,1,0))); b=tri(((0,0,0),(1,0,0),(2,0,0)))
        data=bytes(80)+struct.pack('<I',2)+b+a; sha=hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as td:
            root=Path(td); src=root/'in';src.mkdir()
            for n in ['a.stl','b.stl']: (src/n).write_bytes(data)
            (src/'manifest.json').write_text(json.dumps([{'name':'x','variant':n,'filename':n,'sha256':sha} for n in ['a.stl','b.stl']]))
            dest=root/'out';subprocess.run([sys.executable,str(Path(__file__).with_name('filter-cage-tolerance-stls.py')),str(src),str(dest)],check=True,capture_output=True)
            groups=json.loads((dest/'manifest.json').read_text())['groups'];self.assertEqual(len(groups),1)
            self.assertEqual(groups[0]['removed_zero_area_face_indices'],[0]);self.assertEqual(len(groups[0]['variants']),2)
            self.assertEqual((dest/groups[0]['filename']).read_bytes()[84:],a)
            (src/'a.stl').write_bytes(b'bad')
            r=subprocess.run([sys.executable,str(Path(__file__).with_name('filter-cage-tolerance-stls.py')),str(src),str(root/'bad')],capture_output=True)
            self.assertNotEqual(r.returncode,0)

if __name__=='__main__':unittest.main()
