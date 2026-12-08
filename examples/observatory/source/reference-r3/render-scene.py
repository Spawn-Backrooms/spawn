"""Render the exact committed scene from its exported GLBs and named camera.

Run: blender -b --threads 8 --python render-scene.py -- --view world
The original web-master GLB is decoded losslessly for Blender compatibility.
No material substitution, mesh simplification or camera-only composition occurs.
"""
import bpy,sys,json,math,argparse,hashlib
import numpy as np
from pathlib import Path
from mathutils import Matrix,Vector,Euler

args=argparse.ArgumentParser()
args.add_argument('--view',choices=['world','room','interior','neutral'],default='world')
args.add_argument('--samples',type=int,default=24)
args.add_argument('--width',type=int,default=1600)
args.add_argument('--output',default=None)
args.add_argument('--save-blend',action='store_true')
args.add_argument('--scene',default=None)
args.add_argument('--asset-dir',default=None)
args.add_argument('--masters-render',default=None)
args.add_argument('--final',action='store_true')
args=args.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
ROOT=Path(__file__).resolve().parent
scene_path=Path(args.scene) if args.scene else ROOT/'scene-r3.json'
doc=json.loads(scene_path.read_text())
asset_dir=Path(args.asset_dir) if args.asset_dir else ROOT.parent/'assets'
ASSETS={
 'masters':Path(args.masters_render) if args.masters_render else ROOT/'original-masters-render.glb',
 'grain':asset_dir/'grain-room-r3.glb',
 'kit':asset_dir/'cluster-kit-r3.glb',
}
def sha(file):return hashlib.sha256(Path(file).read_bytes()).hexdigest()
input_paths={'scene':scene_path,'renderer':Path(__file__),**ASSETS}
input_hashes={key:sha(value) for key,value in input_paths.items()}
if args.final:
    pipeline=doc['renderPipeline']
    assert pipeline['blenderVersion']==bpy.app.version_string
    assert pipeline['rendererSHA256']==input_hashes['renderer']
    assert args.width==pipeline['width'] and args.samples==pipeline['samples'][args.view]
bpy.ops.wm.read_factory_settings(use_empty=True)
C=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
CI=C.inverted()

def vec(p):return Vector((p[0],-p[2],p[1]))
def srgb(c):return c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4
def color(hex):return tuple(srgb(int(hex.lstrip('#')[i:i+2],16)/255) for i in (0,2,4))
def descendants(root):
    result=[root]
    for c in root.children:result.extend(descendants(c))
    return result

sources={}; source_objects=[]
for asset_id,file in ASSETS.items():
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(file))
    objects=set(bpy.data.objects)-before
    sources[asset_id]={ob.name:ob for ob in objects}
    source_objects.extend(objects)

render_collection=bpy.data.collections.new('REFERENCE_R3_COMPOSITION')
bpy.context.scene.collection.children.link(render_collection)
for inst in doc['instances']:
    original=sources[inst['assetId']].get(inst['node'])
    if original is None:raise ValueError('Missing exported root: '+inst['node'])
    originals=descendants(original);copies={}
    for ob in originals:
        clone=ob.copy();clone.name=inst['id']+'::'+ob.name
        if ob.animation_data:clone.animation_data_clear()
        render_collection.objects.link(clone);copies[ob]=clone
    for ob,clone in copies.items():
        if ob is original:
            clone.parent=None
            trs=Matrix.Translation(Vector(inst['position'])) @ Euler(inst['rotation'],'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal(Vector(inst['scale']+[1]))
            clone.matrix_world=C @ trs @ CI @ ob.matrix_world.copy()
        else:
            clone.parent=copies[ob.parent]
            clone.matrix_parent_inverse=ob.matrix_parent_inverse.copy()
            clone.matrix_basis=ob.matrix_basis.copy()
for ob in source_objects:ob.hide_render=True;ob.hide_set(True)

def material(name,hex,rough=.45,metal=0,emission=0,alpha=1):
    m=bpy.data.materials.new(name);m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF');c=color(hex)
    bs.inputs['Base Color'].default_value=(*c,1)
    bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal
    bs.inputs['Emission Color'].default_value=(*c,1);bs.inputs['Emission Strength'].default_value=emission
    bs.inputs['Alpha'].default_value=alpha
    return m
work=material('Reference_work_SP AWN_green'.replace(' ',''),'#4CFFA9',.30,0,3.0)
copper=material('Reference_natural_copper_no_emission','#A86F46',.32,.78,0)
event=material('Reference_event_outline','#FF514D',.4,0,1.2)

def tube(name,points,radius,mat):
    curve=bpy.data.curves.new(name,'CURVE');curve.dimensions='3D';curve.resolution_u=1
    curve.bevel_depth=radius;curve.bevel_resolution=2;curve.resolution_u=1
    s=curve.splines.new('POLY');s.points.add(len(points)-1)
    for p,co in zip(s.points,points):p.co=(*vec(co),1)
    ob=bpy.data.objects.new(name,curve);render_collection.objects.link(ob);ob.data.materials.append(mat)
    return ob
for route in doc['routes']:
    tube(route['id'],route['points'],route['radius'],work if route['kind']=='work' else copper)
for plane in doc.get('eventPlanes',[]):
    w,h=plane['size'];rot=Euler(plane['rotation'],'XYZ').to_matrix()
    pos=Vector(plane['position'])
    points=[list(pos+rot@Vector(q)) for q in [(-w/2,-h/2,0),(w/2,-h/2,0),(w/2,h/2,0),(-w/2,h/2,0),(-w/2,-h/2,0)]]
    tube(plane['id']+'::frame',points,.024,event)
    mesh=bpy.data.meshes.new(plane['id']);mesh.from_pydata([vec(p) for p in points[:4]],[],[(0,1,2,3)]);mesh.update()
    obj=bpy.data.objects.new(plane['id'],mesh);render_collection.objects.link(obj)
    pm=material(plane['id']+'::film',plane['color'],.45,0,.8,plane['opacity'])
    obj.data.materials.append(pm)

cam_spec=doc['cameras'][args.view]
lighting={**doc['lighting'],**cam_spec.get('lighting',{})}
for key in ['key','fill']:
    lighting[key]={**doc['lighting'].get(key,{}),**cam_spec.get('lighting',{}).get(key,{})}
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.device='CPU'
scene.cycles.samples=args.samples;scene.cycles.use_denoising=False
scene.cycles.max_bounces=5;scene.cycles.diffuse_bounces=3;scene.cycles.glossy_bounces=3
scene.cycles.transmission_bounces=4;scene.cycles.transparent_max_bounces=8
scene.cycles.sample_clamp_indirect=3.0
scene.render.resolution_x=args.width;scene.render.resolution_y=round(args.width/cam_spec.get('aspect',16/9));scene.render.resolution_percentage=100
output=Path(args.output) if args.output else ROOT/(args.view+'-proof.png')
scene.render.image_settings.file_format='JPEG' if output.suffix.lower() in ['.jpg','.jpeg'] else 'PNG'
scene.render.image_settings.quality=94;scene.render.image_settings.color_mode='RGB'
scene.render.film_transparent=False
scene.world=bpy.data.worlds.new('Shared_reference_atmosphere');scene.world.use_nodes=True
world_nodes=scene.world.node_tree.nodes;bg=world_nodes.get('Background')
# Evaluate the same neutral radiance field as the browser. Soft rectangular
# sources yield real specular cues; no image changes or material replacement.
ambient=lighting.get('ambient',1)
ambient_intensity=ambient if isinstance(ambient,(float,int)) else ambient['intensity']
environment=lighting.get('environment')
if environment:
    w,h=256,128
    phi=2*np.pi*((np.arange(w)+.5)/w-.5)
    theta=np.pi*(1-(np.arange(h)+.5)/h)
    yy=np.cos(theta)[:,None]*np.ones((1,w))
    directions=np.stack((np.sin(theta)[:,None]*np.cos(phi)[None,:],yy,np.sin(theta)[:,None]*np.sin(phi)[None,:]),axis=-1)
    horizon=np.array(color(environment['horizon']))
    ends=np.where(yy[:,:,None]>=0,np.array(color(environment['sky'])),np.array(color(environment['ground'])))
    radiance=horizon+(ends-horizon)*np.sqrt(np.abs(yy[:,:,None]))
    for panel in environment['panels']:
        direction=np.array(panel['direction'],dtype=float);direction/=np.linalg.norm(direction)
        right=np.cross(np.array([0.,1.,0.]),direction)
        right=right/np.linalg.norm(right) if np.linalg.norm(right)>.001 else np.array([1.,0.,0.])
        up=np.cross(direction,right);up/=np.linalg.norm(up)
        facing=directions@direction
        a=np.arctan2(directions@right,facing)/panel['width']
        b=np.arctan2(directions@up,facing)/panel['height']
        weight=np.exp(-2*(a**4+b**4))*panel['intensity']*(facing>0)
        radiance+=weight[:,:,None]*np.array(color(panel['color']))
    rgba=np.concatenate((radiance,np.ones((h,w,1))),axis=-1).astype(np.float32)
    image=bpy.data.images.new('Shared_neutral_reflection_environment',width=w,height=h,float_buffer=True)
    image.colorspace_settings.name='Linear Rec.709';image.pixels.foreach_set(rgba.ravel());image.pack()
    texture=world_nodes.new('ShaderNodeTexEnvironment');texture.image=image
    scene.world.node_tree.links.new(texture.outputs['Color'],bg.inputs['Color'])
    bg.inputs['Strength'].default_value=environment['intensity']
else:
    bg.inputs['Color'].default_value=(*color(ambient.get('color','#D9DEE3') if isinstance(ambient,dict) else '#D9DEE3'),1)
    bg.inputs['Strength'].default_value=.19*ambient_intensity
lightpath=world_nodes.new('ShaderNodeLightPath');camera_bg=world_nodes.new('ShaderNodeBackground')
camera_bg.inputs['Color'].default_value=(*color(lighting['background']),1);camera_bg.inputs['Strength'].default_value=1
mix=world_nodes.new('ShaderNodeMixShader');links=scene.world.node_tree.links
links.new(lightpath.outputs['Is Camera Ray'],mix.inputs[0]);links.new(bg.outputs[0],mix.inputs[1]);links.new(camera_bg.outputs[0],mix.inputs[2]);links.new(mix.outputs[0],world_nodes.get('World Output').inputs['Surface'])

def aim(ob,target):ob.rotation_euler=(vec(target)-ob.location).to_track_quat('-Z','Y').to_euler()
def area(name,position,target,power,hex,size):
    d=bpy.data.lights.new(name,'AREA');d.energy=power;d.color=color(hex);d.shape='DISK';d.size=size
    ob=bpy.data.objects.new(name,d);scene.collection.objects.link(ob);ob.location=vec(position);aim(ob,target);return ob
for name in ['key','fill']:
    s=lighting[name]
    d=bpy.data.lights.new('Shared_'+name,'SUN');d.energy=s['intensity'];d.color=color(s['color']);d.angle=.16
    ob=bpy.data.objects.new('Shared_'+name,d);scene.collection.objects.link(ob);ob.location=vec(s['position']);aim(ob,s.get('target',[0,0,0]))

practical_emitters=[]
for item in doc.get('lights',[]):
    d=bpy.data.lights.new(item['id'],'POINT');d.color=color(item['color']);d.energy=item['intensity']*3.3;d.shadow_soft_size=.35
    ob=bpy.data.objects.new(item['id'],d);scene.collection.objects.link(ob);ob.location=vec(item['position'])
    # These points supply illumination behind the modeled strip diffusers; they
    # are not spherical fixtures. Thin physical glazing otherwise exposes their
    # soft-shadow radius as a bright disk in transmitted or reflected views.
    # Keep diffuse illumination and shadows; modeled strips, not these virtual
    # spheres, remain visible to camera, transmission and glossy rays.
    ob.visible_camera=False
    ob.visible_transmission=False
    ob.visible_glossy=False
    practical_emitters.append(ob)

camera_data=bpy.data.cameras.new('REVIEW_CAMERA_'+args.view);camera=bpy.data.objects.new('REVIEW_CAMERA_'+args.view,camera_data);scene.collection.objects.link(camera)
camera.location=vec(cam_spec['position']);aim(camera,cam_spec['target'])
camera.data.type='PERSP';camera.data.sensor_fit='VERTICAL';camera.data.sensor_height=24
camera.data.lens=12/math.tan(math.radians(cam_spec['fov'])/2)
camera.data.clip_start=cam_spec.get('near',.1);camera.data.clip_end=cam_spec.get('far',500)
scene.camera=camera
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=math.log2(lighting.get('exposure',1));scene.view_settings.gamma=1

# The compositing mist is tied to camera depth and the manifest fog setting.
# Neutral disables it, exposing all geometry and material response.
scene.use_nodes=True;tree=scene.node_tree;tree.nodes.clear()
render=tree.nodes.new('CompositorNodeRLayers');composite=tree.nodes.new('CompositorNodeComposite')
last=render.outputs['Image']
fog=lighting.get('fogDensity',0)
if fog>0:
    bpy.context.view_layer.use_pass_mist=True
    scene.world.mist_settings.start=32
    scene.world.mist_settings.depth=max(110,1/(fog*1.5));scene.world.mist_settings.falloff='QUADRATIC'
    blend=tree.nodes.new('CompositorNodeMixRGB');blend.blend_type='MIX';blend.inputs[2].default_value=(*color(lighting.get('fogColor',lighting['background'])),1)
    tree.links.new(render.outputs['Mist'],blend.inputs[0]);tree.links.new(last,blend.inputs[1]);last=blend.outputs[0]
glare=tree.nodes.new('CompositorNodeGlare');glare.glare_type='FOG_GLOW';glare.quality='HIGH';glare.threshold=1.7;glare.size=7;glare.mix=-.93
tree.links.new(last,glare.inputs[0]);tree.links.new(glare.outputs[0],composite.inputs[0])
output.parent.mkdir(parents=True,exist_ok=True);scene.render.filepath=str(output)
if args.save_blend:bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'shared-scene-r3.blend'))
print('REFERENCE_RENDER_START',json.dumps({'view':args.view,'scene':str(ROOT/'scene-r3.json'),'instances':len(doc['instances']),'samples':args.samples,'resolution':[scene.render.resolution_x,scene.render.resolution_y],'output':str(output)}),flush=True)
bpy.ops.render.render(write_still=True)
assert input_hashes=={key:sha(value) for key,value in input_paths.items()},'Render inputs changed while rendering'
receipt={'format':'spawn-reference-render-receipt/v1','view':args.view,'inputs':input_hashes,
 'camera':cam_spec,'blender':bpy.app.version_string,'engine':'Cycles CPU','samples':args.samples,
 'resolution':[scene.render.resolution_x,scene.render.resolution_y],'denoising':False,
 'practicalEmitterVisibility':[{'id':ob.name,'camera':ob.visible_camera,
  'transmission':ob.visible_transmission,'diffuse':ob.visible_diffuse,
  'glossy':ob.visible_glossy,'shadow':ob.visible_shadow} for ob in practical_emitters],
 'output':output.name,'bytes':output.stat().st_size,'sha256':sha(output),
 'status':'rendered','visualAcceptance':'pending'}
output.with_suffix('.receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
print('REFERENCE_RENDER_COMPLETE',str(output),flush=True)
