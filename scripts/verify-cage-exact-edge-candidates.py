#!/usr/bin/env python3
"""Independently verify recorded candidate collinearity using rational arithmetic."""
import argparse
from collections import Counter
from fractions import Fraction as F
import json
from pathlib import Path


def collinear(a,b,p):
    a,b,p=[[F(float(x)) for x in v] for v in (a,b,p)]
    u=[b[i]-a[i] for i in range(3)];v=[p[i]-a[i] for i in range(3)]
    if not any(u): return False
    return u[1]*v[2]==u[2]*v[1] and u[2]*v[0]==u[0]*v[2] and u[0]*v[1]==u[1]*v[0]


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('results',type=Path);a=p.parse_args()
    rows=json.loads(a.results.read_text())['results'];counts=Counter();detail=[]
    for row in rows:
        stats=row['stats'];ex=row['examples']
        if stats['candidateVisits']!=stats['acceptedVisits']+stats['rejectedVisits']:raise AssertionError('inconsistent counts')
        for example in ex:
            exact=collinear(example['a'],example['b'],example['point'])
            if exact!=example['accepted']:raise AssertionError('coordinate mismatch')
            counts['accepted' if exact else 'rejected']+=1
        for flag,key in [(True,'acceptedVisits'),(False,'rejectedVisits')]:
            if sum(x['accepted']==flag for x in ex)!=stats[key]:raise AssertionError('Unexpected recorded visits')
        detail.append({'id':row['id'],'shortEdgeScale':row['shortEdgeScale'],'sample_count':len(ex)})
    print(json.dumps({'verified_examples':sum(counts.values()),'types':dict(counts),'by_variant':detail,'limitations':'Checks all recorded visits, not completeness of candidate enumeration or all downstream topology. Visits can repeat the same geometry.'},indent=2))
if __name__=='__main__':main()
