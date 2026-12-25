"""Optional F01 review session. Launch with Blender and the saved formation. No startup file changes."""
import sys, json
from pathlib import Path
import bpy
from mathutils import Vector
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
load=lambda name:json.loads((ROOT/name).read_text())
roster=load('layout/formation.json')
if bpy.context.scene.get('formation_version') != 'F01':
    raise ValueError('Launch with the F01 assembly open.')
sites={r['site_id']:(c,r) for c in roster['campuses'] for r in c['rooms']}
room_options=[(sid,sid+'   '+r['id'],c['name']) for sid,(c,r) in sites.items()]
world_options=[('world-hero','Overview','Front survey'),('world-oblique','Oblique','High survey'),('world-reverse','Reverse','Back survey')]
notices={'COVERS-53':'Lining blocks the approach','ODDLIGHT-99':'Lining blocks the approach','GRAIN-02':'Original step retained','PARALLAX-37':'0.191 m projection','RAVEL-12':'Inferred door','BLINDSTAIR-42':'Inferred door'}
def areas():
    return [a for a in bpy.context.screen.areas if a.type=='VIEW_3D'] if bpy.context.screen else []
def frame(name):
    s=bpy.context.scene
    camera=s.objects.get('F01 | '+name)
    if not camera or camera.type!='CAMERA':
        raise ValueError('Missing F01 inspection camera: '+name)
    s.camera=camera
    s.render.resolution_x,s.render.resolution_y=(1440,950) if name.startswith('campus') else (1800,1044)
    s.render.resolution_percentage=100
    for area in areas():
        view=area.spaces.active
        view.camera=s.camera;view.region_3d.view_perspective='CAMERA'
        view.region_3d.view_camera_zoom=0
        view.overlay.show_overlays=False
        area.tag_redraw()
def find(sid,detail):
    c,r=sites[sid]
    obj=bpy.context.scene.objects[r['instance']]
    for item in bpy.context.selected_objects:item.select_set(False)
    obj.select_set(True);bpy.context.view_layer.objects.active=obj
    n=Vector(r['normal']).normalized()
    if detail:
        pos=Vector(r['door'])+Vector((0,0,1.04))
        aim=-n+Vector((0,0,-.16))
        dist=3.8
    else:
        pos=Vector(r['center'])
        aim=-Vector(r['outward'])-Vector((0,0,.25))
        dist=max(r['width'],r['depth'],r['height'])*1.48
    for area in areas():
        v=area.spaces.active
        v.lens=45;v.clip_start=.025;v.clip_end=3500.
        reg=v.region_3d;reg.view_perspective='PERSP'
        reg.view_rotation=aim.normalized().to_track_quat('-Z','Y')
        reg.view_location=pos;reg.view_distance=dist
        v.overlay.show_overlays=False
        area.tag_redraw()
    return obj
class F01_OT_navigate(bpy.types.Operator):
    bl_idname='f01.navigate'
    bl_label='Inspect site'
    bl_description='Change the survey camera or focus the viewport on the chosen site'
    target:bpy.props.StringProperty()
    def execute(self,ctx):
        sid=ctx.window_manager.f01_site
        if self.target=='world':frame(ctx.window_manager.f01_world)
        elif self.target=='campus':frame('campus-%02d'%sites[sid][0]['number'])
        else:find(sid,self.target=='door')
        return {'FINISHED'}
class F01_PT_review(bpy.types.Panel):
    bl_label='Observatory   /   F01'
    bl_idname='F01_PT_review'
    bl_space_type='VIEW_3D'
    bl_region_type='UI'
    bl_category='F01'
    def draw(self,ctx):
        view=self.layout
        wm=ctx.window_manager
        sid=wm.f01_site
        c,r=sites[sid]
        view.prop(wm,'f01_world',text='')
        view.operator('f01.navigate',text='World camera',icon='CAMERA_DATA').target='world'
        view.separator();view.prop(wm,'f01_site',text='')
        view.label(text='%02d   %s'%(c['number'],c['name']))
        view.label(text=c['landmark'])
        view.operator('f01.navigate',text='Campus camera',icon='CAMERA_DATA').target='campus'
        row=view.row(align=True)
        for k,o in [('room','Room'),('door','Threshold')]:
            row.operator('f01.navigate',text=o).target=k
        view.separator();view.label(text='Door XYZ  /  metres')
        view.label(text='%.2f   %.2f   %.2f'%tuple(r['door']))
        if r['id'] in notices:view.label(text=notices[r['id']],icon='INFO')
        view.label(text='View study  /  '+r['status'])
        view.label(text='Use Save As for edits.')
for cls in (F01_OT_navigate,F01_PT_review):bpy.utils.register_class(cls)
bpy.types.WindowManager.f01_world=bpy.props.EnumProperty(items=world_options,name='World survey')
bpy.types.WindowManager.f01_site=bpy.props.EnumProperty(items=room_options,name='Site')
for area in areas():area.spaces.active.show_region_ui=True
frame('world-hero')
if '--check-f01' in sys.argv:
    for sid,(c,r) in sites.items():
        for detail in (False,True):assert find(sid,detail).name==r['instance']
    names=[q[0] for q in world_options]+['campus-%02d'%i for i in range(1,12)]
    for name in names:
        frame(name)
        assert bpy.context.scene.camera.name=='F01 | '+name
    frame('world-hero')
    print('F01 REVIEW',len(sites),'site selections,',len(names),'survey cameras')
