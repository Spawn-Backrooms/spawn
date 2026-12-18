"""Build, export and review the next SPAWN architectural asset family.

Uses the same material/geometry helpers as the preserved SPLICE-01 master.
Studio cameras/lights stay outside each exported asset hierarchy.
"""
import argparse, importlib, json, math, sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'spawn-family-02'
OUT.mkdir(exist_ok=True)
sys.path.insert(0,str(ROOT/'asset_work'))
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_master as core

CONFIG={
    'dome': {'stem':'dome-01','direction':(11,-18,10),'aspect':1.25,
             'lights':[(-1.7,-.8,3.1),(1.7,-.8,3.1),(0,2,3.1)]},
    'pyramid': {'stem':'pyramid-01','direction':(11,-18,10),'aspect':1.25,
                'lights':[(-2,-2.6,1.6),(2,-2.6,1.6)]},
    'tower': {'stem':'tower-01','direction':(11,-19,8),'aspect':.88,
              'lights':[(-.6,-.8,4.5),(.7,-.8,7.5)]},
}
ANCHOR_DIRECTIONS={
    'dome':{'IN':(0,-1,0),'OUT':(1,0,0),'ECON':(-1,0,0),'GOV':(0,1,0)},
    'pyramid':{'IN':(-1,0,0),'OUT':(1,0,0),'ECON':(0,1,0),'GOV':(0,1,0)},
    'tower':{'IN':(-1,0,0),'OUT':(1,0,0),'ECON':(0,1,0),'GOV':(0,-1,0)},
}

def geometry_info(root):
    dg=bpy.context.evaluated_depsgraph_get()
    lows=[];highs=[];triangles=0;objects=0
    for o in core.descendants(root):
        if o.type not in ('MESH','CURVE','FONT'):continue
        e=o.evaluated_get(dg);me=e.to_mesh();me.calc_loop_triangles()
        if me.vertices:
            coords=np.array([o.matrix_world@v.co for v in me.vertices])
            lows.append(coords.min(0));highs.append(coords.max(0))
        triangles+=len(me.loop_triangles);objects+=1;e.to_mesh_clear()
    low=np.min(lows,axis=0);high=np.max(highs,axis=0)
    return {'bounds_blender':{'min':low.tolist(),'max':high.tolist()},
            'evaluated_triangles':triangles,'renderable_objects':objects}

def portable_meshes(root):
    dg=bpy.context.evaluated_depsgraph_get();replacements=[]
    for o in core.descendants(root):
        if o.type in ('CURVE','FONT'):
            me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg)
            replacements.append((o,me))
    for old,me in replacements:
        name=old.name;old.name=name+'_CONVERTED_SOURCE'
        new=bpy.data.objects.new(name,me)
        for collection in old.users_collection:collection.objects.link(new)
        new.parent=old.parent;new.matrix_parent_inverse=old.matrix_parent_inverse.copy();new.matrix_basis=old.matrix_basis.copy()
        for key in old.keys():new[key]=old[key]
        for child in list(old.children):child.parent=new
        bpy.data.objects.remove(old,do_unlink=True)
    bpy.context.view_layer.update()

def export_glb(root,path):
    portable_meshes(root)
    bpy.ops.object.select_all(action='DESELECT')
    for o in core.descendants(root):o.select_set(True)
    bpy.context.view_layer.objects.active=root
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,
        export_yup=True,export_apply=True,export_animations=False,export_cameras=False,
        export_lights=True,export_extras=True,export_materials='EXPORT',export_image_format='AUTO')

def set_render(width,samples,aspect=1.25,threads=6):
    s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.device='CPU'
    s.cycles.samples=samples;s.cycles.use_denoising=False
    s.cycles.max_bounces=7;s.cycles.transmission_bounces=5;s.cycles.transparent_max_bounces=6
    s.render.threads_mode='FIXED';s.render.threads=threads
    s.world.use_nodes=True
    s.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.036,.043,.040,1)
    s.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.40
    s.view_settings.view_transform='Standard';s.view_settings.look='None';s.view_settings.exposure=-.12
    s.render.resolution_x=width;s.render.resolution_y=round(width/aspect);s.render.resolution_percentage=100
    s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA'
    s.render.image_settings.color_depth='8';s.render.film_transparent=False

def fit_camera(bounds,direction,aspect,name='CAM_Hero',margin=.84,lens=56,root=None):
    low=Vector(bounds['min']);high=Vector(bounds['max']);target=(low+high)*.5
    d=Vector(direction).normalized();right=Vector((0,0,1)).cross(d).normalized();up=d.cross(right).normalized()
    tanx=36/(2*lens);tany=tanx/aspect
    if root:
        points=[];dg=bpy.context.evaluated_depsgraph_get()
        for obj in core.descendants(root):
            if obj.type not in ('MESH','CURVE','FONT'):continue
            evaluated=obj.evaluated_get(dg);me=evaluated.to_mesh()
            points.extend(obj.matrix_world@v.co for v in me.vertices)
            evaluated.to_mesh_clear()
    else:points=[Vector((x,y,z)) for x in [low.x,high.x] for y in [low.y,high.y] for z in [low.z,high.z]]
    array=np.array(points)-np.array(target)
    depths=array@np.array(d)
    dist=max(np.max(depths+np.abs(array@np.array(right))/(tanx*margin)),
             np.max(depths+np.abs(array@np.array(up))/(tany*margin)))
    cam=core.camera(name,target+d*(dist+.3),target,lens)
    bpy.context.scene.camera=cam
    return cam

def studio(bounds):
    lo=Vector(bounds['min']);hi=Vector(bounds['max']);center=(lo+hi)*.5
    span=max(hi.x-lo.x,hi.y-lo.y,hi.z-lo.z)
    # Neutral studio illumination is deliberately separate from green practicals.
    scale=(span/10)**2
    core.area_light('STUDIO_Key',center+Vector((-span,-span,span*1.25)),center,1900*scale,span*.8)
    core.area_light('STUDIO_Fill',center+Vector((span,-span*.65,span*.55)),center,1150*scale,span*.7)
    core.area_light('STUDIO_Rim',center+Vector((span*.3,span*.9,span)),center,2200*scale,span*.7)
    core.area_light('STUDIO_Interior',center+Vector((0,-span,0)),center,620*scale,span*.55)

def save_and_review(root,stem,render):
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/(stem+'-master.blend')))
    export_glb(root,OUT/(stem+'.glb'))
    if render:
        for o in reversed(core.descendants(root)):bpy.data.objects.remove(o,do_unlink=True)
        bpy.ops.import_scene.gltf(filepath=str(OUT/(stem+'.glb')))
        print('PROOF_FROM_REIMPORTED_GLB',stem,flush=True)
        bpy.context.scene.render.filepath=str(OUT/(stem+'-hero.png'))
        bpy.ops.render.render(write_still=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--asset',choices=CONFIG,required=True)
    parser.add_argument('--render',action='store_true')
    parser.add_argument('--width',type=int,default=1280)
    parser.add_argument('--samples',type=int,default=48)
    parser.add_argument('--threads',type=int,default=6)
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    cfg=CONFIG[args.asset];stem=cfg['stem']
    core.reset();core.OUT=OUT;core.TEX=OUT/'textures';core.TEX.mkdir(exist_ok=True)
    names={'concrete':'concrete_base.png','rough':'concrete_rough.png','normal':'concrete_normal.png','wood':'ash_timber_base.png'}
    if all((core.TEX/name).exists() for name in names.values()):
        maps={key:bpy.data.images.load(str(core.TEX/name),check_existing=True) for key,name in names.items()}
        for key,im in maps.items():
            if key in ('rough','normal'):im.colorspace_settings.name='Non-Color'
            im.pack()
    else:maps=core.generate_maps()
    api=core.API(core.make_mats(maps))
    api.root.name='SPAWN_'+stem.upper().replace('-','_')
    api.root['asset_id']='spawn.'+stem+'.master.v1'
    api.root['asset_status']='architectural concept asset; no live room or execution state'
    module=importlib.import_module(args.asset)
    print('BUILD_BEGIN',stem,flush=True)
    result=getattr(module,'build_'+args.asset)(api)
    for role,point in result['anchors'].items():
        anchor=api.group('Anchor_'+role);anchor.location=point;api.parent(anchor,result['root'])
        anchor['semantic']=role;anchor['direction_is_visual_only']=True
        normal=ANCHOR_DIRECTIONS[args.asset][role]
        anchor.rotation_euler=Vector(normal).to_track_quat('Z','Y').to_euler()
        anchor['outward_direction_blender']=normal
        anchor['frame_contract']='local +Z points outward from the connector'
    lamps=api.group('PRACTICAL_LIGHTS')
    for i,point in enumerate(cfg['lights']):
        core.point_light('PRACTICAL_GREEN_'+str(i),point,core.GREEN,3.5,lamps)
    bpy.context.view_layer.update()
    info=geometry_info(api.root)
    info.update({'asset_id':'spawn.'+stem+'.master.v1','name':result['name'],
        'status':'reference-inspired architectural master','units':'meters',
        'authoring_coordinates':'Blender Z-up; front -Y','export_coordinates':'glTF +Y-up; front +Z',
        'origin':'center of primary base; scale inferred for the model',
        'ports':{k:list(v) for k,v in result['anchors'].items()},
        'port_outward_directions_blender':{k:list(v) for k,v in ANCHOR_DIRECTIONS[args.asset].items()},
        'emission_srgb':'#4CFFA9','copper_emissive':False,
        'source_reference':'SPAWN suspended architectural world / asset_work/reference/splice-reference.png',
        'design_notes':result.get('design_notes',[]),
        'fidelity':'single-view design interpretation; unseen surfaces and physical dimensions inferred',
        'proof_method':'render after reimporting exported GLB'})
    (OUT/(stem+'-manifest.json')).write_text(json.dumps(info,indent=2))
    set_render(args.width,args.samples,cfg['aspect'],args.threads)
    studio(info['bounds_blender']);fit_camera(info['bounds_blender'],cfg['direction'],cfg['aspect'],root=api.root if args.asset=='dome' else None)
    print('BUILD_COMPLETE',stem,json.dumps({k:info[k] for k in ['evaluated_triangles','renderable_objects','bounds_blender']}),flush=True)
    save_and_review(api.root,stem,args.render)
    print('ASSET_COMPLETE',stem,flush=True)

if __name__=='__main__':main()
