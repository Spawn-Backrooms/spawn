"""Generate the physical-object selection for 110 direct links from the checked-in checkpoint."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import bpy


PHYSICAL = {'MESH', 'CURVE', 'FONT', 'SURFACE', 'META'}


def sha256_file(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_media():
    media = ('images', 'movieclips', 'sounds', 'volumes', 'cache_files', 'masks')
    if any(len(getattr(bpy.data, kind)) for kind in media):
        raise ValueError('Source contains media. Use the published geometry checkpoint.')
    if any(font.packed_file or font.filepath not in ('', '<builtin>') for font in bpy.data.fonts):
        raise ValueError('Source contains an external font.')
    for prop in bpy.data.bl_rna.properties:
        if prop.type != 'COLLECTION':
            continue
        group = getattr(bpy.data, prop.identifier)
        if not hasattr(group, 'values'):
            continue
        for item in group:
            preview = getattr(item, 'preview', None)
            if preview and (preview.image_size[0] or preview.icon_size[0]):
                raise ValueError('Source contains a nonempty asset preview.')


def physical_selection(scene):
    groups = {}
    selected = set()
    for_trees = []
    def visit(layer, lineage):
        coll = layer.collection
        if layer.exclude or coll.hide_render:
            return
        if coll.name in {'02 | Orthographic model views', '03 | Studio lighting'}:
            return
        for_trees.append((coll, lineage))
        for o in coll.objects:
            if o.type in PHYSICAL and not o.hide_render:
                selected.add(o)
        for sub in layer.children:
            visit(sub, lineage+(sub.collection.name,))
    visit(scene.view_layers[0].layer_collection, ())
    physical_count = len(selected)
    for o in list(selected):
        parent = o.parent
        while parent:
            if parent.type=='EMPTY':
                selected.add(parent)
            parent=parent.parent
    for coll, _ in for_trees:
        selected.update(o for o in coll.objects if o.type=='EMPTY' and o.empty_display_type!='IMAGE'
                        and not o.hide_render and o.instance_type=='NONE')
    assigned = set()
    for coll, lineage in for_trees:
        names = sorted(o.name for o in coll.objects if o in selected)
        if names:
            groups[' / '.join(lineage)] = names
            assigned.update(names)
    extra = sorted(o.name for o in selected if o.name not in assigned)
    if extra:
        groups.setdefault('', []).extend(extra)
    return physical_count, groups


def extract(checkpoint, manifest_out, report_out):
    manifest = json.loads((checkpoint/'manifest.json').read_text())
    if manifest['schema'] != 'observatory-editable-checkpoint-v1':
        raise ValueError('Expected the public Observatory geometry checkpoint')
    rows = [r for r in manifest['files'] if r['relative_file'].split('/')[0] in ('rooms', 'featured')
            and Path(r['relative_file']).stem != 'GRAIN-02']
    if len(rows)!=110:
        raise ValueError('Expected 110 external room owners; GRAIN remains in the registered world.')
    index={}
    for row in rows:
        rel = row['relative_file']
        src=checkpoint/rel
        if sha256_file(src)!=row['sha256']:
            raise ValueError('Checkpoint owner hash mismatch for '+rel)
        bpy.ops.wm.open_mainfile(filepath=str(src.absolute()),load_ui=False,use_scripts=False)
        check_media()
        if len(bpy.data.scenes)!=1 or bpy.data.libraries:
            raise ValueError('Unexpected secondary scene or dependency at '+rel)
        n,groups=physical_selection(bpy.context.scene)
        index[src.stem]={'path':rel,'sha256':row['sha256'],'geometry_objects':n,'groups':groups}
    manifest_out.parent.mkdir(exist_ok=True,parents=True)
    manifest_out.write_text(json.dumps({'version':1,'rooms':index},ensure_ascii=False,sort_keys=True,separators=(',',':'))+'\n')
    report_out.parent.mkdir(exist_ok=True,parents=True)
    report_out.write_text(json.dumps({'schema':'F01/public-room-owners-v1','rooms':len(index),
        'physical_geometry_objects':sum(v['geometry_objects'] for v in index.values()),
        'owner_media_datablocks':0,'owner_asset_previews':0,'owner_external_fonts':0,
        'public_checkpoint_manifest_sha256':sha256_file(checkpoint/'manifest.json'),
        'selection_sha256':sha256_file(manifest_out),
        'owners':{k:{'path':v['path'],'public_native_sha256':v['sha256'],'physical_geometry_objects':v['geometry_objects']}
                  for k,v in sorted(index.items())}},indent=2,ensure_ascii=False)+'\n')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--checkpoint',required=True,type=Path)
    parser.add_argument('--selection',required=True,type=Path)
    parser.add_argument('--report',required=True,type=Path)
    a=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    extract(a.checkpoint,a.selection,a.report)
