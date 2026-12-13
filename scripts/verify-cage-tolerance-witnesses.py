#!/usr/bin/env python3
"""Independently check exact contact witnesses, with rational interior-area fallback."""
import argparse
from collections import Counter
from fractions import Fraction as F
import importlib.util
import json
from pathlib import Path

spec=importlib.util.spec_from_file_location('witness',Path(__file__).with_name('verify-cage-hybrid-witness.py'))
w=importlib.util.module_from_spec(spec);spec.loader.exec_module(w)


def area_witness(tris):
    """Find a point strictly inside both coplanar triangles; fail if inconclusive.

    Clip one convex polygon by the other in an exact 2-D projection, then independently
    check its centroid with the 3-D barycentric verifier. This is a sufficient witness.
    """
    t=[[[F(float(v)) for v in p] for p in tri] for tri in tris]
    a,b,c=t[0];u=[b[i]-a[i] for i in range(3)];v=[c[i]-a[i] for i in range(3)]
    n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
    if not any(n): raise ValueError('degenerate')
    if any(sum(n[i]*(p[i]-a[i]) for i in range(3)) for p in t[1]): raise ValueError('not coplanar')
    drop=next(i for i in range(3) if n[i]); k=[i for i in range(3) if i!=drop]
    def orient(x,y,z): return (y[k[0]]-x[k[0]])*(z[k[1]]-x[k[1]])-(y[k[1]]-x[k[1]])*(z[k[0]]-x[k[0]])
    o=orient(*t[1])
    if not o: raise ValueError('degenerate')
    sign=1 if o>0 else -1; poly=t[0]
    for i in range(3):
        x,y=t[1][i],t[1][(i+1)%3]; result=[]
        for j,s in enumerate(poly):
            e=poly[(j+1)%len(poly)];ds=sign*orient(x,y,s);de=sign*orient(x,y,e)
            if (ds>=0)!=(de>=0):
                ratio=ds/(ds-de); result.append([s[k]+ratio*(e[k]-s[k]) for k in range(3)])
            if de>=0: result.append(e)
        poly=result
        if not poly: raise AssertionError('no interior witness')
    unique=[]
    for p in poly:
        if p not in unique: unique.append(p)
    if len(unique)<3: raise AssertionError('no area witness')
    p=[sum((q[k] for q in unique),F(0))/len(unique) for k in range(3)]
    if any(w.barycentric(p,tri)!='interior' for tri in tris): raise AssertionError('no strict interior witness')
    return [str(q) for q in p]


def verify(rows):
    counts=Counter(); fallback=[]
    for row in rows:
        kind=row['kind']; tris=row['vertices_mm']
        if kind=='disjoint': continue
        if kind=='coplanar_area_overlap':
            try: w.verify_coplanar_area_with_interior_vertex(tris)
            except AssertionError:
                p=area_witness(tris); fallback.append({'faces':row['faces'],'strict_interior_point_rational':p})
        else:
            pts=[[F(x) for x in p] for p in row['points_rational']]
            if not pts: raise AssertionError('no witness')
            for p in pts:
                for tri in tris: w.barycentric(p,tri)
            if kind.startswith('noncoplanar_'):
                if len(pts)!=2 or pts[0]==pts[1]: raise AssertionError('not a segment')
                midpoint=[(a+b)/2 for a,b in zip(*pts)]
                if [w.barycentric(midpoint,tri) for tri in tris]!=row['midpoint_relations']: raise AssertionError('bad midpoint relation')
            elif kind=='point_contact' and len(pts)!=1: raise AssertionError('not a point')
        counts[kind]+=1
    return {'verified_witness_pairs':sum(counts.values()),'kinds':dict(counts),'area_fallbacks':fallback,'limitations':'Witness membership and strictly interior area point prove reported contacts, not completeness, maximal intersection or solid penetration.'}


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('audit',type=Path);a=p.parse_args()
    print(json.dumps(verify(json.loads(a.audit.read_text())['pairs']),indent=2))
if __name__=='__main__':main()
