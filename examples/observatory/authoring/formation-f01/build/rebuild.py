"""Rebuild the public F01 installation in Blender 4.3.2. See ../README.md."""
import bpy,sys,json,hashlib,math,os
from pathlib import Path
from mathutils import Matrix,Vector
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
from formation_rooms import link_room
from architecture import add_campus,palette
root=here.parent
checkpoint=root.parent/'world-checkpoint-v1'
output=root/'assembly'/('Observatory-Formation.blend' if '--publish-copy' in sys.argv else 'Observatory-Formation-rebuilt.blend')
if output.exists():
    raise FileExistsError('Move the previous verification rebuild to a different name before proceeding.')
def compare(name, result):
    previous=json.loads((root/'layout'/name).read_text())
    if json.loads(json.dumps(result))!=previous:
        raise ValueError('The reconstruction differs from frozen F01 in '+name)
read=lambda f:json.loads(f.read_text())
digest=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
plan=read(root/'layout/formation.json')
base=checkpoint/'Observatory-first-pass.blend'
assert digest(base)==plan['baseline_sha256']
bpy.ops.wm.open_mainfile(filepath=str(base),use_scripts=False)
bpy.context.preferences.filepaths.save_version=0
bpy.context.preferences.filepaths.file_preview_type='NONE'
scene=bpy.context.scene
def sub(parent,name):
    coll=bpy.data.collections.new(name);parent.children.link(coll)
    return coll
def pad(r,coll):
    n=Vector(r['normal']).normalized();u=Vector((0,0,1));p=Vector(r['door'])
    # X to the right on approach, Y into the room. The landing is 3 mm below
    # the sampled door sill to preserve the original surface where they overlap.
    t=u.cross(n)
    w=max(1.67,min(2.48,r['door_width']+.74))
    length=1.94
    vs=[];fs=[];slots=[]
    colors=palette()
    def extrusion(ar,z,thick,mat):
        a=len(vs);N=len(ar)
        vs.extend([p+t*x+n*y+u*e for e in (z-thick,z) for x,y in ar])
        fs.append([a+i for i in range(N)])
        fs.append([a+N+i for i in reversed(range(N))])
        for i in range(N):
            j=(i+1)%N
            fs.append([a+j,a+i,a+N+i,a+N+j])
        slots.extend([mat]*(2+N))
    def rect(x,y,s,d,z,h,mat):
        extrusion([(x-s/2,y-d/2),(x+s/2,y-d/2),(x+s/2,y+d/2),(x-s/2,y+d/2)],z,h,mat)
    def plate(W,L,H,d,order):
        extrusion([(-W/2,.028),(W/2,.028),(W/2,L-.25),(W/2-.25,L),(-W/2+.25,L),(-W/2,L-.25)],H,d,order)
    plate(w,length,-.003,.113,'cast')
    plate(w-.048,length-.025,-.116,.056,'steel')
    for side in (-1,1):
        rect(side*(w*.31),.845,.117,1.69,-.172,.12,'lip')
        rect(side*(w/2-.097),1.39,.034,.43,-.001,.009,'mint')
        rect(side*(w/2-.054),1.15,.028,.914,-.002,.008,'copper')
    rect(0,length-.059,w-.6,.035,-.0015,.011,'lip')
    rect(0,length-.007,.30,.017,-.062,.018,'mint')
    name=r['site_id']+' | Arrival pad'
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(vs,[],fs);mesh.update()
    mats=list(dict.fromkeys(slots))
    for color in mats:mesh.materials.append(colors[color])
    for face,key in zip(mesh.polygons,slots):face.material_index=mats.index(key)
    o=bpy.data.objects.new(name,mesh);coll.objects.link(o)
    o['site_id']=r['site_id'];o['role']='Arrival pad';o['room_id']=r['id'];o['landing_length_m']=length
    o['use']='Local landing study. No inter-room traversal implied.'
    mod=o.modifiers.new('Small edge break','BEVEL');mod.width=.006;mod.segments=2;mod.limit_method='ANGLE'
    return o
main=sub(scene.collection,'F01 | Observatory formation • Proposed')
main['layout_sha256']=digest(root/'layout/formation.json');main['status']='Proposed'
report=[]
for c in plan['campuses']:
    print('Building',c['name'],flush=True)
    group=sub(main,'F01 | %02d | %s'%(c['number'],c['name']))
    group['campus_id']=c['id'];group['landmark']=c['landmark']
    volumes=sub(group,'F01.%02d | Fitted rooms'%c['number'])
    structure=sub(group,'F01.%02d | %s'%(c['number'],c['landmark']))
    arrival=sub(group,'F01.%02d | Thresholds'%c['number'])
    report.append(add_campus(c,structure))
    for r in c['rooms']:
        if r['status']=='Retained':
            assert scene.objects.get(r['instance']) is not None
            continue
        assert digest(root/r['library'])==r['library_sha256']
        ob=link_room(r['id'],volumes,r['matrix'],checkpoint)
        ob.name=r['instance'];ob['site_id']=r['site_id'];ob['original_model_sha256']=r['sha256']
        ob['facet']=r['facet'];ob['bay']=r['bay'];ob['tier']=r['tier'];ob['proposal']='F01'
        pad(r,arrival)
    for o in group.all_objects:o['campus_id']=c['id']
    for col in group.children:col['campus_id']=c['id']
from couplers import add_couplers
hookups=add_couplers(plan['campuses'],sub(main,'F01 | Structural service ties'))
compare('service-ties.json',hookups)
from formation_photography import ensure_practicals
light_receipt=ensure_practicals(scene,plan,here/'practicals.json')
assert light_receipt['created']==300
print('Restored original in-room lights',light_receipt,flush=True)
rig=sub(main,'F01 | Inspection cameras')
cams={}
for name,s in read(here/'cameras.json').items():
    data=bpy.data.cameras.new('F01 | '+name);ob=bpy.data.objects.new(data.name,data)
    rig.objects.link(ob);cams[name]=ob
    ob.matrix_world=Matrix(s['matrix_world']);data.lens=s['lens_mm'];data.sensor_width=s['sensor_width_mm']
    data.sensor_fit=s['sensor_fit'];data.shift_x,data.shift_y=s['shift_xy']
    data.clip_start=.08;data.clip_end=1800;data.display_size=.75
    ob['view']=name
scene.camera=cams['world-hero'];scene.render.resolution_x=2560;scene.render.resolution_y=1484
scene.render.resolution_percentage=100;scene.render.filepath='//renders/F01-'
scene.render.image_settings.file_format='PNG'
scene.cycles.samples=16;scene.view_settings.exposure=.7;scene.cycles.use_denoising=True;scene.render.film_transparent=False
scene['formation_version']='F01';scene['placement_status']='Study for approval. Preserve all registered placements and paths.'
scene['site_ledger']='//../layout/formation.json'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type!='VIEW_3D':continue
        v=area.spaces.active;v.clip_start=.08;v.clip_end=3200
        v.camera=scene.camera
        v.region_3d.view_location=Vector((0,36,1));v.region_3d.view_distance=230.
        v.region_3d.view_rotation=scene.camera.matrix_world.to_quaternion()
        v.region_3d.view_perspective='CAMERA';v.region_3d.view_camera_zoom=2
        v.shading.type='SOLID';v.shading.color_type='MATERIAL';v.shading.light='STUDIO'
        v.shading.show_cavity=True;v.shading.cavity_type='WORLD';v.overlay.show_overlays=False
        v.shading.background_type='WORLD'
txt=bpy.data.texts.new('00 • F01 | Read me')
txt.write("""SPAWN    /    OBSERVATORY     •     FORMATION   F01

A proposed installation with 110 linked working Backrooms, the original GRAIN and 11 cores.
Open ../index.html for the room register and camera survey. See ../team/ for review sign-off.
Keep formation-f01 and world-checkpoint-v1 side by side. Original room geometry is linked from the checkpoint.
The new groups live under F01 | Observatory formation. Existing placement roots retain their names.
Use F01 | Inspection cameras to inspect each site. Toggle overlays to edit normally.
Structural ties, work signals and economy curves have no implied walking behavior.
Geometry review only. Portraits, private pixels and asset previews are excluded.
""")
bpy.context.view_layer.update()
assert len(bpy.data.libraries)==110
assert len([o for o in main.all_objects if o.get('role')=='Arrival pad'])==110
compare('architecture.json',report)
for media in ('images','movieclips','sounds','volumes','cache_files','masks'):
    if len(getattr(bpy.data,media)):
        raise ValueError('Unexpected media in assembly: '+media)
bpy.ops.wm.save_as_mainfile(filepath=str(output),relative_remap=True,compress=True)
print('SAVED',output,'objects',len(scene.objects),'libraries',len(bpy.data.libraries),flush=True)
