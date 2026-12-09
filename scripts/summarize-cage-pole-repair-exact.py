#!/usr/bin/env python3
"""Summarise independent exact audits and coordinate-identical pairs across sampled stages."""
import argparse
import json
from pathlib import Path


def pair_key(row):
    return tuple(sorted(tuple(sorted(tuple(v) for v in triangle)) for triangle in row['vertices_mm']))


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('filtered',type=Path); p.add_argument('audits',type=Path); p.add_argument('final',type=Path)
    a=p.parse_args(); manifest=json.loads((a.filtered/'filter-manifest.json').read_text())
    by_stage={x['stage']:x for x in manifest['stages']}
    stages=[('raw','raw'),('initial-weld','weld'),('short-edge-collapse','col'+'lapse'),('edge-split','split')]
    rows=[]; seen=[]
    for stage,name in stages:
        data=json.loads((a.audits/f'exact-{name}.json').read_text()); source=by_stage[stage]
        if data['stl_sha256'] != source['filtered_sha256'] or data['faces'] != source['filtered_faces']: raise ValueError('Mismatch with filtered manifest')
        contacts=[x for x in data['pairs'] if x['kind'] != 'disjoint']
        keys={pair_key(x) for x in contacts}
        rows.append({'stage':stage,'source_faces':source['source_faces'],'excluded_degenerate_faces':len(source['removed_zero_area_face_indices']),'filtered_faces':data['faces'],'candidate_pairs':data['candidate_pairs'],'counts':data['classification_counts'],'fcl_pairs':data['fcl_pair_count'],'exact_only':data['exact_only'],'fcl_only':data['fcl_only'],'coordinate_distinct_contact_pairs':len(keys)})
        seen.append(keys)
    final=json.loads(a.final.read_text())
    if final['stl_sha256'] != by_stage['final']['source_sha256'] or final['faces'] != by_stage['final']['source_faces'] or by_stage['final']['removed_zero_area_face_indices']: raise ValueError('Final audit mismatch')
    keys={pair_key(x) for x in final['pairs'] if x['kind'] != 'disjoint'}
    rows.append({'stage':'final','source_faces':final['faces'],'excluded_degenerate_faces':0,'filtered_faces':final['faces'],'candidate_pairs':final['candidate_pairs'],'counts':final['classification_counts'],'fcl_pairs':final['fcl_pair_count'],'exact_only':final['exact_only'],'fcl_only':final['fcl_only'],'coordinate_distinct_contact_pairs':len(keys)})
    seen.append(keys)
    comparisons=[{'from':rows[i]['stage'],'to':rows[i+1]['stage'],'same_coordinate_pairs':len(seen[i]&seen[i+1]),'only_from':len(seen[i]-seen[i+1]),'only_to':len(seen[i+1]-seen[i])} for i in range(len(seen)-1)]
    print(json.dumps({'stages':rows,'consecutive_coordinate_comparisons':comparisons,'limitations':'Removed only exactly zero-area Float32 triangles, excluded pairs sharing any vertex. Not all potential contacts, not proof of solid intersection or identity/causality; different triangulations may describe the same contact.'},indent=2))

if __name__=='__main__': main()
