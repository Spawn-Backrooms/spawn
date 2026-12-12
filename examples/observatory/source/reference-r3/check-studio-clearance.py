"""Check imported scene geometry against selected lantern usable interior volumes.

Diagnostic only: uses the committed scene renderer's exact import/placement
prefix, then tests triangle/box overlap against external instance meshes.
Newly authored for this project; run with Blender 4.3.2. Input and output paths
are explicit command-line arguments, and no network access is used.
"""
from pathlib import Path
import argparse,sys
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--renderer',type=Path,required=True)
parser.add_argument('--scene',type=Path,required=True)
parser.add_argument('--asset-dir',type=Path,required=True)
parser.add_argument('--masters-render',type=Path,required=True)
parser.add_argument('--output',type=Path,required=True)
opts=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
diagnostic_source=Path(__file__)
renderer=opts.renderer
sys.argv=[str(renderer),'--','--scene',str(opts.scene),'--asset-dir',str(opts.asset_dir),'--masters-render',str(opts.masters_render)]
__file__=str(renderer)
renderer_text=renderer.read_text()
import_boundary="cam_spec=doc['cameras'][args.view]"
if renderer_text.count(import_boundary)!=1:
 raise ValueError('Renderer import/placement boundary is missing or ambiguous')
exec(compile(renderer_text.split(import_boundary,1)[0],str(renderer),'exec'))
from mathutils.bvhtree import BVHTree
import itertools
bpy.context.view_layer.update()
lo=Vector((-2.20,.22,-2.18));hi=Vector((2.20,3.48,2.04))
corners=[Vector((x,y,z)) for x,y,z in itertools.product((lo.x,hi.x),(lo.y,hi.y),(lo.z,hi.z))]
faces=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
box=BVHTree.FromPolygons(corners,faces,all_triangles=False,epsilon=0)
records=[]
for identifier in ['upper-left-lantern-04','upper-right-lantern-03','near-right-low']:
 inst=next(i for i in doc['instances'] if i['id']==identifier)
 trs=Matrix.Translation(Vector(inst['position'])) @ Euler(inst['rotation'],'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal(Vector(inst['scale']+[1]))
 inverse=(C@trs).inverted();hits=[]
 for ob in render_collection.objects:
  if ob.type!='MESH' or '::' not in ob.name or ob.name.startswith(identifier+'::'):continue
  matrix=inverse@ob.matrix_world
  bounds=[matrix@Vector(v) for v in ob.bound_box]
  if any(max(v[n] for v in bounds)<lo[n] or min(v[n] for v in bounds)>hi[n] for n in range(3)):continue
  verts=[matrix@v.co for v in ob.data.vertices]
  inside=sum(all(lo[n]<v[n]<hi[n] for n in range(3)) for v in verts)
  overlap=box.overlap(BVHTree.FromPolygons(verts,[list(p.vertices) for p in ob.data.polygons],all_triangles=False,epsilon=0))
  if inside or overlap:hits.append({'object':ob.name,'verticesInside':inside,'boundaryTriangleHits':len(overlap)})
 records.append({'instance':identifier,'usableInteriorBounds':{'min':list(lo),'max':list(hi)},'externalMeshIntrusions':hits,'passed':not hits})
result={'format':'spawn-reference-clearance-diagnostic/v1','sceneSHA256':sha(scene_path),'assetSHA256':{k:sha(v) for k,v in ASSETS.items()},'checks':records,'passed':all(r['passed'] for r in records),'scope':'Other imported instance triangles against selected lantern usable interior boxes; excludes the room own furnished geometry, routes, and event planes.'}
result['checkerSHA256']=sha(diagnostic_source)
result['rendererSHA256']=sha(renderer)
out=opts.output;out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,indent=2)+'\n');print('STUDIO_CLEARANCE',json.dumps(result),flush=True)

if not result['passed']:raise SystemExit('Selected studio interior contains external instance triangles')
