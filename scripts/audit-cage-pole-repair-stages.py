#!/usr/bin/env python3
"""Track only the 66 final contact pairs by exact coordinate identity across Float32 snapshots.

Does not imply unchanged triangulation or absence of other contacts before first match.
"""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path
import numpy as np
import trimesh
from triangle_intersection_exact import classify


def key(triangle): return tuple(sorted(tuple(float(v) for v in p) for p in triangle))
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory', type=Path)
    p.add_argument('prior', type=Path)
    args = p.parse_args()
    directory = args.directory.resolve(); manifest = json.loads((directory/'manifest.json').read_text()); prior = json.loads(args.prior.read_text())
    if sha(directory/'raw.stl') != prior['raw_comparison']['raw_stl_sha256'] or sha(directory/'final.stl') != prior['stl_sha256']:
        raise ValueError('Prior raw/final hashes differ')
    pairs = prior['pairs']; targets = {int(i): key(t) for row in pairs for i,t in zip(row['faces'],row['vertices_mm'])}
    if len(pairs) != prior['exact_contact_pairs'] or any(p['kind'] == 'disjoint' for p in pairs): raise ValueError('Unexpected prior result')
    results = []; target_keys = set(targets.values())
    for stage in manifest['stages']:
        file = (directory/stage['file']).resolve()
        if file.parent != directory or sha(file) != stage['sha256']: raise ValueError('Invalid path or hash')
        mesh = trimesh.load(file, force='mesh', process=False)
        if len(mesh.faces) != stage['triangles']: raise ValueError('Invalid triangle count')
        found = defaultdict(list)
        for i, tri in enumerate(mesh.triangles):
            k = key(tri)
            if k in target_keys: found[k].append(i)
        mapping = {str(face): found[k] for face, k in targets.items() if found[k]}
        hits = [row for row in pairs if all(str(i) in mapping for i in row['faces'])]
        for row in hits:
            a,b = [mesh.triangles[mapping[str(i)][0]] for i in row['faces']]
            if classify(a,b)['kind'] != row['kind']: raise ValueError('Classification mismatch')
        results.append({'stage':stage['stage'], 'sha256':stage['sha256'], 'triangles':stage['triangles'], 'target_faces_found':len(mapping), 'target_pairs_found':len(hits), 'face_matches':mapping, 'pairs':[x['faces'] for x in hits]})
    if results[-1]['target_faces_found'] != len(targets) or results[-1]['target_pairs_found'] != len(pairs): raise ValueError('Final result mismatch')
    if not np.isfinite([v for tri in targets.values() for pt in tri for v in pt]).all(): raise ValueError('Nonfinite vertices')
    first = [{'faces':r['faces'], 'kind':r['kind'], 'first_stage':next((s['stage'] for s in results if r['faces'] in s['pairs']),None)} for r in pairs]
    print(json.dumps({'params':manifest['params'], 'target_faces':len(targets), 'target_pairs':len(pairs), 'stages':results, 'first_seen':first, 'limitations':'Exact unordered Float32 coordinates only; first match is not first contact and identifies neither cause nor triangle ancestry. Observer uses a copy of repairGeometry; intermediate quantization may change degeneracy.'},indent=2))

if __name__ == '__main__': main()
