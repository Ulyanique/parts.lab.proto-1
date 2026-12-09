#!/usr/bin/env python3
"""For diagnostic STL only, remove exactly zero-area triangles without moving other vertices.

Binary Float32 coordinates are converted to rational values; retaining/removing faces does
not repair a surface. All output face numbers map to original stage indices in the manifest.
"""
import argparse
from fractions import Fraction as F
import hashlib
import json
import math
from pathlib import Path
import struct


def degenerate(vertices):
    pts = [[F(float(x)) for x in v] for v in vertices]
    u = [pts[1][i]-pts[0][i] for i in range(3)]
    v = [pts[2][i]-pts[0][i] for i in range(3)]
    return not any((u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]))


def filter_bytes(data):
    if len(data) < 84: raise ValueError('Truncated STL')
    n = struct.unpack_from('<I', data, 80)[0]
    if len(data) != 84 + 50*n: raise ValueError('Wrong STL length')
    kept, ids, removed = [], [], []
    for i in range(n):
        record = data[84+i*50:84+(i+1)*50]
        xyz = struct.unpack_from('<9f', record, 12)
        if not all(math.isfinite(x) for x in xyz): raise ValueError('Non-finite vertex')
        if degenerate([xyz[:3],xyz[3:6],xyz[6:]]): removed.append(i)
        else: kept.append(record); ids.append(i)
    return data[:80]+struct.pack('<I', len(kept))+b''.join(kept), ids, removed


def sha(b): return hashlib.sha256(b).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path); parser.add_argument('output', type=Path)
    args = parser.parse_args(); root = args.directory.resolve(); dest = args.output.resolve(); dest.mkdir(parents=True, exist_ok=False)
    manifest = json.loads((root/'manifest.json').read_text()); results = []
    for stage in manifest['stages']:
        src = (root/stage['file']).resolve()
        if src.parent != root: raise ValueError('Invalid path')
        data = src.read_bytes()
        if sha(data) != stage['sha256']: raise ValueError('Stage hash differs')
        filtered, kept, removed = filter_bytes(data)
        file = stage['stage'] + '-nondegenerate.stl'
        (dest/file).write_bytes(filtered)
        results.append({'stage':stage['stage'],'filename':file,'source_sha256':sha(data),'filtered_sha256':sha(filtered),'source_faces':len(kept)+len(removed),'filtered_faces':len(kept),'removed_zero_area_face_indices':removed})
    (dest/'filter-manifest.json').write_text(json.dumps({'limitations':'Deleted exact zero-area triangles; remaining surfaces only, no claims about removed contacts, solid volumes or unquantized internal representation.', 'face_mapping':'Remaining records preserve source order. Output face k is the kth source index not listed as removed.', 'stages':results},indent=2)+'\n')
    print(dest)

if __name__ == '__main__': main()
