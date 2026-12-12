"""Verify straight-route endpoints against exported glTF attachment transforms.

Newly authored for this project. Requires Python 3 and NumPy. All input and
output locations are explicit command-line arguments; no network access.
"""
from pathlib import Path
import argparse,hashlib,json,math,struct,numpy as np
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--scene',type=Path,required=True)
parser.add_argument('--asset-dir',type=Path,required=True)
parser.add_argument('--output',type=Path,required=True)
args=parser.parse_args()
scene_path=args.scene;scene=json.loads(scene_path.read_text())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def trs(node):
 if 'matrix' in node:return np.asarray(node['matrix']).reshape(4,4).T
 t=node.get('translation',node.get('position',[0,0,0]));s=node.get('scale',[1,1,1]);q=node.get('rotation',[0,0,0,1])
 if len(q)==3:
  if q[0]!=0 or q[2]!=0:raise ValueError("Scene Euler rotations must be yaw-only for this diagnostic")
  x=y=z=0;w=1;y=math.sin(q[1]/2);w=math.cos(q[1]/2)
 else:x,y,z,w=q
 m=np.eye(4);m[:3,:3]=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])@np.diag(s);m[:3,3]=t;return m
assets={}
for id,file in [('grain','grain-room-r3.glb'),('kit','cluster-kit-r3.glb')]:
 p=args.asset_dir/file;b=p.read_bytes();g=json.loads(b[20:20+struct.unpack_from('<I',b,12)[0]])
 parents={c:i for i,n in enumerate(g['nodes']) for c in n.get('children',[])}
 def world(i):return world(parents[i])@trs(g['nodes'][i]) if i in parents else trs(g['nodes'][i])
 assets[id]={'hash':sha(p),'anchors':{n['name']:world(i)[:3,3] for i,n in enumerate(g['nodes']) if n.get('extras',{}).get('attachment_role')}}
instances={i['id']:i for i in scene['instances']};records=[]
for route in scene['routes']:
 if route['kind']!='work':continue
 if len(route.get('attachments',[]))!=2 or len(route.get('points',[]))<2:
  raise ValueError('Work route must bind both endpoints: '+route['id'])
 errors=[]
 for endpoint,binding in zip([route['points'][0],route['points'][-1]],route['attachments']):
  inst=instances[binding['instanceId']];prefix='GRAIN_R3' if inst['assetId']=='grain' else inst['node']
  anchor=assets[inst['assetId']]['anchors'][prefix+'_'+binding['socket'].upper()]
  expected=(trs(inst)@np.append(anchor,1))[:3]
  errors.append(float(np.linalg.norm(expected-np.array(endpoint))))
 records.append({'route':route['id'],'endpointErrorsMeters':errors,'passed':max(errors)<1e-5})
if not records:raise ValueError('Scene contains no work routes to check')
receipt={'format':'spawn-reference-work-bindings/v1','sceneSHA256':sha(scene_path),'modelSHA256':{k:v['hash'] for k,v in assets.items()},'routeCount':len(records),'endpointCount':len(records)*2,'toleranceMeters':1e-5,'maximumErrorMeters':max(max(r['endpointErrorsMeters']) for r in records),'checks':records,'passed':all(r['passed'] for r in records),'scope':'Straight green work endpoints are checked against actual exported attachment node ancestor transforms plus scene placement wrappers. Copper fan sample positions remain explicit scene data and intentionally fan across the socket backplate.'}
receipt['checkerSHA256']=sha(Path(__file__))
args.output.parent.mkdir(parents=True,exist_ok=True)
args.output.write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps({k:v for k,v in receipt.items() if k!='checks'}))
if not receipt['passed']:raise SystemExit('One or more work-route endpoints failed the exported socket check')
