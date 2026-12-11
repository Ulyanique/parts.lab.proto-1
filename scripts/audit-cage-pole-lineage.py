#!/usr/bin/env python3
"""Trace audited stage contacts to actual parent faces; Float32 snapshot evidence only."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import numpy as np
import trimesh
from triangle_intersection_exact import classify


def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def key(t): return tuple(sorted(tuple(float(x) for x in p) for p in t))
def checked_file(directory, entry):
    f=(directory/entry['file']).resolve()
    if f.parent!=directory or sha(f)!=entry['sha256']: raise ValueError('Bad file or hash')
    return f

def kind(a,b):
    try: return classify(a,b)['kind']
    except ValueError as e:
        if str(e) != 'Degenerate triangle': raise
        return 'degenerate_input'

def shared(a,b): return len(set(map(tuple,a)) & set(map(tuple,b)))
def counts(rows, field): return dict(sorted(Counter(str(r[field]) for r in rows).items()))

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('stages',type=Path); ap.add_argument('filtered',type=Path); ap.add_argument('audits',type=Path)
    a=ap.parse_args(); d=a.stages.resolve(); manifest=json.loads((d/'manifest.json').read_text()); fmanifest=json.loads((a.filtered/'filter-manifest.json').read_text())
    entries={x['stage']:x for x in manifest['stages']}; filtered={x['stage']:x for x in fmanifest['stages']}
    names=['initial-weld','short-edge-collapse','remove-weld-twins','edge-split']
    mesh={n:trimesh.load(checked_file(d,entries[n]),force='mesh',process=False) for n in names}
    maps={e['file']:json.loads(checked_file(d,e).read_text()) for e in [manifest['initialWeldSourceMap'],*manifest['ancestryMaps']]}
    initial=maps['initial-weld-source-faces.json']; collapsed=maps['short-edge-collapse-source-faces.json']; twins=maps['remove-weld-twins-source-faces.json']; split=maps['edge-split-parent-faces.json']
    for name,m in [('initial-weld',initial),('short-edge-collapse',collapsed),('remove-weld-twins',twins)]:
        if len(m)!=len(mesh[name].faces) or any(not isinstance(v,int) or v<0 or (i and v<=m[i-1]) for i,v in enumerate(m)): raise ValueError('Bad source map')
    if len(split)!=len(mesh['edge-split'].faces) or not split or split[0]!=0 or split[-1]!=len(twins)-1 or any(not isinstance(v,int) or v<0 or v>=len(twins) or (i and not split[i-1]<=v<=split[i-1]+1) for i,v in enumerate(split)): raise ValueError('Bad parent map')
    initial_by_source={v:i for i,v in enumerate(initial)}; collapse_by_source={v:i for i,v in enumerate(collapsed)}
    if not set(twins)<=set(collapsed) or not set(collapsed)<=set(initial): raise ValueError('Source face continuity')

    def contact_rows(stage, label):
        audit=json.loads((a.audits/f'exact-{label}.json').read_text()); fm=filtered[stage]
        if fm['source_sha256']!=entries[stage]['sha256'] or fm['filtered_sha256']!=audit['stl_sha256']: raise ValueError('Audit hashes differ')
        excluded=set(fm['removed_zero_area_face_indices']); keep=[i for i in range(fm['source_faces']) if i not in excluded]
        if len(keep)!=audit['faces'] or fm['source_faces']!=len(mesh[stage].faces): raise ValueError('Bad filter face count')
        for r in audit['pairs']:
            ids=[keep[i] for i in r['faces']]; tri=mesh[stage].triangles[ids]
            if any(key(x)!=key(y) for x,y in zip(tri,r['vertices_mm'])) or kind(*tri)!=r['kind']: raise ValueError('Contact mismatch')
            yield ids,tri,r['kind']

    rows=[]
    for ids,tri,k in contact_rows('short-edge-collapse','col'+'lapse'):
        source=[collapsed[i] for i in ids]; previous=[initial_by_source[i] for i in source]; before=mesh['initial-weld'].triangles[previous]
        rows.append({'faces':ids,'source_faces':source,'parent_faces':previous,'kind':k,'parent_kind':kind(*before),'parent_shared_vertices':shared(*before),'corner_displacements_mm':np.linalg.norm(tri-before,axis=2).tolist(),'parent_vertices_mm':before.tolist(),'vertices_mm':tri.tolist()})
    collapse_rows=rows
    rows=[]
    for ids,tri,k in contact_rows('edge-split','split'):
        parents=[split[i] for i in ids]; source=[twins[i] for i in parents]; previous=[collapse_by_source[i] for i in source]; before=mesh['short-edge-collapse'].triangles[previous]
        twin_tri=mesh['remove-weld-twins'].triangles[parents]
        if any(key(x)!=key(y) for x,y in zip(before,twin_tri)): raise ValueError('Twins source map coordinate mismatch')
        distance=[]
        for child,parent in zip(tri,before):
            near=trimesh.triangles.closest_point(np.repeat(parent[None,:,:],3,axis=0),child)
            distance.append(np.linalg.norm(child-near,axis=1).tolist())
        initial_ids=[initial_by_source[x] for x in source]; initial_tri=mesh['initial-weld'].triangles[initial_ids]
        rows.append({'faces':ids,'parent_faces_after_twins':parents,'parent_faces_after_short_edges':previous,'parent_faces_after_initial_weld':initial_ids,'source_faces':source,'kind':k,'parent_kind':'same_face' if parents[0]==parents[1] else kind(*before),'parent_shared_vertices':shared(*before),'initial_parent_kind':'same_face' if initial_ids[0]==initial_ids[1] else kind(*initial_tri),'initial_parent_shared_vertices':shared(*initial_tri),'child_vertex_distance_to_parent_triangle_mm':distance,'initial_parent_vertices_mm':initial_tri.tolist(),'parent_vertices_mm':before.tolist(),'vertices_mm':tri.tolist()})
    split_rows=rows
    result={'stage_sha256':{n:entries[n]['sha256'] for n in names},'map_sha256':{e['file']:e['sha256'] for e in [manifest['initialWeldSourceMap'],*manifest['ancestryMaps']]},'short_edges':{'pairs':collapse_rows,'parent_kinds':counts(collapse_rows,'parent_kind'),'parent_shared_vertices':counts(collapse_rows,'parent_shared_vertices'),'maximum_corner_displacement_mm':max(max(max(x) for x in r['corner_displacements_mm']) for r in collapse_rows)},'split':{'pairs':split_rows,'parent_kinds':counts(split_rows,'parent_kind'),'parent_shared_vertices':counts(split_rows,'parent_shared_vertices'),'maximum_child_vertex_distance_to_parent_triangle_mm':max(max(max(x) for x in r['child_vertex_distance_to_parent_triangle_mm']) for r in split_rows)},'limitations':'Source-face map is per non-indexed input, split map per output face; comparisons are Float32 snapshots. Shared-vertex parents were excluded by full broadphase but are classified here. Exact parent contact is not proof the child contact is the same physical subset or that repair created a volume intersection; child-to-parent distance is numerical and sample-based.'}
    print(json.dumps(result,indent=2))

if __name__=='__main__':main()
