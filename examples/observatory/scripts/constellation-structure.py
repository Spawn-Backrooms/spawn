"""Read the public F01 master, keeping campus construction separate from room art."""
import bpy
import sys
import json
import hashlib
import collections
import numpy as np
from pathlib import Path

args = sys.argv[sys.argv.index('--') + 1:]
out = Path(args[0])
out.mkdir(exist_ok=True, parents=True)
source = Path(bpy.data.filepath)
report = json.loads((source.parent / 'readback.json').read_text())
assert report['passed'] and hashlib.sha256(source.read_bytes()).hexdigest() == report['assembly_sha256']
assert len(bpy.data.libraries) == report['relative_libraries_verified']
sc = bpy.context.scene
records = []
with (out / 'scene.bin').open('wb') as blob:
    for obj in sorted(sc.objects, key=lambda o: o.name):
        if obj.hide_render or obj.type not in ('MESH', 'CURVE'):
            continue
        col = obj.users_collection[0].name if obj.users_collection else ''
        if obj.type == 'CURVE':
            ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
            mesh = ev.to_mesh()
        else:
            mesh = obj.data
        if not mesh.polygons:
            continue
        xyz = np.empty((len(mesh.vertices), 3), np.float32)
        mesh.vertices.foreach_get('co', xyz.ravel())
        m = np.array(obj.matrix_world, np.float32)
        xyz = xyz @ m[:3, :3].T + m[:3, 3]
        xyz = xyz[:, [0, 2, 1]].copy()
        xyz[:, 2] *= -1
        mesh.calc_loop_triangles()
        faces = np.empty((len(mesh.loop_triangles), 3), np.uint32)
        mesh.loop_triangles.foreach_get('vertices', faces.ravel())
        materials = [mat.name if mat else '' for mat in mesh.materials]
        which = np.empty(len(faces), np.uint32)
        mesh.loop_triangles.foreach_get('material_index', which)
        records.append(dict(name=obj.name, collection=col, type=obj.type, start=blob.tell(),
                            vertices=len(xyz), triangles=len(faces), materials=materials))
        for array in (xyz, faces, which):
            blob.write(array.tobytes())
        if obj.type == 'CURVE':
            ev.to_mesh_clear()
(out / 'scene.json').write_text(json.dumps(records))
print('Extracted', len(records), 'objects')
