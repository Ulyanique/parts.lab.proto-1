"""Exact closed-triangle intersection for binary floating-point input.

Study aid, not production. No tolerance; degenerate triangles raise ValueError.
Labels concern triangle surfaces, not solid-volume intersection.
"""
from fractions import Fraction


def sub(a, b): return tuple(x - y for x, y in zip(a, b))
def add(a, b): return tuple(x + y for x, y in zip(a, b))
def mul(a, k): return tuple(x * k for x in a)
def dot(a, b): return sum(x * y for x, y in zip(a, b))
def cross(a, b): return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])
def orient2(a, b, c): return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
def point(p): return tuple(Fraction(float(x)) for x in p)


def normal(t):
    n = cross(sub(t[1], t[0]), sub(t[2], t[0]))
    if not any(n): raise ValueError("Degenerate triangle")
    return n


def slice_plane(t, n, origin):
    ds = [dot(sub(p, origin), n) for p in t]
    pts = [t[i] for i, d in enumerate(ds) if d == 0]
    for i in range(3):
        j = (i + 1) % 3
        if ds[i] * ds[j] < 0:
            pts.append(add(t[i], mul(sub(t[j], t[i]), ds[i] / (ds[i] - ds[j]))))
    return list(dict.fromkeys(pts))


def relation(p, tri, n):
    signs = [dot(cross(sub(tri[(i+1)%3], tri[i]), sub(p, tri[i])), n) for i in range(3)]
    if any(v < 0 for v in signs): return "outside"
    return "interior" if all(v > 0 for v in signs) else "boundary"


def project(p, axis): return tuple(v for i, v in enumerate(p) if i != axis)
def inside2(p, t):
    s = [orient2(t[i], t[(i+1)%3], p) for i in range(3)]
    return all(v >= 0 for v in s) or all(v <= 0 for v in s)


def segment_intersections(a, b, c, d):
    # Return points representing the intersection of two closed 2D segments.
    r, s = sub(b, a), sub(d, c)
    den = r[0]*s[1]-r[1]*s[0]
    ca = sub(c, a)
    if den:
        u = (ca[0]*r[1]-ca[1]*r[0]) / den
        t = (ca[0]*s[1]-ca[1]*s[0]) / den
        return [add(a, mul(r, t))] if 0 <= t <= 1 and 0 <= u <= 1 else []
    if orient2(a, b, c): return []
    axis = 0 if r[0] else 1
    lo, hi = max(min(a[axis], b[axis]), min(c[axis], d[axis])), min(max(a[axis], b[axis]), max(c[axis], d[axis]))
    if lo > hi: return []
    return [add(a, mul(r, (v-a[axis])/r[axis])) for v in {lo, hi}]


def classify(a, b):
    """Return label and exact witness (only for non-coplanar intersection).

    noncoplanar_interior_segment: midpoint strictly in both triangles;
    noncoplanar_boundary_segment: midpoint on at least one edge;
    point_contact; coplanar_area_overlap; coplanar_segment_contact; disjoint.
    """
    a, b = tuple(map(point, a)), tuple(map(point, b))
    na, nb = normal(a), normal(b)
    direction = cross(na, nb)
    if not any(direction):
        if dot(sub(b[0], a[0]), na): return {"kind": "disjoint"}
        axis = max(range(3), key=lambda i: abs(na[i]))
        x, y = tuple(project(p, axis) for p in a), tuple(project(p, axis) for p in b)
        pts = [p for p in x if inside2(p, y)] + [p for p in y if inside2(p, x)]
        for i in range(3):
            for j in range(3): pts.extend(segment_intersections(x[i], x[(i+1)%3], y[j], y[(j+1)%3]))
        pts = list(dict.fromkeys(pts))
        if not pts: return {"kind": "disjoint"}
        if len(pts) == 1: return {"kind": "point_contact"}
        if any(orient2(pts[0], pts[1], p) for p in pts[2:]): return {"kind": "coplanar_area_overlap"}
        return {"kind": "coplanar_segment_contact"}
    sa, sb = slice_plane(a, nb, b[0]), slice_plane(b, na, a[0])
    if not sa or not sb: return {"kind": "disjoint"}
    axis = max(range(3), key=lambda i: abs(direction[i]))
    sa.sort(key=lambda p: p[axis]); sb.sort(key=lambda p: p[axis])
    lo, hi = max(sa[0][axis], sb[0][axis]), min(sa[-1][axis], sb[-1][axis])
    if lo > hi: return {"kind": "disjoint"}
    def at(v):
        if len(sa) == 1 or sa[0][axis] == sa[-1][axis]: return sa[0]
        return add(sa[0], mul(sub(sa[-1], sa[0]), (v-sa[0][axis])/(sa[-1][axis]-sa[0][axis])))
    p, q = at(lo), at(hi)
    if lo == hi: return {"kind": "point_contact", "points": [p]}
    mid = mul(add(p, q), Fraction(1, 2))
    ra, rb = relation(mid, a, na), relation(mid, b, nb)
    if "outside" in (ra, rb): raise AssertionError("Intersection witness outside triangle")
    kind = "noncoplanar_interior_segment" if ra == rb == "interior" else "noncoplanar_boundary_segment"
    return {"kind": kind, "midpoint_relations": [ra, rb], "points": [p, q]}
