"""Reopen the .blend and verify its frozen source bindings in Blender 4.3.2."""
from pathlib import Path
import hashlib
import json
import xml.etree.ElementTree as ET
import bpy
from mathutils import Vector
p=Path(__file__).resolve().parent
repo=p.parents[2]
req=json.loads((p/'requirements.json').read_text())
for s in req['sourcePins']:
    data=(repo/s['path']).read_bytes()
    assert len(data)==s['bytes'] and hashlib.sha256(data).hexdigest()==s['sha256']
canonical=json.loads((repo/'authoring/blueprint-assets.v1.json').read_text())['blueprints']
for row in req['blueprints']:
    assert row==next(x for x in canonical if x['blueprintId']==row['blueprintId'])
assert req['stageCounts']=={'CHALKMARK-65':3,'FLYPOST-22':3}
stages=next(r for r in req['blueprints'] if r['blueprintId']=='CHALKMARK-65')['interior']['workflow']
assert stages[1]['inputStepIds']==[] and 'inputStepIds' not in stages[0] and 'inputStepIds' not in stages[2]
root=bpy.data.objects[req['rootNode']]
assert root.type=='EMPTY' and root.parent is None
for f in req['portFrames']:
    o=bpy.data.objects[f['name']]
    assert o.type=='EMPTY' and o.parent==root
    assert max(abs(a-b) for a,b in zip(o.location,f['positionBlender']))<1e-6
    assert tuple(o.rotation_quaternion)==(1,0,0,0) and tuple(o.scale)==(1,1,1)
mesh=[o for o in root.children if o.type=='MESH']
pts=[o.matrix_world @ v.co for o in mesh for v in o.data.vertices]
bounds=[[min(x[i] for x in pts) for i in range(3)],[max(x[i] for x in pts) for i in range(3)]]
for a,b in zip(bounds,[[-4.3,-3.7,0],[4.3,3.7,5.8]]):
    assert max(abs(x-y) for x,y in zip(a,b))<1e-5,(a,b)
materials=bpy.data.materials
for name in ('stone','copper'):
    assert materials[name].node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value==0
assert materials['mint'].node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value>0
for refs in req['workstationBindings'].values():
    assert all(any(o.name.startswith(n) for o in mesh) for n in refs)
assert [o.name for o in mesh if o.name.startswith('Copper gimbal axis')].__len__()==2
gov=bpy.data.objects['Anchor_GOV'].location
for dx in (-.35,0,.35):
    for dy in (-.35,0,.35):
        probe=Vector((gov.x+dx,gov.y+dy,gov.z+.015))
        hit,*_=bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(),probe,Vector((0,0,1)),distance=2)
        assert not hit,list(probe)
sheets=list((p/'views').glob('*.svg'))
assert len(sheets)==8
for f in sheets:
    assert ET.parse(f).getroot().attrib['viewBox']=='0 0 920 700'
    assert f.with_suffix('.png').read_bytes()[:8]==b'\x89PNG\r\n\x1a\n'
print('SCHEMATIC_PASS',json.dumps(dict(meshObjects=len(mesh),bounds=bounds,sourcePins=len(req['sourcePins']),stageCounts=req['stageCounts'],retainedFrames=len(req['portFrames']),govUpwardRays=9,views=len(sheets))))
