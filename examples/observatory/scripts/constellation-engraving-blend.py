"""Import the world-space engraved GLB into a standalone, appendable Blender collection.
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P scripts/constellation-engraving-blend.py -- INPUT.glb OUTPUT.blend
"""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Matrix

source, destination = (Path(arg).resolve() for arg in sys.argv[sys.argv.index('--')+1:])
if not source.is_file() or destination.suffix != '.blend' or destination.exists():
    raise ValueError('Supply an existing world-space GLB and a new destination .blend file')
base = Path(__file__).resolve().parents[1]/'web'/'constellation'
rooms = json.loads((base/'placements.json').read_text())['rooms']
placements = {r['id']:r for r in rooms}
details = json.loads((base/'engravings.json').read_text())['rooms']
axis = Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
name = 'F01 | Engraved names'

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source), merge_vertices=False)
scene = bpy.context.scene
scene.name = 'SPAWN | F01 nameplates'
root = bpy.data.collections.new(name)
scene.collection.children.link(root)
campuses = {}
for obj in list(scene.objects):
    assert obj.type=='MESH' and obj['roomId'] in placements
    room = placements[obj['roomId']]
    campus = room['campus']
    if campus not in campuses:
        group = bpy.data.collections.new('Names | '+campus)
        root.children.link(group)
        campuses[campus] = group
    for previous in list(obj.users_collection):
        previous.objects.unlink(obj)
    campuses[campus].objects.link(obj)
    seat = details[room['id']]
    obj['cutDepthMm'] = round(1000*room['scale']*seat['cut'],3)
    obj['mount'] = seat['seat']
    obj['shellSHA256'] = room['sourceSha256']

for col in list(bpy.data.collections):
    if not col.objects and not col.children:
        bpy.data.collections.remove(col)
scene.unit_settings.system = 'METRIC'
scene.unit_settings.length_unit = 'METERS'
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(destination), compress=True)
bpy.ops.wm.open_mainfile(filepath=str(destination), load_ui=False)
root = bpy.data.collections[name]
assert len(root.children)==11 and len(root.all_objects)==111
assert set(obj['roomId'] for obj in root.all_objects)==set(placements)
assert len({obj.data.as_pointer() for obj in root.all_objects})==111
assert any(image.packed_file and tuple(image.size)==(512,512) for image in bpy.data.images)
for obj in root.all_objects:
    room = placements[obj['roomId']]
    assert obj['site']==room['site'] and obj.data.uv_layers and obj.data.color_attributes
    m = room['matrix']
    target = axis @ Matrix([[m[j*4+i] for j in range(4)] for i in range(4)]) @ axis.inverted()
    assert max(abs(obj.matrix_world[i][j]-target[i][j]) for i in range(4) for j in range(4))<1e-5
print('Reopened 111 independent engraved names, 11 campuses, packed stone tile and original transforms.')
