"""Reattach private shader images and fonts using the owner's exact archived .blend."""
import argparse
import hashlib
import json
from pathlib import Path
import sys

import bpy


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def restore(checkpoint, rel, owner_file, output):
    record = next(r for r in json.loads((checkpoint/'manifest.json').read_text())['files']
                  if r['relative_file'] == rel)
    pub = (checkpoint / rel).resolve()
    owner_file = owner_file.resolve()
    output = output.resolve()
    if (pub == output or owner_file == output or checkpoint.resolve() in output.parents or
            output.exists() or not output.parent.is_dir()):
        raise ValueError('Use a new private output file outside the checkpoint')
    if sha256(pub.read_bytes()) != record['sha256'] or sha256(owner_file.read_bytes()) != record['owner_native_sha256']:
        raise ValueError('Public scene or private source did not match the recorded SHA-256')
    bpy.ops.wm.open_mainfile(filepath=str(pub), load_ui=False, use_scripts=False)
    required = {'images': {}, 'fonts': {}}
    for row in record['bindings']:
        tag = 'fonts' if row['slot'].startswith('font') else 'images'
        required[tag][row['name_key']] = row['packed_sha256']
    by_key = {}
    selected = {}
    with bpy.data.libraries.load(str(owner_file),link=False) as (data_in,data_out):
        for tag, keys in required.items():
            names = [name for name in getattr(data_in,tag) if sha256(name.encode()) in keys]
            if len(names) != len(keys):
                raise ValueError('Private asset absent from source library')
            selected[tag] = tuple(names)
            setattr(data_out,tag,names)
    for tag, names in selected.items():
        for name, item in zip(names,getattr(data_out,tag)):
            key=sha256(name.encode())
            expected=required[tag][key]
            if (not item or (expected and (not item.packed_file or
                     sha256(item.packed_file.data) != expected))):
                raise ValueError('Private asset bytes failed verification')
            by_key[key] = item
    for row in record['bindings']:
        parent = getattr(bpy.data,row['kind'])[row['owner']]
        val=by_key[row['name_key']]
        if row['slot']=='image':
            tree = parent if row['kind']=='node_groups' else parent.node_tree
            tree.nodes[row['node']].image=val
        elif row['slot']=='background':
            while len(parent.background_images)<=row['index']:
                parent.background_images.new()
            parent.background_images[row['index']].image = val
        else:
            setattr(parent,row['slot'],val)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(output),compress=True)
    print('Restored',len(record['bindings']),'bindings in',output.name)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--checkpoint',type=Path,required=True)
    parser.add_argument('--scene',required=True,help='Release-relative .blend path')
    parser.add_argument('--owner-file',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    restore(args.checkpoint,args.scene,args.owner_file,args.out)
