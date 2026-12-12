"""Run: blender -b --python-exit-code 1 --python source.py."""
from pathlib import Path
import sys, json
here=Path(__file__).resolve().parent;sys.path.insert(0,str(here))
import bpy
from model import SHAPES, MAT
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
root=bpy.data.objects.new('Root_backroom_08_amphitheater',None)
scene.collection.objects.link(root)
primary={}
for name in ['Shell_Exterior','Interior_Static','BlastShutter_Front','Colliders_Raycast','Witness_Occupants','Socket_Frames']:
    c=bpy.data.collections.new(name);scene.collection.children.link(c);primary[name]=c
    obj=bpy.data.objects.new(name,None);c.objects.link(obj);obj.parent=root
materials={}
def lin(v):return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
for name,hex in MAT.items():
    m=bpy.data.materials.new(name);m.use_nodes=True
    rgb=[lin(int(hex[i:i+2],16)/255) for i in (1,3,5)];m.diffuse_color=(*rgb,1)
    bsdf=m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=(*rgb,1)
    bsdf.inputs['Roughness'].default_value=.69 if name=='copper' else .84
    if name=='copper': bsdf.inputs['Metallic'].default_value=.66
    if name=='green':
        bsdf.inputs['Emission Color'].default_value=(*rgb,1)
        bsdf.inputs['Emission Strength'].default_value=.75
    materials[name]=m
for name,verts,faces,mat,group in SHAPES:
    collection=primary['Shell_Exterior' if group in ('structure','roof','shell') else 'Witness_Occupants' if group=='people' else 'Interior_Static']
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
    obj=bpy.data.objects.new(name,mesh);collection.objects.link(obj);obj.parent=root;obj.data.materials.append(materials[mat]);obj['part_group']=group
base=here.parents[2]
data=json.loads((base/'web/assets/catalog-v1/catalog.json').read_text())
asset=next(v for v in data['assets'] if v['sourceAssetId']=='backroom_08_amphitheater')
# Existing sockets use identity rotations. glTF to Blender: X,Y,Z -> X,-Z,Y.
for a in asset['anchors']:
    assert a['rotation']==[0,0,0,1],a
    x,y,z=a['position'];obj=bpy.data.objects.new(a['name'],None)
    primary['Socket_Frames'].objects.link(obj);obj.parent=root;obj.location=(x,-z,y);obj.empty_display_type='ARROWS';obj.empty_display_size=.36
    obj['source_frame_gltf']=json.dumps(a,separators=(',',':'))
root['source_asset_id']=asset['sourceAssetId']
root['units']='m; Blender X width, Z height, Y depth'
root['scope']='Replacement schematic only. Shutter and collider names are empty placeholders; no export or installation.'
scene['proposal']=True
scene['productionApproved']=False
scene['installed']=False
bpy.ops.wm.save_as_mainfile(filepath=str(here/'amphitheater.blend'),compress=True)
