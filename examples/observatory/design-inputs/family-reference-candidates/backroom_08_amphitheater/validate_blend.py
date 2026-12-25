"""Reopen amphitheater.blend and verify its portable origin and anchor frames."""
from pathlib import Path
import bpy,json,math
req=json.loads((Path(__file__).resolve().parent/'requirements.json').read_text())
root=bpy.data.objects[req['rootNode']]
assert tuple(root.location)==(0,0,0) and tuple(root.scale)==(1,1,1)
assert bpy.context.scene.unit_settings.system=='METRIC'
for a in req['portFrames']:
    obj=bpy.data.objects[a['name']]
    assert obj.parent==root and obj.type=='EMPTY'
    x,y,z=a['position']
    assert all(math.isclose(g,w,abs_tol=1e-7) for g,w in zip(obj.location,(x,-z,y)))
    assert tuple(obj.rotation_euler)==(0,0,0)
    assert json.loads(obj['source_frame_gltf'])==a
for name in ('copper','concrete'):
    assert bpy.data.materials[name].node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value==0
assert len(bpy.data.meshes)>90
assert not bpy.context.scene['productionApproved'] and not bpy.context.scene['installed']
print('PASS: re-opened Blender scene; metric root, 4 exact ports, nonemissive stone/copper, %d meshes'%len(bpy.data.meshes))
