"""Assemble the actual exported SPAWN assets and their named connection points.

The links are a spatial concept. They do not represent live tasks or transfers.
"""
import argparse,json,math,re,sys
from pathlib import Path
import bpy
from mathutils import Vector,Matrix

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'asset_work'));sys.path.insert(0,str(ROOT/'family_work'))
import build_master as core
from build_family import OUT,geometry_info,export_glb,set_render,studio,fit_camera

PLACEMENTS={
    'splice-01':{'path':ROOT/'spawn-asset-master/splice-01.glb','position':(-6,-9,0),'rotation':-5},
    'dome-01':{'path':OUT/'dome-01.glb','position':(-2,5,4),'rotation':-8},
    'pyramid-01':{'path':OUT/'pyramid-01.glb','position':(11,10,5),'rotation':-15},
    'tower-01':{'path':OUT/'tower-01.glb','position':(-15,14,6),'rotation':15},
}

def import_asset(api,name,config):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(config['path']))
    imported=list(set(bpy.data.objects)-before)
    roots=[o for o in imported if o.parent not in imported]
    anchors={}
    for o in imported:
        base=re.sub(r'\.\d{3}$','',o.name)
        if base.startswith('Anchor_'):anchors[base.replace('Anchor_','')]=o
        o.name=name+'::'+base
    inst=api.group('INSTANCE_'+name)
    for o in roots:api.parent(o,inst)
    inst.location=config['position'];inst.rotation_euler.z=math.radians(config['rotation'])
    inst['asset_id']=name;inst['state']='illustrative layout; no live execution state'
    bpy.context.view_layer.update()
    if set(anchors)!=set(('IN','OUT','ECON','GOV')):raise RuntimeError('Missing imported anchors for '+name)
    if name=='splice-01':
        # Retain the original saved GLB unchanged; establish connector frames on
        # this assembly instance for compatible routing with the new assets.
        for role,normal in {'IN':(-1,0,0),'OUT':(1,0,0),'ECON':(0,-1,0),'GOV':(0,0,1)}.items():
            pos=anchors[role].matrix_world.translation.copy()
            direction=inst.matrix_world.to_quaternion()@Vector(normal)
            anchors[role].matrix_world=Matrix.Translation(pos)@direction.to_track_quat('Z','Y').to_matrix().to_4x4()
            anchors[role]['frame_contract']='assembly-local connector frame; local +Z outward'
        bpy.context.view_layer.update()
    # Keep the individual masters fully editable. In the assembled world, join
    # static surfaces per building so the scene has a useful selection granularity
    # and does not carry thousands of independent prop objects through every import.
    meshes=[o for o in imported if o.type=='MESH']
    lamps=[o for o in imported if o.type=='LIGHT']
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:o.select_set(True)
    bpy.context.view_layer.objects.active=meshes[0]
    bpy.ops.object.join()
    surface=bpy.context.view_layer.objects.active
    surface.name=name+'::Surfaces';api.parent(surface,inst)
    for o in list(anchors.values())+lamps:api.parent(o,inst)
    keep={surface,inst,*anchors.values(),*lamps}
    for o in list(bpy.data.objects):
        if o.name.startswith(name+'::') and o not in keep and o.type=='EMPTY':
            bpy.data.objects.remove(o,do_unlink=True)
    bpy.context.view_layer.update()
    return inst,anchors

def deduplicate_materials():
    # Shared maps/materials are byte-identical across this family. Merge only
    # canonical MAT_ names; each asset's custom glazing remains independent.
    pool={}
    for obj in bpy.data.objects:
        if obj.type!='MESH':continue
        for slot in obj.material_slots:
            mat=slot.material
            if not mat:continue
            base=re.sub(r'\.\d{3}$','',mat.name)
            if not base.startswith('MAT_'):continue
            if base in pool:slot.material=pool[base]
            else:pool[base]=mat
    return pool

def sample_cubic(p0,p1,p2,p3,count=72):
    points=[]
    for i in range(count+1):
        t=i/count;u=1-t
        points.append(tuple(u*u*u*p0+3*u*u*t*p1+3*u*t*t*p2+t*t*t*p3))
    return points

def main():
    p=argparse.ArgumentParser();p.add_argument('--render',action='store_true')
    p.add_argument('--width',type=int,default=1920);p.add_argument('--samples',type=int,default=64)
    p.add_argument('--threads',type=int,default=6)
    args=p.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    core.reset()
    # The import materials are authoritative; this API creates only connection geometry.
    api=core.API({})
    api.root.name='SPAWN_FAMILY_02'
    api.root['asset_id']='spawn.architectural-family.02'
    api.root['asset_status']='illustrative four-building assembly; no live task or monetary state'
    instances={};anchors={}
    for name,cfg in PLACEMENTS.items():
        instances[name],anchors[name]=import_asset(api,name,cfg)
    pool=deduplicate_materials()
    api.mat={'green':pool['MAT_SPAWN_4CFFA9_Emitter'],'copper':pool['MAT_Copper_NonEmissive'],
             'metal':pool['MAT_Gunmetal'],'dark':pool['MAT_BlackenedSteel'],'steel':pool['MAT_BrushedSteel']}
    connections=api.group('ILLUSTRATIVE_CONNECTIONS')
    records=[]
    work_pairs=[('tower-01','dome-01'),('splice-01','dome-01'),('dome-01','pyramid-01')]
    for i,(source,dest) in enumerate(work_pairs):
        a=anchors[source]['OUT'].matrix_world.translation.copy()
        b=anchors[dest]['IN'].matrix_world.translation.copy()
        # A slightly elevated, continuous green route remains visually distinct
        # from the three low hanging natural-copper cables.
        delta=b-a
        # Route out of the source's physical side before approaching the target
        # from its outward-facing side. This avoids drawing through the rooms.
        outward_a=anchors[source]['OUT'].matrix_world.to_quaternion()@Vector((0,0,1))
        outward_b=anchors[dest]['IN'].matrix_world.to_quaternion()@Vector((0,0,1))
        lead=min(4.0,max(2.3,delta.length*.20))
        p1=a+outward_a*lead+Vector((0,0,.8));p2=b+outward_b*lead+Vector((0,0,.8))
        points=sample_cubic(a,p1,p2,b)
        route=api.pipe('WORK_ROUTE_'+str(i+1),points,.035,api.mat['green']);api.parent(route,connections)
        route['source']=source+'::Anchor_OUT';route['destination']=dest+'::Anchor_IN'
        route['evidence']='illustrative connection; not a live delivery'
        records.append({'kind':'work','source':route['source'],'destination':route['destination'],
                        'from_blender':list(a),'to_blender':list(b)})
    for i,(source,dest) in enumerate([('tower-01','dome-01'),('dome-01','splice-01'),('dome-01','pyramid-01')]):
        a=anchors[source]['ECON'].matrix_world.translation.copy()
        b=anchors[dest]['ECON'].matrix_world.translation.copy()
        delta=b-a;side=Vector((-delta.y,delta.x,0)).normalized()
        sag=min(6.0,max(2.2,delta.length*.19))
        for lane in range(3):
            offset=side*((lane-1)*.16)
            aa=a+offset;bb=b+offset
            p1=aa+delta*.27+Vector((0,0,-sag));p2=aa+delta*.73+Vector((0,0,-sag))
            ob=api.pipe('ECON_CABLE_%d_%d'%(i+1,lane+1),sample_cubic(aa,p1,p2,bb),.045,api.mat['copper'])
            api.parent(ob,connections)
        records.append({'kind':'economic_attachment','source':source+'::Anchor_ECON','destination':dest+'::Anchor_ECON',
                        'from_blender':list(a),'to_blender':list(b),'state':'illustrative; no transfer amount or financial authority'})
    bpy.context.view_layer.update()
    info=geometry_info(api.root)
    expected={o.name:list(o.matrix_world.translation) for per_asset in anchors.values() for o in per_asset.values()}
    info.update({'asset_id':'spawn.architectural-family.02','name':'SPAWN / architectural family 02',
                 'units':'meters','emission_srgb':'#4CFFA9','copper_emissive':False,
                 'status':'illustrative assembly, not live telemetry','proof_method':'render after GLB reimport',
                 'assembly_organization':'static surfaces joined per building; individual masters retain component hierarchies',
                 'placements':{n:{'position':list(c['position']),'rotation_z_degrees':c['rotation']} for n,c in PLACEMENTS.items()},
                 'scoped_anchors_blender':expected,'connections':records,
                 'meaning':'Green routes indicate proposed work exchange; copper indicates proposed economic attachment. No observed events or balances are asserted.'})
    (OUT/'cluster-02-manifest.json').write_text(json.dumps(info,indent=2))
    set_render(args.width,args.samples,1.6,args.threads)
    studio(info['bounds_blender']);fit_camera(info['bounds_blender'],(21,-36,24),1.6,margin=.88,lens=48,root=api.root)
    bpy.ops.outliner.orphans_purge(do_local_ids=True,do_linked_ids=True,do_recursive=True)
    bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'cluster-02-master.blend'),compress=True)
    export_glb(api.root,OUT/'cluster-02.glb')
    if args.render:
        for o in reversed(core.descendants(api.root)):bpy.data.objects.remove(o,do_unlink=True)
        bpy.ops.import_scene.gltf(filepath=str(OUT/'cluster-02.glb'))
        print('CLUSTER_PROOF_FROM_REIMPORTED_GLB',flush=True)
        bpy.context.scene.render.filepath=str(OUT/'cluster-02-hero.png')
        bpy.ops.render.render(write_still=True)
    print('CLUSTER_COMPLETE',json.dumps({'triangles':info['evaluated_triangles'],'objects':info['renderable_objects']}),flush=True)

if __name__=='__main__':main()
