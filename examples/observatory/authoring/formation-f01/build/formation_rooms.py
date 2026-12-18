"""Build F01 room instances by linking physical objects directly from PR #802's native owners."""
import hashlib
import json
from functools import lru_cache
from pathlib import Path
import os

import bpy
from mathutils import Matrix


@lru_cache(maxsize=1)
def public_selections():
    file=Path(__file__).with_name('public-room-selections.json')
    return json.loads(file.read_text())['rooms']


def _group(room_id,source,row):
    root=bpy.data.collections.new('Formation | '+room_id)
    root['source_room']=room_id
    root['public_owner_sha256']=row['sha256']
    root['source_checkpoint_relative_path']=row['path']
    name_list=sorted({name for names in row['groups'].values() for name in names})
    with bpy.data.libraries.load(str(source),link=True,relative=bool(bpy.data.filepath)) as (available,target):
        missing=set(name_list)-set(available.objects)
        if missing:
            raise ValueError('Objects missing from '+room_id+': '+', '.join(sorted(missing)))
        target.objects=list(name_list)
    objects=dict(zip(name_list,target.objects))
    if len(objects)!=len(name_list) or any(o is None for o in objects.values()):
        raise ValueError('Failed to link every selected native object for '+room_id)
    paths={():root}
    for key,names in sorted(row['groups'].items()):
        path=tuple(key.split(' / ')) if key else ()
        for depth in range(1,len(path)+1):
            prefix=path[:depth]
            if prefix not in paths:
                group=bpy.data.collections.new(room_id+' | '+prefix[-1])
                group['source_collection_path']=' / '.join(prefix)
                paths[prefix[:-1]].children.link(group)
                paths[prefix]=group
        for name in names:
            paths[path].objects.link(objects[name])
    return root


def link_room(room_id,parent_collection,matrix_world=None,library_root=None):
    """Create one local instance. library_root is the sibling world-checkpoint-v1 directory."""
    if library_root is None:
        library_root=Path(__file__).parent.parent.parent/'world-checkpoint-v1'
    row=public_selections()[room_id]
    source=(Path(library_root)/row['path']).absolute()
    if hashlib.sha256(source.read_bytes()).hexdigest()!=row['sha256']:
        raise ValueError('The public native owner failed its recorded hash for '+room_id)
    root=next((c for c in bpy.data.collections if not c.library and c.get('source_room')==room_id
               and c.get('public_owner_sha256')==row['sha256']),None)
    if root is None:
        root=_group(room_id,source,row)
    inst=bpy.data.objects.new('Furnished room | '+room_id,None)
    parent_collection.objects.link(inst)
    inst.instance_type='COLLECTION'
    inst.instance_collection=root
    inst.empty_display_type='PLAIN_AXES'
    inst.empty_display_size=.35
    if matrix_world is not None:
        inst.matrix_world=Matrix(matrix_world)
    inst['room_id']=room_id
    inst['role']='Furnished physical room'
    return inst


def make_links_relative(assembly_path):
    """Rebase to the destination before saving with relative_remap=False."""
    base=Path(assembly_path).absolute().parent
    absolute={lib:Path(bpy.path.abspath(lib.filepath)).absolute() for lib in bpy.data.libraries}
    for lib,target in absolute.items():
        lib.filepath='//'+os.path.relpath(target,base)
