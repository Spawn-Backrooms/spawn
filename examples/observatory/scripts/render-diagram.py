"""Render real architecture and export an exactly aligned orthographic diagram.

Run with Blender. The saved architectural master is opened read-only; all camera,
connection-visibility, compositor and render adjustments exist only in memory.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


def convex_hull(points):
    ordered = sorted(set((round(float(p[0]), 3), round(float(p[1]), 3)) for p in points))
    def cross(o, a, b):
        return (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0])
    lower=[]
    for p in ordered:
        while len(lower)>=2 and cross(lower[-2], lower[-1], p)<=0: lower.pop()
        lower.append(p)
    upper=[]
    for p in reversed(ordered):
        while len(upper)>=2 and cross(upper[-2], upper[-1], p)<=0: upper.pop()
        upper.append(p)
    return [list(p) for p in lower[:-1]+upper[:-1]]


def linear(c):
    return c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4


project = Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser()
parser.add_argument('--source', default=str(project / 'authoring/spawn-family-02/cluster-02-master.blend'))
parser.add_argument('--world', default=str(project / 'web/assets/world.json'))
parser.add_argument('--output', default=str(project / 'web/assets'))
parser.add_argument('--width', type=int, default=1600)
parser.add_argument('--height', type=int, default=1000)
parser.add_argument('--samples', type=int, default=128)
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
bpy.ops.wm.open_mainfile(filepath=args.source)
scene=bpy.context.scene
original_camera=scene.camera
print('ORIGINAL_CAMERA', original_camera.name, original_camera.data.type, original_camera.data.lens, flush=True)
world=json.loads(Path(args.world).read_text())
out=Path(args.output);out.mkdir(parents=True,exist_ok=True)
hidden_connections=[]
for obj in bpy.data.objects:
    if obj.name.startswith(('WORK_ROUTE_', 'ECON_CABLE_')):
        obj.hide_render=True;hidden_connections.append(obj.name)
if len(hidden_connections)!=12: raise RuntimeError('Expected 12 separate work/copper connection objects')

scene.render.engine='CYCLES';scene.cycles.device='CPU'
scene.cycles.samples=args.samples;scene.cycles.use_denoising=False
scene.cycles.max_bounces=7;scene.cycles.transmission_bounces=5;scene.cycles.transparent_max_bounces=6
scene.render.threads_mode='FIXED';scene.render.threads=6
scene.render.resolution_x=args.width;scene.render.resolution_y=args.height;scene.render.resolution_percentage=100
scene.render.pixel_aspect_x=1;scene.render.pixel_aspect_y=1
scene.render.image_settings.file_format='JPEG';scene.render.image_settings.color_mode='RGB';scene.render.image_settings.quality=96
scene.render.film_transparent=False
scene.view_settings.view_transform='Standard';scene.view_settings.look='None';scene.view_settings.exposure=-.12

# Preserve diffuse/environment illumination while making camera rays match UI black.
scene.world.use_nodes=True
nodes=scene.world.node_tree.nodes;links=scene.world.node_tree.links
ambient=nodes.get('Background')
ambient.inputs['Color'].default_value=(.036,.043,.040,1)
ambient.inputs['Strength'].default_value=.4
camera_bg=nodes.new('ShaderNodeBackground');camera_bg.name='DIAGRAM_CameraBackground'
camera_bg.inputs['Color'].default_value=tuple(linear(v/255)*2**.12 for v in (8,14,17))+(1,)
camera_bg.inputs['Strength'].default_value=1
light_path=nodes.new('ShaderNodeLightPath')
mix=nodes.new('ShaderNodeMixShader')
links.new(light_path.outputs['Is Camera Ray'],mix.inputs[0])
links.new(ambient.outputs[0],mix.inputs[1]);links.new(camera_bg.outputs[0],mix.inputs[2])
links.new(mix.outputs[0],nodes.get('World Output').inputs['Surface'])

def from_gltf(p): return Vector((p[0],-p[2],p[1]))

building_vertices={}
depsgraph=bpy.context.evaluated_depsgraph_get()
for building in world['buildings']:
    obj=bpy.data.objects.get(building['surfaceNode'])
    if not obj: raise RuntimeError('Missing source surface '+building['surfaceNode'])
    evaluated=obj.evaluated_get(depsgraph);mesh=evaluated.to_mesh()
    coords=np.empty(len(mesh.vertices)*3,dtype=np.float64);mesh.vertices.foreach_get('co',coords)
    coords=coords.reshape((-1,3))
    matrix=np.array(obj.matrix_world)
    coords=coords@matrix[:3,:3].T+matrix[:3,3]
    building_vertices[building['id']]=coords
    evaluated.to_mesh_clear()
all_points=[a for a in building_vertices.values()]
for points in [r['points'] for r in world['workRoutes']]+[c['points'] for link in world['economicLinks'] for c in link['curves']]:
    p=np.array([from_gltf(v) for v in points]);ts=np.linspace(0,1,73)[:,None];us=1-ts
    all_points.append(us**3*p[0]+3*us**2*ts*p[1]+3*us*ts**2*p[2]+ts**3*p[3])
all_points=np.concatenate(all_points)
direction=Vector((21,-36,24)).normalized()
right=Vector((0,0,1)).cross(direction).normalized();up=direction.cross(right).normalized()
center=Vector(((all_points.min(axis=0)+all_points.max(axis=0))*.5).tolist())
array=all_points-np.array(center)
xs=array@np.array(right);ys=array@np.array(up)
center+=right*float((xs.min()+xs.max())*.5)+up*float((ys.min()+ys.max())*.5)

camera_data=bpy.data.cameras.new('CAM_Diagram_Orthographic')
camera=bpy.data.objects.new('CAM_Diagram_Orthographic',camera_data);scene.collection.objects.link(camera)
camera_data.type='ORTHO';camera_data.ortho_scale=1;camera_data.clip_start=.1;camera_data.clip_end=250
camera.location=center+direction*100
camera.rotation_euler=(center-camera.location).to_track_quat('-Z','Y').to_euler()
frame=camera_data.view_frame(scene=scene)
frame_width=max(p.x for p in frame)-min(p.x for p in frame)
frame_height=max(p.y for p in frame)-min(p.y for p in frame)
camera_data.ortho_scale=max((xs.max()-xs.min())/(frame_width*.86),(ys.max()-ys.min())/(frame_height*.84))
scene.camera=camera
bpy.context.view_layer.update()

def project(point):
    co=world_to_camera_view(scene,camera,point)
    return [round(co.x*args.width,5),round((1-co.y)*args.height,5)]

def project_gltf(point): return project(from_gltf(point))

# For speed, derive the exact affine orthographic image transform once.
origin=np.array(project(Vector((0,0,0))))
projection_matrix=np.array([np.array(project(Vector(v)))-origin for v in ((1,0,0),(0,1,0),(0,0,1))]).T
building_records=[]
for building in world['buildings']:
    bounds=building['bounds'];corners=[]
    for x in (bounds['min'][0],bounds['max'][0]):
        for y in (bounds['min'][1],bounds['max'][1]):
            for z in (bounds['min'][2],bounds['max'][2]):corners.append(project_gltf((x,y,z)))
    corners=np.array(corners)
    actual_projected=building_vertices[building['id']]@projection_matrix.T+origin
    polygon=convex_hull(actual_projected)
    label_gltf=[building['center'][0],bounds['max'][1]+.55,building['center'][2]]
    record={'id':building['id'],'center':project_gltf(building['center']),'label':project_gltf(label_gltf),
        'bounds':{'min':corners.min(axis=0).tolist(),'max':corners.max(axis=0).tolist()},
        'polygon':polygon,'ports':{key:{'position':project_gltf(port['position'])} for key,port in building['ports'].items()}}
    building_records.append(record)
projection={
    'width':args.width,'height':args.height,'image':'./assets/diagram-model.jpg',
    'projection':'Orthographic; px coordinates, origin top-left; exact affine projection of GLB world points',
    'source':'cluster-02-master.blend; original architecture, global connection meshes hidden',
    'camera':{'type':'ORTHO','originalHeroType':original_camera.data.type,'location':list(camera.location),'rotationEuler':list(camera.rotation_euler),'orthoScale':camera_data.ortho_scale,'viewDirectionBlender':[21,-36,24]},
    'buildings':building_records,
    'workRoutes':[{**{k:r[k] for k in ('id','source','target','sourcePort','targetPort')},'points':[project_gltf(v) for v in r['points']]} for r in world['workRoutes']],
    'economicLinks':[{**{k:link[k] for k in ('id','source','target','sourcePort','targetPort')},'curves':[{'node':c['node'],'points':[project_gltf(v) for v in c['points']]} for c in link['curves']]} for link in world['economicLinks']],
    'validation':{'hiddenConnectionMeshes':hidden_connections,'buildingCount':len(building_records),'portCount':sum(len(b['ports']) for b in building_records),'workRoutes':3,'economicCableCurves':9,'sourceMasterModified':False,'renderSamples':args.samples,'renderEngine':'Cycles CPU','denoising':False}
}
(out/'diagram-projection.json').write_text(json.dumps(projection,indent=2)+'\n')
print('PROJECTION_READY',json.dumps({'width':args.width,'height':args.height,'orthoScale':camera_data.ortho_scale,'hullSizes':{b['id']:len(b['polygon']) for b in building_records}}),flush=True)
scene.render.filepath=str(out/'diagram-model.jpg')
bpy.ops.render.render(write_still=True)
print('DIAGRAM_COMPLETE',str(out/'diagram-model.jpg'),flush=True)
