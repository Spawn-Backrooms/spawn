"""Author the exact shared GRAIN scene and its four fixed review cameras.

Revision four composes articulated suspended neighbourhoods and three clear
perspective layers. All original master geometry, materials and parent matrices
remain unchanged; only explicit placement wrappers are authored here.
"""
import argparse, hashlib, json, math
from pathlib import Path
from art_composition import build_art_composition
ROOT=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--output',type=Path,default=ROOT/'scene-r3.json')
args=parser.parse_args()
instances=[];routes=[];by_id={}
KITS={
 'archive':'CLUSTER_R3_cantilever_archive','spine':'CLUSTER_R3_service_spine',
 'duplex':'CLUSTER_R3_offset_duplex','lantern':'CLUSTER_R3_review_lantern',
 'hall':'CLUSTER_R3_split_transfer_hall','utility':'CLUSTER_R3_solid_utility_stack'}
# These dimensions and resulting socket coordinates match the authored coupling
# hardware in build_assets.py, not approximate facade-space endpoints.
SOCKET_DIMENSIONS={'archive':(7.2,3.65,5.5),'spine':(4.8,8.2,4.0),
 'duplex':(6.3,3.2,5.2),'lantern':(5.1,3.8,5.2),
 'hall':(10.0,2.75,4.7),'utility':(5.1,5.6,4.8)}
SOCKETS={kind:{'in':[-w/2-.04,h*.45,-d*.24],
 'out':[w/2+.04,h*.70,-d*.24],'economy':[w*.35,-.48,-d*.28]}
 for kind,(w,h,d) in SOCKET_DIMENSIONS.items()}

def instance(id,asset,node,position,yaw=0,scale=1,kind=None):
 value={'id':id,'assetId':asset,'node':node,'position':[round(n,5) for n in position],
  'rotation':[0,yaw,0],'scale':[scale]*3}
 instances.append(value);by_id[id]=(value,kind);return value

def kit(id,kind,position,yaw=0,scale=1):
 return instance(id,'kit',KITS[kind],position,yaw,scale,kind)

def transform(inst,point):
 x,y,z=[point[n]*inst['scale'][n] for n in range(3)];t=inst['rotation'][1]
 return [round(inst['position'][0]+x*math.cos(t)+z*math.sin(t),5),
  round(inst['position'][1]+y,5),round(inst['position'][2]-x*math.sin(t)+z*math.cos(t),5)]

grain=instance('grain-restoration-primary','grain','GRAIN_R3_restoration_room',[-24,0,28],.12)
GRAIN_SOCKETS={'in':[-6.045,3.20,-2.55],'out':[6.045,4.40,-2.85],
 'economy':[5.15,-.535,-1.60],'governance':[4.85,6.055,-2.55]}
def grain_point(point):return transform(grain,point)
def socket(id,name='out'):
 item,kind=by_id[id]
 return transform(item,GRAIN_SOCKETS[name] if item['assetId']=='grain' else SOCKETS[kind][name])

# Compensate the masters' existing authored scene offsets only. Their complete
# subtree/world matrices still pass unchanged through both scene consumers.
MASTER_FLOORS={'dome-01':[-2,3.068,-5],'pyramid-01':[11,3.889,-10],
 'splice-01':[-6,-1.602,9],'tower-01':[-15,4.65,-14]}
def master(id,name,floor,yaw=0,scale=1):
 x,y,z=[n*scale for n in MASTER_FLOORS[name]]
 offset=[x*math.cos(yaw)+z*math.sin(yaw),y,-x*math.sin(yaw)+z*math.cos(yaw)]
 return instance(id,'masters','INSTANCE_'+name,[floor[n]-offset[n] for n in range(3)],yaw,scale)

# Occupied GRAIN hero: solids and narrow service bodies sit behind the facade.
for id,kind,pos,yaw,scale in [
 ('near-left-shoulder','spine',[-37,1,17],.8,1.36),
 ('near-left-under','utility',[-28,-10,20],.18,1.52),
 ('near-left-back','hall',[-36,-7,10],1.48,1.36),
 ('near-left-step','utility',[-41,-10,24],-.25,1.05),
 ('near-left-service','spine',[-31,-18,16],-.12,1.03),
 ('near-left-edge','lantern',[-36,-4,29],.32,1.02),
 ('near-left-archive','archive',[-16,-7,20],-.35,.95),
 ('near-left-crown','utility',[-37,7,25],.35,1.18),
 # Cropped oblique glazing supplies the inhabited room foreground.
 ('near-left-high','archive',[-28,17,38],.29,1.55),
 ('near-left-high-service','utility',[-33,19,27],.45,1.18),
 ('near-right-high','archive',[32,20,37],-.45,1.4),
 ('near-right-low','lantern',[29,-3,35],-.46,1.42),
 ('near-right-service','spine',[37,-4,27],-.52,1.18),
]:kit(id,kind,pos,yaw,scale)
master('original-splice-01','splice-01',[-30,-3,9],.25,1.05)
master('original-dome-01','dome-01',[-17,10,24],-.05,1.02)
master('original-pyramid-01','pyramid-01',[-28,23,38],.12,1.13)
master('original-tower-01','tower-01',[-42,4,10],-.2,1.08)

# Each hub has a solid core, unequal offset arms, narrow service ends and only
# selected glazed studios. Quarter turns expose sides instead of tiled windows.
groups=[
 ('upper-left',[-40,31,-40],[
  ('utility',[0,0,0],.56,1.62),('spine',[-5,8,-3],.9,1.37),
  ('hall',[5,2,5],-.3,1.28),('lantern',[-14,-5,20],.28,1.12),
  ('utility',[10,9,-4],-.42,1.22),('hall',[17,13,-5],.35,1.12),
  ('spine',[5,-13,-4],-.38,1.31),('utility',[-10,15,-5],-.1,1.2),
  ('duplex',[-14,3,-3],.85,1.06),('archive',[4,19,-8],-.25,.95),
  ('utility',[-6,-11,2],.15,1.1),('hall',[12,-7,-9],-.65,.9),
  ('utility',[-13,25,-7],.25,.82),('spine',[-2,27,-13],.45,.74),
  ('hall',[-19,9,-2],-.45,1.25),('utility',[20,-3,1],.3,1.05),
  ('spine',[-15,-7,5],.15,1.1)]),
 ('upper-right',[50,29,-43],[
  ('utility',[0,0,0],-.65,1.78),('hall',[-9,2,6],.55,1.35),
  ('lantern',[-10,-10,23],-.32,1.18),('spine',[9,9,-6],-.72,1.48),
  ('archive',[-12,14,-7],-.3,1.12),('utility',[17,2,3],-.52,1.36),
  ('hall',[8,-9,-5],.95,1.12),('spine',[-3,-16,-4],-.15,.98),
  ('duplex',[17,17,-5],-.62,1.14),('utility',[-5,24,-14],.18,1.18),
  ('hall',[-16,28,-11],-.25,1.05),('utility',[10,24,-13],-.6,.97),
  ('utility',[24,-4,-6],.4,.8),('spine',[-18,-4,0],.65,.9),
  ('hall',[23,26,-17],-.8,.8),
  ('hall',[-23,8,1],.15,1.1),('utility',[25,9,-1],-.25,1.3),
  ('spine',[22,-7,2],-.3,1.04)]),
 ('lower-right',[41,-27,7],[
  ('utility',[0,0,0],-.52,1.68),('hall',[5,5,-8],1.12,1.42),
  ('utility',[-8,-6,4],.38,1.42),('spine',[8,-12,-1],-.3,1.4),
  ('lantern',[-10,5,6],-.37,1.07),('archive',[14,-8,4],-.52,1.1),
  ('hall',[-8,-17,-4],-.72,1.12),('duplex',[9,13,-10],-.5,1.18),
  ('utility',[20,5,-3],.2,.91),('spine',[-3,10,-13],.72,1.18),
  ('hall',[2,-22,3],.12,.96)]),
 ('deep-center',[-5,-43,-65],[
  ('utility',[0,0,0],.4,1.36),('hall',[-7,4,3],-.2,1.24),
  ('spine',[7,-5,-3],-.55,1.32),('utility',[-7,-9,-2],.85,1.1),
  ('archive',[8,9,-5],.42,.95),('duplex',[-4,12,-7],-.42,.92),
  ('hall',[12,-12,2],-.7,.95),('spine',[-10,-16,-6],.7,.95),
  ('utility',[4,-19,-4],.2,1.05)]),
 ('middle-left',[-65,3,-87],[
  ('utility',[0,0,0],.58,1.3),('hall',[8,4,2],-.2,1.12),
  ('spine',[-7,-3,-3],.3,1.12),('lantern',[4,-7,4],.45,.9),
  ('utility',[-3,10,-6],-.3,1.02)]),
 ('middle-right',[59,-3,-102],[
  ('hall',[0,0,0],-.4,1.3),('utility',[5,7,-4],-.5,1.18),
  ('spine',[-6,-7,1],-.72,1.25),('archive',[8,-5,5],-.3,.94),
  ('utility',[-7,8,-6],.2,.95)]),
 ('far-high',[4,26,-164],[
  ('utility',[0,0,0],-.35,1.1),('hall',[-7,5,-2],.4,.96),
  ('spine',[6,-8,-3],-.2,.98),('utility',[-6,-6,4],.45,.92)]),
]
for name,center,parts in groups:
 for index,(kind,delta,yaw,scale) in enumerate(parts):
  kit(f'{name}-{kind}-{index+1:02}',kind,[round(center[n]+delta[n]*(.68 if name.startswith('upper') else .8 if name=='deep-center' else .65),5) for n in range(3)],yaw,round(scale*(1.18 if name.startswith('upper') else 1.3 if name=='deep-center' else 1),5))

# Preserved dome and pyramid crowns remain legible at multiple depths.
for id,name,floor,yaw,scale in [
 ('upper-right-dome','dome-01',[49,54.4,-52.5],-.15,1.25),
 ('upper-right-pyramid','pyramid-01',[34,52,-54],.12,1.18),
 ('upper-left-pyramid','pyramid-01',[-49,54.3,-44.8],-.18,.93),
 ('lower-right-tower','tower-01',[45,-5,-1],-.45,1.12),
 ('deep-center-pyramid','pyramid-01',[-8,-25.5,-71],.2,.9),
 ('deep-center-dome','dome-01',[6,-29,-69],-.2,.72),
 ('middle-left-dome','dome-01',[-67,16,-91],.1,.92),
 ('middle-right-pyramid','pyramid-01',[61,10,-106],-.25,.92),
 ('far-high-dome','dome-01',[4,33,-166],.3,.84),
 ('upper-right-splice','splice-01',[66,30,-37],-.45,.80),
]:master(id,name,floor,yaw,scale)

def straight(id,source,target,radius=.074):
 routes.append({'id':id,'kind':'work','points':[socket(source,'out'),socket(target,'in')],
  'radius':radius,'color':'#4CFFA9','attachments':[
   {'instanceId':source,'socket':'out'},{'instanceId':target,'socket':'in'}]})

def sag_bundle(id,source,target,depth=9,count=4):
 a,b=socket(source,'economy'),socket(target,'economy')
 for cable in range(count):
  # Coupling-side fan starts inside the modeled hardware and separates smoothly.
  offset=(cable-(count-1)/2)*.055
  aa=[a[0]+offset,a[1],a[2]+offset];bb=[b[0]+offset,b[1],b[2]+offset]
  points=[]
  for i in range(49):
   t=i/48
   points.append([round(aa[n]*(1-t)+bb[n]*t-(math.sin(math.pi*t)*(depth+cable*.74) if n==1 else 0),5) for n in range(3)])
  routes.append({'id':f'{id}-{cable+1}','kind':'economy','points':points,'radius':.052,
   'color':'#A86F46','attachments':[{'instanceId':source,'socket':'economy'},{'instanceId':target,'socket':'economy'}]})

# The long-span backbone outlines the central depth corridor. Short local links
# articulate the hubs without turning all of their elevations into a grid.
for id,a,b,r in [
 ('grain-to-right','grain-restoration-primary','upper-right-lantern-03',.082),
 ('grain-to-left','grain-restoration-primary','upper-left-lantern-04',.077),
 ('left-to-right','upper-left-hall-03','upper-right-hall-02',.079),
 ('left-to-right-high','upper-left-archive-10','upper-right-archive-05',.067),
 ('right-to-lower','upper-right-utility-06','lower-right-lantern-05',.08),
 ('grain-to-lower','grain-restoration-primary','lower-right-utility-03',.08),
 ('near-high-to-left','near-left-high','upper-left-utility-01',.074),
 ('near-right-to-upper','near-right-high','upper-right-spine-04',.075),
 ('near-right-to-lower','near-right-low','lower-right-hall-02',.073),
 ('grain-to-deep','near-left-archive','deep-center-hall-02',.065),
 ('lower-to-deep','deep-center-archive-05','lower-right-archive-06',.066),
 ('left-local-a','upper-left-lantern-04','upper-left-hall-06',.072),
 ('left-local-b','upper-left-spine-07','upper-left-hall-03',.068),
 ('left-local-c','upper-left-duplex-09','upper-left-archive-10',.069),
 ('left-local-d','upper-left-utility-08','upper-left-utility-05',.066),
 ('right-local-a','upper-right-lantern-03','upper-right-duplex-09',.074),
 ('right-local-b','upper-right-spine-14','upper-right-archive-05',.07),
 ('right-local-c','upper-right-hall-07','upper-right-utility-06',.067),
 ('right-local-d','upper-right-archive-05','upper-right-utility-12',.071),
 ('lower-local-a','lower-right-utility-03','lower-right-duplex-08',.071),
 ('lower-local-b','lower-right-hall-07','lower-right-spine-04',.067),
 ('lower-local-c','lower-right-lantern-05','lower-right-utility-09',.065),
 ('deep-local-a','deep-center-hall-02','deep-center-archive-05',.062),
 ('deep-local-b','deep-center-spine-08','deep-center-hall-07',.06),
 ('middle-left-local','middle-left-spine-03','middle-left-hall-02',.061),
 ('middle-right-local','middle-right-spine-03','middle-right-archive-04',.061),
 ('left-arm-a','upper-left-hall-15','upper-left-utility-01',.067),
 ('left-arm-b','upper-left-spine-17','upper-left-hall-06',.065),
 ('right-arm-a','upper-right-hall-16','upper-right-utility-17',.068),
 ('right-arm-b','upper-right-spine-18','upper-right-archive-05',.065),
]:straight(id,a,b,r)
for values in [
 ('econ-grain-right','grain-restoration-primary','upper-right-lantern-03',12,3),
 ('econ-left-right','upper-left-hall-03','upper-right-hall-02',10,4),
 ('econ-grain-lower','grain-restoration-primary','lower-right-utility-03',11,4),
 ('econ-right-lower','upper-right-utility-06','lower-right-lantern-05',10,3),
 ('econ-near-high','near-left-high','upper-left-utility-01',9,3),
 ('econ-near-right','near-right-high','upper-right-spine-04',8,3),
 ('econ-deep','deep-center-hall-02','lower-right-hall-07',14,3),
 ('econ-local-left','upper-left-utility-08','upper-left-hall-06',5,2),
 ('econ-local-right','upper-right-archive-05','upper-right-utility-06',6,2),
]:sag_bundle(*values)

ambient={'color':'#D9DEE3','ground':'#10141B','intensity':.47}
environment={'intensity':.25,'sky':'#8B96A2','horizon':'#47505B','ground':'#131820','panels':[
 {'direction':[-.5,.75,.45],'width':.5,'height':.10,'color':'#EDF2F5','intensity':6},
 {'direction':[.85,.25,.2],'width':.12,'height':.55,'color':'#B9CCDF','intensity':2.4}]}
shadow={'extent':130,'near':.1,'far':500,'bias':-.00015,'normalBias':.06,'mapSize':2048}
base_light={'background':'#081319','fogColor':'#15232A','fogDensity':.0024,'ambient':ambient,
 'environment':environment,'key':{'color':'#E5E8EB','intensity':2.35,'position':[35,95,75],
 'target':[0,12,-35],'shadow':shadow},
 'fill':{'color':'#A3B3C3','intensity':.65,'position':[-65,28,15],'target':[-10,5,-30]},'exposure':1.04}
scene={
 'format':'spawn-reference-scene/v1','id':'grain-cluster-r3','revision':6,
 'title':'GRAIN / occupied room and suspended cluster',
 'coordinateSystem':'glTF-Y-up','units':'meters',
 'evidence':'Authored comparison candidate; no live activity, production acceptance or installed room claim.',
 'renderPipeline':{'blenderVersion':'4.3.2','engine':'Cycles CPU','denoising':False,
  'width':1920,'samples':{'world':64,'room':64,'interior':256,'neutral':64},
  'viewTransform':'AgX - Medium High Contrast','output':'JPEG quality 94',
  'fog':'Quadratic camera-depth compositor mist using shared fog color; browser uses FogExp2.',
  'rendererSHA256':hashlib.sha256((ROOT/'render-scene.py').read_bytes()).hexdigest(),
  'masterDecoderSHA256':hashlib.sha256((ROOT/'decode-masters.mjs').read_bytes()).hexdigest(),
  'masterImageAdapterSHA256':hashlib.sha256((ROOT/'png-render-copy.py').read_bytes()).hexdigest(),
  'artComposerSHA256':hashlib.sha256((ROOT/'art_composition.py').read_bytes()).hexdigest(),
  'artSilhouettesSHA256':hashlib.sha256((ROOT/'art-silhouettes-r6.json').read_bytes()).hexdigest(),
  'limitation':'CPU proofs and WebGL use different lighting engines. They share exact source geometry, transforms, sampled connections and fixed cameras; browser captures are qualified separately.'},
 'dependencies':['grain-model','cluster-kit','masters-part01','masters-part02','masters-part03','ref-room','ref-world'],
 'assets':[
  {'id':'grain','type':'glb','dependencyId':'grain-model'},
  {'id':'kit','type':'glb','dependencyId':'cluster-kit'},
  {'id':'masters','type':'glb-parts','parts':['masters-part01','masters-part02','masters-part03'],'bytes':21328124,'sha256':'e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0'},
 ],
 'instances':instances,'routes':routes,
 'artComposition':build_art_composition(instances,routes),
 'lights':[
  {'id':'grain-warm-workbench','type':'point','position':grain_point([-2.8,4.35,-.55]),'color':'#FFD09A','intensity':65,'distance':13,'decay':2},
  {'id':'grain-warm-review','type':'point','position':grain_point([2.65,4.35,-.75]),'color':'#FFD3A3','intensity':42,'distance':11,'decay':2},
  {'id':'near-left-warm-studio','type':'point','position':transform(by_id['near-left-high'][0],[0,3.3,-.3]),'color':'#FFD3A3','intensity':108,'distance':13,'decay':2},
  {'id':'upper-left-warm-studio','type':'point','position':transform(by_id['upper-left-lantern-04'][0],[0,3.45,-.3]),'color':'#FFD09A','intensity':76,'distance':11,'decay':2},
  {'id':'upper-right-warm-studio','type':'point','position':transform(by_id['upper-right-lantern-03'][0],[0,3.45,-.3]),'color':'#FFD09A','intensity':76,'distance':11,'decay':2},
  {'id':'near-right-warm-studio','type':'point','position':transform(by_id['near-right-low'][0],[0,3.45,-.3]),'color':'#FFD09A','intensity':90,'distance':13,'decay':2},
 ],
 'eventPlanes':[
  {'id':'review-plane-near','position':[-15,5,25],'rotation':[0,.12,0],'size':[2.1,4.4],'color':'#FF514D','opacity':.10},
  {'id':'review-plane-right','position':[24.7,25,-33.5],'rotation':[0,-.24,0],'size':[2.2,5.2],'color':'#FF514D','opacity':.10},
  {'id':'review-plane-lower','position':[27.7,-18,11.5],'rotation':[0,.12,0],'size':[1.9,4.0],'color':'#FF514D','opacity':.10},
 ],
 'lighting':base_light,
 'cameras':{
  'world':{'position':[10,30,84],'target':[0,9,-35],'fov':51,'near':.2,'far':500,'aspect':16/9},
  'room':{'position':[0,10,66],'target':[0,10,-48],'fov':62,'near':.1,'far':450,'aspect':16/9},
  'interior':{'position':grain_point([-.45,2.45,4.2]),'target':grain_point([-1.4,1.85,-2.2]),'fov':72,'near':.04,'far':400,'aspect':16/9,
    'lighting':{'fogDensity':.0005,'ambient':{'color':'#DEE0E3','ground':'#222428','intensity':.45},'exposure':1.4,'environment':{**environment,'intensity':.6,'panels':[*environment['panels'],{'direction':[0,.05,1],'width':.9,'height':.7,'color':'#CAD3DE','intensity':1.25}]},'key':{**base_light['key'],'target':grain_point([0,2.5,0]),'shadow':{**shadow,'extent':16,'near':50,'far':180,'bias':-.000025,'normalBias':.012}}}},
  'neutral':{'position':grain_point([15,11,20]),'target':grain_point([0,2.5,0]),'fov':43,'near':.1,'far':450,'aspect':16/9,
    'lighting':{'background':'#343A41','fogDensity':0,'ambient':{'color':'#E3E4E6','ground':'#272A2E','intensity':.85},'exposure':1.0,'environment':{**environment,'intensity':.32},
     'key':{'color':'#FFFFFF','intensity':3.6,'position':[-6,35,62],'target':grain_point([0,2.5,0]),'shadow':{**shadow,'extent':22,'near':10,'far':110,'bias':-.00004,'normalBias':.015}},
     'fill':{'color':'#D8DEE5','intensity':.95,'position':[-50,20,38],'target':grain_point([0,2.5,0])}}},
 },
 'preservation':{'masters':'Original source GLB bytes and material values are unchanged; explicit parent-wrapper placements only.','approvedReferences':'Exact supplied world and room reference bytes are hard-pinned.','existingViews':'Architecture, atlas, journey and model workshop remain independently available.'},
}
args.output.parent.mkdir(parents=True,exist_ok=True)
args.output.write_text(json.dumps(scene,indent=2)+'\n')
print(json.dumps({'output':str(args.output),'revision':scene['revision'],'instances':len(instances),
 'workLinks':sum(r['kind']=='work' for r in routes),'copperCables':sum(r['kind']=='economy' for r in routes),'views':list(scene['cameras'])}))
