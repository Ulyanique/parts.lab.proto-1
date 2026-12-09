#!/usr/bin/env python3
"""Check saved rational witness points via independent barycentric linear equations."""
import argparse
from collections import Counter
from fractions import Fraction as F
import json
from pathlib import Path


def barycentric(p, tri):
    a, b, c = [[F(float(x)) for x in v] for v in tri]
    u = [b[i]-a[i] for i in range(3)]; v = [c[i]-a[i] for i in range(3)]
    w = [p[i]-a[i] for i in range(3)]
    for i, j in ((0, 1), (1, 2), (2, 0)):
        det = u[i]*v[j]-u[j]*v[i]
        if det:
            beta = (w[i]*v[j]-w[j]*v[i])/det
            gamma = (u[i]*w[j]-u[j]*w[i])/det
            alpha = 1-beta-gamma
            if any(a[k]+beta*u[k]+gamma*v[k] != p[k] for k in range(3)): raise AssertionError("point not in plane")
            if min(alpha, beta, gamma) < 0: raise AssertionError("point outside triangle")
            return "interior" if min(alpha, beta, gamma) > 0 else "boundary"
    raise ValueError("degenerate")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    args = parser.parse_args()
    rows = json.loads(args.results.read_text())["pairs"]
    counts = Counter()
    for row in rows:
        pts = [[F(x) for x in p] for p in row["points_rational"]]
        if row["kind"] == "disjoint": continue
        if not pts: raise AssertionError("no witness")
        for p in pts:
            for tri in row["vertices_mm"]: barycentric(p, tri)
        if row["kind"].startswith("noncoplanar_"):
            if len(pts) != 2 or pts[0] == pts[1]: raise AssertionError("not a segment")
            mid = [(a+b)/2 for a,b in zip(*pts)]
            rel = [barycentric(mid, tri) for tri in row["vertices_mm"]]
            if rel != row["midpoint_relations"]: raise AssertionError("midpoint classification mismatch")
        elif row["kind"] == "point_contact" and len(pts) != 1: raise AssertionError("not a point")
        counts[row["kind"]] += 1
    print(json.dumps({"verified_witness_pairs": sum(counts.values()), "kinds": dict(counts), "limitations": "Validates membership and midpoint relations, not completeness, maximality or solid-volume intersection."}, indent=2))


if __name__ == "__main__": main()
