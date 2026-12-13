#!/usr/bin/env python3
"""Cross-check and join factor trial, independent STL audits and exact witnesses."""
import argparse
import hashlib
import json
from pathlib import Path


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('trial',type=Path);p.add_argument('independent',type=Path);p.add_argument('filtered',type=Path);a=p.parse_args()
    trial=json.loads((a.trial/'results.json').read_text()); im=json.loads(a.independent.read_text()); fs=json.loads((a.filtered/'manifest.json').read_text())
    independent={(r['name'],r['variant']):r for r in im['results']}
    exact={}
    for i,g in enumerate(fs['groups']):
        r=json.loads((a.filtered/'exact'/f'exact-{i}.json').read_text());w=json.loads((a.filtered/'witness'/f'witness-{i}.json').read_text())
        if r['stl_sha256']!=g['filtered_sha256'] or r['exact_only'] or r['fcl_only'] or w['verified_witness_pairs']!=r['exact_contact_pairs']:raise ValueError('Exact/witness mismatch')
        exact[g['source_sha256']]=(i,g,r,w)
    rows=[]
    for t in trial['results']:
        variant=f"short-{t['shortEdgeScale']}-split-{t['splitSearchScale']}";ind=independent[(t['id'],variant)];i,g,r,w=exact[t['sha256']]
        if g['removed_zero_area_face_indices'] or r['exact_contact_pairs']!=ind['fcl_nonadjacent_pairs']:raise ValueError('Full audit differs or degenerate face removed')
        counts={k:v for k,v in r['classification_counts'].items() if k!='disjoint'}
        rows.append({'id':t['id'],'params':t['params'],'short_edge_scale':t['shortEdgeScale'],'split_search_scale':t['splitSearchScale'],'source_sha256':t['sha256'],'exact_audit_index':i,'same_buffers_as_baseline':t['sameBuffersAsBaseline'],'triangles':t['metric']['triangles'],'vertex_components':t['metric']['components'],'edge_components':ind['surface_components'],'exact_open_directed_edges':t['metric']['exact']['openDirectedEdges'],'exact_multi_directed_edges':t['metric']['exact']['multiDirectedEdges'],'bad_vertex_links':ind['bad_vertex_links'],'watertight':ind['watertight'],'winding_consistent':ind['winding_consistent'],'positive_volume':ind['positive_volume'],'low_dot':t['metric']['lowDot'],'zero_area_faces':ind['zero_area_faces'],'fcl_pairs':ind['fcl_nonadjacent_pairs'],'exact_pairs':r['exact_contact_pairs'],'classifications':counts,'independent_witness_pairs':w['verified_witness_pairs'],'area_fallbacks':len(w['area_fallbacks']),'sampled_surface_deviation':t['surfaceDeviation'],'selected_checks_pass':ind['passes_selected_checks']})
    if len(rows)!=len(independent) or sum(len(g['variants']) for g in fs['groups'])!=len(rows):raise ValueError('Missing/extra variants')
    print(json.dumps({'results_sha256':hashlib.sha256((a.trial/'results.json').read_bytes()).hexdigest(),'mesh_count':len(rows),'unique_stl':len(exact),'removed_exact_zero_area_triangles':0,'rows':rows,'limitations':'The finite set, exact surface-triangle predicates and sampled deviations do not assess solid containment, physical clearance or mechanical suitability. Shared-vertex pairs excluded; vertex/edge component definitions differ. No production change.'},indent=2))

if __name__=='__main__':main()
