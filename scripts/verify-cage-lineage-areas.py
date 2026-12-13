#!/usr/bin/env python3
"""Verify selected parent area overlaps independently using strict interior vertices."""
import argparse
import importlib.util
import json
from fractions import Fraction as F
from pathlib import Path
spec=importlib.util.spec_from_file_location('witness',Path(__file__).with_name('verify-cage-hybrid-witness.py'))
w=importlib.util.module_from_spec(spec); spec.loader.exec_module(w)

p=argparse.ArgumentParser(description=__doc__); p.add_argument('lineage',type=Path); a=p.parse_args()
data=json.loads(a.lineage.read_text()); rows=[]
for r in data['split']['pairs']:
    if r['parent_kind']=='coplanar_area_overlap':
        w.verify_coplanar_area_with_interior_vertex(r['parent_vertices_mm'])
        rows.append({'child_faces':r['faces'],'parent_faces':r['parent_faces_after_short_edges'],'parent_shared_vertices':r['parent_shared_vertices']})
# The other selected parent's initial triangles share exactly one edge. An exact
# coplanarity/opposite-side check independently proves the intersection is that edge.
def sub(a,b): return tuple(x-y for x,y in zip(a,b))
def cross(a,b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def dot(a,b): return sum((x*y for x,y in zip(a,b)),F(0))
target=next(r for r in data['split']['pairs'] if r['faces']==[3145,3149])
t1,t2=[[tuple(F(float(v)) for v in pt) for pt in tri] for tri in target['initial_parent_vertices_mm']]
common=set(t1)&set(t2)
if len(common)!=2: raise AssertionError('Expected shared edge')
p,q=sorted(common); u=next(v for v in t1 if v not in common); v=next(v for v in t2 if v not in common)
e=sub(q,p); n=cross(e,sub(u,p)); m=cross(e,sub(v,p))
if not any(n) or not any(m) or dot(n,sub(v,p))!=0 or dot(n,m)>=0: raise AssertionError('Not coplanar and strictly opposite sides')
print(json.dumps({'verified_pairs':len(rows),'pairs':rows,'initial_shared_edge_check':{'child_faces':target['faces'],'initial_parent_faces':target['parent_faces_after_initial_weld'],'proved':'coplanar nondegenerate triangles lie strictly on opposite sides of their common edge'},'limitations':'Strict-interior-vertex proof for these parents only, not a universal overlap test or a solid-volume test.'},indent=2))
