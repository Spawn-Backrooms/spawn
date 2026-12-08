"""Run in Blender with saved .blend loaded; refuses incorrect root, anchors, bounds, materials or work surfaces."""
import bpy
import hashlib
import json
from pathlib import Path
from mathutils import Vector

source=Path(__file__).resolve().parent
expected=json.loads((source/"requirements.json").read_text())
root=bpy.data.objects.get(expected['rootNode'])
assert root and root.type=="EMPTY" and root.parent is None
assert root.location.length==0 and root.rotation_euler.to_quaternion().angle==0
assert tuple(root.scale)==(1.0,1.0,1.0)
assert bpy.context.scene.unit_settings.system=="METRIC"
ports=[]
for p in expected["portFrames"]:
    obj=bpy.data.objects.get(p["name"])
    assert obj and obj.type=="EMPTY" and obj.parent==root, p["name"]
    x,z,neg_y=p["position"]
    error=(obj.location-Vector((x,-neg_y,z))).length
    assert error<=1e-6 and tuple(obj.scale)==(1.,1.,1.),p["name"]
    assert tuple(obj.rotation_quaternion)==(1.0,0.0,0.0,0.0)
    ports.append({"anchor":p["name"],"errorMetres":error,"rotation":"identity"})
objects=[o for o in root.children if o.type=="MESH"]
coords=[o.matrix_world@v.co for o in objects for v in o.data.vertices]
bounds=[[min(v[i] for v in coords),max(v[i] for v in coords)] for i in range(3)]
limits=[[-4.2,4.2],[-3.4,3.4],[0,5.2]]
assert all(abs(x-y)<1e-5 for got,want in zip(bounds,limits) for x,y in zip(got,want)),bounds
features=['BEND take A/B plane 1','BEND take A/B plane 2','BEND target pulse reference','Learner-only archive drawer',
 'DOGEAR protected-line rail','DOGEAR manuscript folio 1','DOGEAR manuscript folio 2','DOGEAR author rationale folio','DOGEAR privacy wing']
assert all(bpy.data.objects.get(x) for x in features)
assert sum(o.name.startswith('Occupancy figure / head') for o in objects)==2
assert sum(o.name.startswith('Sawtooth roof ') for o in objects)==5
assert sum(o.name.startswith('Absorber fin ') for o in objects)==11
hidden={c.name for c in bpy.context.scene.view_layers['Occupied cutaway'].layer_collection.children if c.exclude}
assert hidden=={'Roof','Front','East'}, hidden
mats={}
for name in ('concrete','copper','mint'):
    mat=bpy.data.materials[name]
    node=mat.node_tree.nodes.get('Principled BSDF')
    mats[name]={'displayHex':mat['display_intent'],'emissionStrength':node.inputs['Emission Strength'].default_value}
assert mats['concrete']['emissionStrength']==mats['copper']['emissionStrength']==0 and mats['mint']['displayHex']=='#4cffa9'
print('ACOUSTIC_VERIFY '+json.dumps({'status':'pass','blender':bpy.app.version_string,'root':root.name,
 'boundsBlenderMetres':bounds,'rootLocalPortFrames':ports,'materials':mats,'meshObjects':len(objects),
 'workstationFeatureObjects':features,'cutawayHiddenCollections':sorted(hidden),
 'blendSHA256':hashlib.sha256(Path(bpy.data.filepath).read_bytes()).hexdigest()}))
