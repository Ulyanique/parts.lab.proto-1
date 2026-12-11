#!/usr/bin/env python3
"""Compare post-initial-weld contact triangles with their non-indexed raw source faces.

The exact source-face map is recorded during the study copy's initial weld; this is
not attribution of solid-volume intersection or all subsequent Boolean/repair events.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import numpy as np
import trimesh
from triangle_intersection_exact import classify


def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def triangle_key(t): return tuple(sorted(tuple(float(x) for x in p) for p in t))


def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('directory',type=Path); p.add_argument('weld_audit',type=Path); a=p.parse_args()
    d=a.directory.resolve(); manifest=json.loads((d/'manifest.json').read_text()); stages={x['stage']:x for x in manifest['stages']}
    raw_file=d/'raw.stl'; weld_file=d/'initial-weld.stl'; map_file=(d/manifest['initialWeldSourceMap']['file']).resolve()
    if map_file.parent != d or sha(map_file) != manifest['initialWeldSourceMap']['sha256']: raise ValueError('Map hash/path')
    if sha(raw_file)!=stages['raw']['sha256'] or sha(weld_file)!=stages['initial-weld']['sha256']: raise ValueError('STL hash')
    raw=trimesh.load(raw_file,force='mesh',process=False); welded=trimesh.load(weld_file,force='mesh',process=False)
    mapping=json.loads(map_file.read_text()); audit=json.loads(a.weld_audit.read_text())
    if len(mapping)!=len(welded.faces) or audit['stl_sha256']!=sha(weld_file): raise ValueError('Audit/map mismatch')
    if any(not isinstance(x,int) or x<0 or x>=len(raw.faces) or (i and x<=mapping[i-1]) for i,x in enumerate(mapping)): raise ValueError('Invalid map')
    rows=[]
    for row in audit['pairs']:
        i,j=row['faces']; faces=[i,j]; src=[mapping[i],mapping[j]]
        w=welded.triangles[faces]; r=raw.triangles[src]
        if any(triangle_key(t)!=triangle_key(expected) for t,expected in zip(w,row['vertices_mm'])): raise ValueError('Welded face coordinates mismatch')
        if classify(*w)['kind']!=row['kind']: raise ValueError('Weld classification mismatch')
        try: kind=classify(*r)['kind']
        except ValueError: kind='degenerate_input'
        shared=set(map(tuple,r[0])) & set(map(tuple,r[1]))
        displacement=np.linalg.norm(w-r,axis=2)
        rows.append({'weld_faces':faces,'source_faces':src,'weld_kind':row['kind'],'raw_kind':kind,'raw_shared_vertices':len(shared),'raw_vertices_mm':r.tolist(),'weld_vertices_mm':w.tolist(),'max_corner_displacement_mm':float(displacement.max()),'corner_displacements_mm':displacement.tolist()})
    print(json.dumps({'raw_sha256':sha(raw_file),'weld_sha256':sha(weld_file),'map_sha256':sha(map_file),'pairs':rows,'raw_kinds':dict(Counter(x['raw_kind'] for x in rows)),'raw_shared_vertex_counts':dict(Counter(x['raw_shared_vertices'] for x in rows)),'max_corner_displacement_mm':max((x['max_corner_displacement_mm'] for x in rows),default=0),'limitations':'Map tracks source triangle indices through initial weld only; equal input coordinates imply shared vertex and original broadphase excludes those pairs. Surface triangle classifications do not prove solid penetration. Original face mapping does not establish universal cause.'},indent=2))

if __name__=='__main__':main()
