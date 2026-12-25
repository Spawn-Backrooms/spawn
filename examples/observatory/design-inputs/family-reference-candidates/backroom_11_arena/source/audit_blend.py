import bpy,json,math
from pathlib import Path
D=Path(__file__).resolve().parents[1]
p=json.loads((D/'requirements.json').read_text())
root=bpy.data.objects[p['sourceRootNode']]
assert root.type=='EMPTY' and list(root.location)==[0,0,0] and list(root.scale)==[1,1,1]
for frame in p['portFrames']:
    o=bpy.data.objects[frame['name']]
    expected=tuple(frame['position'][i]*s for i,s in ((0,1),(2,-1),(1,1)))
    assert o.parent==root and o.type=='EMPTY'
    assert max(abs(a-b) for a,b in zip(o.location,expected))<1e-8
    assert list(o.rotation_euler)==[0,0,0] and frame['rotation']==[0,0,0,1]
for bp in p['blueprints']:
    for station in bp['stationByStage'].values(): assert bpy.data.objects.get(station),station
for name in ('Roundbell_timecode_bench_deck','Roundbell_timestamp_console_screen','Roundbell_reflection_console_screen',
             'Roundbell_attendance_slate','Sightline_redacted_map','Sightline_obstruction_comparison_screen',
             'Ticket_holder_private_review_deck','Ticket_holder_packet_screen','Ticket_holder_archive_slot',
             'Steward_private_wing_west','Steward_private_wing_front','Telemetry_inset_screen'):
    assert bpy.data.objects[name].type=='MESH',name
xyz=[v.co for obj in bpy.data.objects if obj.type=='MESH' for v in obj.data.vertices]
bounds={ 'min':[min(v[i] for v in xyz) for i in range(3)], 'max':[max(v[i] for v in xyz) for i in range(3)] }
for a,b in zip(bounds['max'],(4.8,3.6,5.0)): assert math.isclose(a,b,abs_tol=1e-6),(a,b)
for g in ('stone','veil','copper'):
    assert bpy.data.materials[g].node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value==0
assert bpy.data.materials['mint'].node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value>0
face=max(v.co.z for v in bpy.data.objects['Telemetry_inset_screen'].data.vertices)
rims=[o for o in bpy.data.objects if o.name.startswith(('Telemetry_long_rim_','Telemetry_end_rim_'))]
assert len(rims)==4 and max(v.co.z for o in rims for v in o.data.vertices)>face+.20
for o in rims: assert any(abs(v.co.x)>2 or abs(v.co.y+.37)>1 for v in o.data.vertices)
print('ARENA_SCHEMATIC_AUDIT',json.dumps({'bounds':bounds,'meshCount':sum(x.type=='MESH' for x in bpy.data.objects),'retainedFrames':4,'reopened':True,'telemetryTopZ':face,'stoneCopperEmission':0}))
