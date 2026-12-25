from pathlib import Path
import sys,json
ROOT=Path('/workspace/scratch/b3e88b97904d/spawn-grain-family/examples/observatory')
renderer=ROOT/'source/reference-r3/render-scene.py'
probe_output=Path('/workspace/scratch/b3e88b97904d/grain-r6-build/art-assembly-probe-r2.json')
sys.argv=[str(renderer),'--','--scene',str(ROOT/'web/reference/scene-r3.json'),
 '--asset-dir',str(ROOT/'web/assets/reference-r3'),'--masters-render','/workspace/scratch/b3e88b97904d/grain-r6-build/original-masters-render.glb',
 '--view','world','--samples','64','--width','1920','--final','--output','/workspace/scratch/b3e88b97904d/grain-r6-build/probe-unused.jpg']
__file__=str(renderer)
source=renderer.read_text();marker='bpy.ops.render.render(write_still=True)'
assert source.count(marker)==1
exec(compile(source.split(marker)[0],str(renderer),'exec'))
bpy.context.view_layer.update()
assert art_evidence['roofGroups']==len(art['roofs']) and art_evidence['roofBoxes']==sum(len(roof['boxes']) for roof in art['roofs'])
assert art_evidence['fittings']==len(art['fittings']) and art_evidence['fittingSegments']==sum(len(fitting['segments']) for fitting in art['fittings'])
assert art_evidence['diffusers']>0
original_art=[ob.name for ob in source_objects if ob.type=='MESH' and any(slot.material and slot.material.name.startswith('Comparison_') for slot in ob.material_slots)]
assert original_art==[],original_art
masters=[]
for inst in doc['instances']:
 if inst['assetId']!='masters':continue
 matched=[ob for ob in render_collection.objects if ob.name.startswith(inst['id']+'::') and ob.type=='MESH']
 assert matched
 assert all(not (slot.material and slot.material.name.startswith('Comparison_')) for ob in matched for slot in ob.material_slots)
 masters.append({'id':inst['id'],'meshes':len(matched)})
practicals=[]
for item in doc['lights']:
 ob=next(ob for ob in practical_emitters if ob.name==item['id'])
 expected=item['intensity']*3.3*.58
 assert abs(ob.data.energy-expected)<1e-4
 assert all(abs(a-b)<1e-7 for a,b in zip(ob.data.color,color(item['color'])))
 practicals.append({'id':item['id'],'energy':ob.data.energy,'color':list(ob.data.color)})
mint=[]
for mat in [fixture_material,art_materials['mint']]:
 nodes=mat.node_tree.nodes
 emission=next(n for n in nodes if n.type=='EMISSION')
 ray=next(n for n in nodes if n.type=='LIGHT_PATH')
 gate=next(n for n in nodes if n.type=='MATH')
 assert gate.operation=='SUBTRACT' and gate.inputs[0].default_value==1
 assert gate.inputs[1].links[0].from_node==ray and gate.inputs[1].links[0].from_socket.name=='Is Diffuse Ray'
 assert emission.inputs['Strength'].links[0].from_node==gate
 mint.append({'name':mat.name,'linearColor':list(emission.inputs['Color'].default_value),'diffuseGate':True})
roofs=[]
for roof in art['roofs']:
 observed=[ob for ob in render_collection.objects if ob.name.startswith(roof['instanceId']+'::comparison-roof::')]
 assert len(observed)==len(roof['boxes'])
 roofs.append({'instanceId':roof['instanceId'],'boxes':len(observed),'triangles':sum(len(ob.data.polygons) for ob in observed)})
report={'format':'spawn-reference-art-assembly-probe/v1','status':'PASS','blender':bpy.app.version_string,'inputs':input_hashes,
 'art':art_evidence,'roofs':roofs,'masterPlacementsUnmodified':masters,'originalAssetMaterialSlotsUnmodified':True,'mintMaterials':mint,'pointLights':practicals,
 'scope':'Actual Blender assembly, mesh counts, source material ownership and ray policy; no pixels rendered in this probe.'}
probe_output.write_text(json.dumps(report,indent=2)+'\n')
print('ART_ASSEMBLY_PROBE_PASS',str(probe_output))
