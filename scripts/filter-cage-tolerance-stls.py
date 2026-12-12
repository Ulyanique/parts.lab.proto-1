#!/usr/bin/env python3
"""Prepare one exactly nondegenerate diagnostic STL per unique audited input hash."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

spec=importlib.util.spec_from_file_location('flt',Path(__file__).with_name('filter-cage-degenerate-stages.py'))
flt=importlib.util.module_from_spec(spec);spec.loader.exec_module(flt)
sha=lambda b: hashlib.sha256(b).hexdigest()

p=argparse.ArgumentParser(description=__doc__);p.add_argument('source',type=Path);p.add_argument('output',type=Path);a=p.parse_args()
source=a.source.resolve();out=a.output.resolve();out.mkdir(parents=True,exist_ok=False)
rows=json.loads((source/'manifest.json').read_text()); groups={}
for row in rows:
    f=(source/row['filename']).resolve()
    if f.parent!=source: raise ValueError('Invalid input path')
    b=f.read_bytes()
    if sha(b)!=row['sha256']: raise ValueError('Source hash mismatch')
    if row['sha256'] not in groups:
        filtered,kept,removed=flt.filter_bytes(b); name=f'filtered-{len(groups)}.stl'
        (out/name).write_bytes(filtered)
        groups[row['sha256']]={'source_sha256':row['sha256'],'source_face_count':len(kept)+len(removed),'removed_zero_area_face_indices':removed,'filtered_sha256':sha(filtered),'filename':name,'variants':[]}
    groups[row['sha256']]['variants'].append({'name':row['name'],'variant':row['variant'],'source_filename':row['filename']})
result={'limitations':'Exact zero-area triangles removed only for diagnostics. Remaining triangles preserve input order; kth filtered face corresponds to kth unremoved source face. No claims for removed faces or pairs sharing a vertex.','groups':list(groups.values())}
(out/'manifest.json').write_text(json.dumps(result,indent=2)+'\n'); print(out)
