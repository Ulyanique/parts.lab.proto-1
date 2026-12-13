#!/usr/bin/env python3
"""Join strict edge experiment with independent and prior hash-matched audits."""
import argparse
import hashlib
import json
from pathlib import Path


def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('trial',type=Path);p.add_argument('independent',type=Path);p.add_argument('verified',type=Path);p.add_argument('prior',type=Path);a=p.parse_args()
    results=json.loads((a.trial/'results.json').read_text()); manifest=json.loads((a.trial/'manifest.json').read_text()); independent=json.loads(a.independent.read_text())['results']; verified=json.loads(a.verified.read_text()); prior=json.loads(a.prior.read_text())['rows']
    inputs={(x['name'],x['variant']):x for x in manifest}; checks={(x['name'],x['variant']):x for x in independent}; rows=[]
    for r in results['results']:
        short=r['shortEdgeScale']; variant=f'short-{short}-exact'; m=inputs[(r['id'],variant)]; i=checks[(r['id'],variant)]
        f=(a.trial/m['filename']).resolve(); off=(a.trial/f"{r['id']}-short-{short}-off.stl").resolve()
        if f.parent!=a.trial.resolve() or off.parent!=f.parent or sha(f)!=r['sha256'] or sha(off)!=r['offHash'] or f.read_bytes()!=off.read_bytes() or not r['sameBuffersAsOff']:raise ValueError('Current and no-split STL/buffers differ')
        prev=next(x for x in prior if x['id']==r['id'] and x['short_edge_scale']==short and x['split_search_scale']==0)
        base=next(x for x in prior if x['id']==r['id'] and x['short_edge_scale']==1 and x['split_search_scale']==1)
        if prev['source_sha256']!=r['sha256'] or base['source_sha256']!=r['priorDefaultHash']:raise ValueError('Prior STL hash mismatch')
        for key,old in [('surface_components','edge_components'),('fcl_nonadjacent_pairs','fcl_pairs'),('bad_vertex_links','bad_vertex_links'),('watertight','watertight'),('zero_area_faces','zero_area_faces')]:
            if i[key]!=prev[old]:raise ValueError('Independent audit differs')
        s=r['stats'];
        if s['candidateVisits']!=len(r['examples']) or s['acceptedVisits']+s['rejectedVisits']!=s['candidateVisits']:raise ValueError('Bad counts')
        rows.append({'id':r['id'],'short_edge_scale':short,'source_sha256':r['sha256'],'stats':s,'same_buffers_as_off':r['sameBuffersAsOff'],'same_buffers_as_baseline':r['sameBuffersAsBaseline'],'edge_components':i['surface_components'],'vertex_components':r['metric']['components'],'open_directed_edges':r['metric']['exact']['openDirectedEdges'],'multi_directed_edges':r['metric']['exact']['multiDirectedEdges'],'bad_vertex_links':i['bad_vertex_links'],'watertight':i['watertight'],'zero_area_faces':i['zero_area_faces'],'fcl_pairs':i['fcl_nonadjacent_pairs'],'prior_exact_pairs':prev['exact_pairs'],'prior_exact_classifications':prev['classifications'],'prior_exact_audit_index':prev['exact_audit_index'],'baseline_fcl_pairs':base['fcl_pairs'],'baseline_exact_classifications':base['classifications'],'low_dot':r['metric']['lowDot'],'surface_deviation':r['surfaceDeviation']})
    if len(rows)!=len(checks) or len(rows)!=len(inputs) or verified['verified_examples']!=sum(x['stats']['candidateVisits'] for x in rows):raise ValueError('Missing entries or verification')
    print(json.dumps({'results_sha256':sha(a.trial/'results.json'),'verified_visits':verified['verified_examples'],'rows':rows,'limitations':'Exact collinearity only for visited candidates already passing the ordinary numerical proximity and interior tests. Repeated visits are not distinct points. Surface contacts exclude shared vertices; no volume or mechanical-suitability conclusion.'},indent=2))
if __name__=='__main__':main()
