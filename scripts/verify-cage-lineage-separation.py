#!/usr/bin/env python3
"""Independent exact separating-axis certificates for mapped disjoint parent triangles."""
import argparse
from collections import Counter
from fractions import Fraction as F
import json
from pathlib import Path


def sub(a,b): return tuple(x-y for x,y in zip(a,b))
def cross(a,b): return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def dot(a,b): return sum((x*y for x,y in zip(a,b)),F(0))
def rational(v): return str(v)


def separate(triangles):
    a,b=[tuple(tuple(F(float(x)) for x in p) for p in t) for t in triangles]
    ea=[sub(a[(i+1)%3],a[i]) for i in range(3)]; eb=[sub(b[(i+1)%3],b[i]) for i in range(3)]
    na=cross(ea[0],ea[1]); nb=cross(eb[0],eb[1])
    if not any(na) or not any(nb): raise ValueError('degenerate')
    axes=[na,nb]+[cross(x,y) for x in ea for y in eb]+[cross(na,x) for x in ea]+[cross(nb,y) for y in eb]
    for axis in axes:
        if not any(axis): continue
        p=[dot(axis,v) for v in a];q=[dot(axis,v) for v in b]
        gap=max(min(q)-max(p),min(p)-max(q))
        if gap>0:
            return {'axis':[rational(v) for v in axis],'first_interval':[rational(min(p)),rational(max(p))],'second_interval':[rational(min(q)),rational(max(q))],'positive_gap_unnormalized':rational(gap)}
    return None


def main():
    p=argparse.ArgumentParser(description=__doc__); p.add_argument('lineage',type=Path); a=p.parse_args()
    r=json.loads(a.lineage.read_text()); out=[]
    for stage,label,kind_field,vertices_field in [('short_edges','short_edges','parent_kind','parent_vertices_mm'),('split','split','parent_kind','parent_vertices_mm'),('split','split-initial-weld','initial_parent_kind','initial_parent_vertices_mm')]:
        for row in r[stage]['pairs']:
            if row[kind_field]!='disjoint': continue
            cert=separate(row[vertices_field])
            if cert is None: raise AssertionError(f'No strict separating axis for {label} {row["faces"]}')
            out.append({'stage':label,'faces':row['faces'],'certificate':cert})
    print(json.dumps({'verified_pairs':len(out),'by_stage':dict(Counter(r['stage'] for r in out)),'certificates':out,'limitations':'Proves strict separation of each specified pair of exact Float32 parent triangles only. A positive projection gap is not a Euclidean clearance; it says nothing about solids or excluded triangles.'},indent=2))

if __name__=='__main__': main()
