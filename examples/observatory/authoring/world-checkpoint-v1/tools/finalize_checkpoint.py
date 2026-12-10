"""Create portable manifests once per-file build and reopen checks have completed."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path


def load_rows(directory):
    rows={}
    for file in sorted(directory.glob('*.json')):
        row=json.loads(file.read_text())
        key=row['relative_file']
        if key in rows:
            raise ValueError('Duplicate release-relative file '+key)
        rows[key]=row
    return rows


def write(path, data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')


def finalize(root, source_rows, verify_rows, rebind_receipt=None):
    expected={'rooms':109,'featured':2,'review-scenes':11,'workflow':11,'equipment-library':1}
    built, verified=load_rows(source_rows),load_rows(verify_rows)
    actual={str(p.relative_to(root)) for role in expected for p in (root/role).rglob('*.blend')}
    if set(built)!=actual or set(verified)!=actual or Counter(p.split('/')[0] for p in actual)!=expected:
        raise ValueError('Incomplete model, role, or validation coverage')
    for key in actual:
        h=hashlib.sha256((root/key).read_bytes()).hexdigest()
        if h!=verified[key]['sha256'] or h!=built[key]['sha256'] or verified[key]['errors']:
            raise ValueError('Changed or failed native file '+key)
    keys=sorted(actual)
    files=[built[k] for k in keys]
    summary={'file_count':len(files),'native_bytes':sum(x['bytes'] for x in files),'files_by_role':expected,
             'room_models':111,'linked_campus_room_sources':sum(len(x['libraries']) for x in files),
             'image_bindings_and_font_bindings':sum(len(x['bindings']) for x in files),
             'reference_only_scenes_removed':sum(x['dropped_reference_scenes'] for x in files),
             'local_image_datablocks_removed':sum(x['images_removed'] for x in files),
             'external_fonts_removed':sum(x['external_fonts_removed'] for x in files),
             'custom_previews_cleared':sum(x['asset_previews_removed'] for x in files)}
    write(root/'manifest.json',{'schema':'observatory-editable-checkpoint-v1','blender_version':'4.3.2',
          'summary':summary,'files':files})
    payload={'schema':'observatory-editable-checkpoint-geometry-v1','summary':summary,
             'source_comparison':'Native per-object/mesh/camera/asset and material-node graph digests matched the private source after excluding its dedicated reference presentation.',
             'files':[verified[k] for k in keys]}
    if rebind_receipt:
        payload['private_rebind_test']=json.loads(rebind_receipt.read_text())
    write(root/'validation.json',payload)
    checks=['README.md','manifest.json','validation.json','workflow/records.json','workflow/blender_assets.cats.txt','equipment-library/blender_assets.cats.txt',*keys,*[
        str(p.relative_to(root)) for p in sorted((root/'tools').glob('*.py'))]]
    if (root/'independent-verification.json').is_file():checks.append('independent-verification.json')
    (root/'SHA256SUMS.txt').write_text(''.join(hashlib.sha256((root/name).read_bytes()).hexdigest()+'  '+name+'\n' for name in sorted(checks)))


if __name__=='__main__':
    p=argparse.ArgumentParser()
    for name in ('checkpoint','receipts','verified'):
        p.add_argument('--'+name,type=Path,required=True)
    p.add_argument('--rebind-proof',type=Path)
    a=p.parse_args()
    finalize(a.checkpoint,a.receipts,a.verified,a.rebind_proof)
