"""Run in Blender 4.3.2. Create public native files from an explicitly supplied private release."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile

import bpy

MEDIA = ('images', 'movieclips', 'sounds', 'volumes', 'cache_files', 'texts', 'masks')
ROLES = ('rooms', 'featured', 'workflow', 'equipment-library', 'review-scenes')
FONT_SLOTS = ('font', 'font_bold', 'font_italic', 'font_bold_italic')
PATH = re.compile(r'(?:/(?:workspace|home|mnt|tmp|Users|root|private|usr/share|opt|var)/(?:[^\s"\x00]*))|(?:[A-Za-z]:[\\/])|(?:https?://)|(?:sediment://)|(?:data:[^;]*;base64,)', re.I)
RAW_PATH = re.compile(rb'/(?:workspace|home|mnt|tmp|Users|root|private|usr/share|opt|var)/[^\x00\r\n]{0,2048}')
MAGIC = (b'\x89PNG\r\n\x1a\n', b'JFIF\x00', b'Exif\x00\x00', b'\x76\x2f\x31\x01', b'KTX 11\xbb', b'KTX 20\xbb', b'WEBPVP8')


def digest(b):
    return hashlib.sha256(b).hexdigest()


def identifiers():
    for prop in bpy.data.bl_rna.properties:
        if prop.type == 'COLLECTION':
            group = getattr(bpy.data, prop.identifier)
            if hasattr(group, 'values'):
                yield from group


def scrub_properties(owner):
    for key in list(owner.keys()):
        v = owner.get(key)
        if isinstance(v, str):
            if PATH.search(v) or len(v) > 32768 or 'data:image/' in v.lower():
                del owner[key]
        elif hasattr(v, 'keys'):
            scrub_properties(v)


def node_trees():
    for kind in ('materials', 'worlds', 'lights', 'scenes', 'textures', 'node_groups'):
        for owner in getattr(bpy.data, kind):
            if owner.library:
                continue
            tree = owner if kind == 'node_groups' else getattr(owner, 'node_tree', None)
            if tree:
                yield kind, owner.name, tree


def remove_reference_scenes():
    selected = [s for s in bpy.data.scenes if s.name == '02 | Selected portrait' and not s.library]
    for sc in selected:
        others = set(o for s in bpy.data.scenes if s != sc for o in s.objects)
        unique_objects = set(sc.objects) - others
        def descend(col):
            return {col}.union(*(descend(c) for c in col.children))
        others_cols = set().union(*(descend(s.collection) for s in bpy.data.scenes if s != sc))
        unique_cols = descend(sc.collection)-others_cols-{sc.collection}
        bpy.data.scenes.remove(sc)
        bpy.data.batch_remove(unique_objects | unique_cols)
    return len(selected)


def original_asset(data):
    packed = getattr(data, 'packed_file', None)
    return {'name_key': digest(data.name.encode()), 'packed_sha256': digest(packed.data) if packed else None}


def capture():
    images = {img: original_asset(img) for img in bpy.data.images if not img.library}
    fonts = {ft: original_asset(ft) for ft in bpy.data.fonts if (ft.packed_file or ft.filepath not in ('', '<builtin>')) and not ft.library}
    bindings = []
    for kind, name, tree in node_trees():
        for n in tree.nodes:
            image = getattr(n, 'image', None)
            if image in images:
                bindings.append({'kind': kind, 'owner': name, 'node': n.name, 'slot': 'image', **images[image]})
            if hasattr(n, 'base_path'):
                n.base_path = ''
    for item in bpy.data.curves:
        if item.library:
            continue
        for prop in FONT_SLOTS:
            font = getattr(item, prop, None)
            if font in fonts:
                bindings.append({'kind': 'curves', 'owner': item.name, 'slot': prop, **fonts[font]})
    for c in bpy.data.cameras:
        if c.library:
            continue
        for i,bg in enumerate(c.background_images):
            image = bg.image
            if image in images:
                bindings.append({'kind': 'cameras','owner': c.name,'slot':'background','index':i, **images[image]})
            bg.image = None
    return images, fonts, bindings


def scrub():
    removed_reference_scenes = remove_reference_scenes()
    images, fonts, bindings = capture()
    previews = 0
    for item in identifiers():
        if item.library:
            continue
        scrub_properties(item)
        p = getattr(item, 'preview', None)
        if p and (p.image_size[0] or p.icon_size[0]):
            previews += 1
    for _, _, tree in node_trees():
        for n in tree.nodes:
            scrub_properties(n)
    for sc in bpy.data.scenes:
        if not sc.library:
            sc.render.filepath = ''
            if sc.sequence_editor:
                if len(sc.sequence_editor.sequences_all):
                    raise ValueError('Sequencer requires an explicit media scrub')
                sc.sequence_editor_clear()
    for x in ('grease_pencils','pointclouds'):
        if len(getattr(bpy.data,x,[])):
            raise ValueError('Additional visual representation requires review: '+x)
    if any(m.color_attributes for m in bpy.data.meshes):
        raise ValueError('Mesh colors require independent review for baked imagery')
    for obj in bpy.data.objects:
        if obj.library:
            continue
        for ms in obj.modifiers:
            if ms.type in {'MESH_CACHE','FLUID','DYNAMIC_PAINT','OCEAN','MESH_SEQUENCE_CACHE'}:
                raise ValueError('Cache-bearing modifier requires review')
    if fonts:
        default = next((f for f in bpy.data.fonts if f not in fonts and not f.library), None)
        if not default:
            t = bpy.data.curves.new('Temporary default font provider','FONT')
            default = t.font
            bpy.data.curves.remove(t)
        for f in fonts:
            if f != default:
                f.user_remap(default)
    for group in MEDIA:
        bpy.data.batch_remove([item for item in getattr(bpy.data,group) if not item.library])
    bpy.data.batch_remove(list(fonts))
    bpy.ops.wm.previews_clear(id_type={'ALL'})
    bpy.context.preferences.filepaths.file_preview_type = 'NONE'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.data.orphans_purge(do_local_ids=True,do_linked_ids=False,do_recursive=True)
    return {'dropped_reference_scenes':removed_reference_scenes,'images_removed':len(images),'external_fonts_removed':len(fonts),'asset_previews_removed':previews,'bindings':bindings}


def sanitize_native(src, dst):
    """Native file-global and screen structs can retain unused C string bytes from source paths."""
    b = bytearray(src.read_bytes())
    if b[:9] != b'BLENDER-v':
        raise ValueError('Unsupported Blender binary format')
    off = 12
    while off < len(b):
        code,size,_,_,_ = struct.unpack_from('<4sIQII', b, off)
        if code == b'TEST':
            raise ValueError('Embedded file thumbnail')
        off += 24+size
    if off != len(b):
        raise ValueError('Invalid native block framing')
    # Replace private native filenames in unused C buffers without moving any Blender block.
    # RNA/custom properties were already sanitized. Linked files keep their relative Blender paths.
    path_matches = list(RAW_PATH.finditer(b))
    for m in path_matches:
        b[m.start():m.end()] = bytes(m.end()-m.start())
    for token in MAGIC:
        if token in b:
            raise ValueError('Unexpected embedded image/media signature '+repr(token))
    with tempfile.NamedTemporaryFile(dir=dst.parent, suffix='.zst', delete=False) as tmp:
        pending = Path(tmp.name)
        try:
            subprocess.run(['zstd','-q','-T1','-4','-c'],input=b,stdout=tmp,check=True)
            tmp.flush()
            os.replace(pending,dst)
        finally:
            pending.unlink(missing_ok=True)
    return len(path_matches)


def build(srcroot, dest, path, work):
    rel = path.relative_to(srcroot)
    dst = dest/rel
    dst.parent.mkdir(parents=True,exist_ok=True)
    openfile = path
    if rel.parts[0] == 'review-scenes':
        # Resolve linked datablocks against sanitized native room files.
        mirror = work/'link-mirror'
        mirror.mkdir(exist_ok=True)
        for name in ('rooms','featured'):
            link = mirror/name
            if not link.exists():
                link.symlink_to((dest/name).resolve(),target_is_directory=True)
        openfile = mirror/rel
        openfile.parent.mkdir(exist_ok=True)
        shutil.copyfile(path,openfile)
    bpy.ops.wm.open_mainfile(filepath=str(openfile),load_ui=False,use_scripts=False)
    for lib in bpy.data.libraries:
        if not lib.filepath.startswith('//../') or not (openfile.parent/lib.filepath[2:]).is_file():
            raise ValueError('Unresolved or absolute linked library '+lib.filepath)
    receipt = scrub()
    receipt['libraries'] = sorted(lib.filepath for lib in bpy.data.libraries)
    receipt['relative_file'] = str(rel)
    receipt['owner_native_sha256'] = digest(path.read_bytes())
    native = work/('public-'+path.name)
    bpy.ops.wm.save_as_mainfile(filepath=str(native),copy=True,compress=False,relative_remap=False)
    receipt['native_path_buffers_cleared'] = sanitize_native(native, dst)
    native.unlink()
    receipt['sha256'] = digest(dst.read_bytes())
    receipt['bytes'] = dst.stat().st_size
    return receipt

def catalog_metadata(src, dest, role):
    if role not in ('workflow','equipment-library'):
        return
    # Asset Browser tags use catalog UUIDs. This standard Blender text file makes
    # those tags resolve to their original hierarchy after relocating the curves/meshes.
    catalog=(src/role/'blender_assets.cats.txt').read_text()
    if PATH.search(catalog):
        raise ValueError('Nonportable private path in asset catalog')
    (dest/role/'blender_assets.cats.txt').write_text(catalog)
    if role=='workflow':
        data=json.loads((src/role/'records.json').read_text())
        slots=('artifact_id','owner_room','room_memberships','carrier_asset_id','blender_collection','geometry_status')
        rows=[{slot:r.get(slot) for slot in slots} for r in data['records']]
        if any(PATH.search(json.dumps(r)) for r in rows) or len({r['artifact_id'] for r in rows})!=537:
            raise ValueError('Workflow membership validation failed')
        (dest/role/'records.json').write_text(json.dumps({'records':rows,'templates':data['templates']},indent=2)+'\n')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--receipts',type=Path,required=True)
    parser.add_argument('--work',type=Path,required=True)
    parser.add_argument('--role',choices=ROLES,action='append')
    parser.add_argument('--only',action='append',default=[])
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    src=args.source.resolve(); dest=args.output.resolve()
    if dest == src or src in dest.parents:
        raise ValueError('Provide an independent output folder')
    args.work.mkdir(exist_ok=True,parents=True); args.receipts.mkdir(exist_ok=True,parents=True)
    for role in (args.role or ROLES):
        for source in sorted((src/role).rglob('*.blend')):
            if args.only and source.stem not in args.only:
                continue
            record=build(src,dest,source,args.work)
            (args.receipts/(role+'__'+source.stem+'.json')).write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n')
            print('CHECKPOINT',record['relative_file'],record['bytes'],len(record['bindings']),flush=True)
        if not args.only:
            catalog_metadata(src,dest,role)
