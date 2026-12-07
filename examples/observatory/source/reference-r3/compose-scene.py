"""Author one explicit, shared glTF-coordinate review scene.

All placements, route samples and cameras are serialized. Both the browser and
the exported-model proof renderer consume these same values. This composition
is a proposed visual slice, not a named-campus or installed-room roster.
"""
import json,math,random,hashlib
from pathlib import Path

ROOT=Path(__file__).resolve().parent
OUT=ROOT/'scene-r3.json'
instances=[]; routes=[]
KITS={
 'archive':'CLUSTER_R3_cantilever_archive',
 'spine':'CLUSTER_R3_service_spine',
 'duplex':'CLUSTER_R3_offset_duplex',
 'lantern':'CLUSTER_R3_review_lantern',
 'hall':'CLUSTER_R3_split_transfer_hall',
 'utility':'CLUSTER_R3_solid_utility_stack',
}

def instance(id,asset,node,position,yaw=0,scale=1):
    value={'id':id,'assetId':asset,'node':node,'position':position,
           'rotation':[0,yaw,0],'scale':[scale]*3}
    instances.append(value);return value

def kit(id,kind,position,yaw=0,scale=1):
    return instance(id,'kit',KITS[kind],position,yaw,scale)

grain=instance('grain-restoration-primary','grain','GRAIN_R3_restoration_room',[-24,0,28],.12)

# The original four masters retain their full authored parent matrices, meshes,
# materials and attachment nodes. The wrapper translates the preserved family
# into this scene; it does not reauthor or nonuniformly scale the masters.
for name,position in [
 ('splice-01',[-29,-6,13]),('dome-01',[-13,6,28]),
 ('pyramid-01',[-39,5,35]),('tower-01',[-26,-3,29]),
]:
    instance('original-'+name,'masters','INSTANCE_'+name,position)

# Foreground architecture frames the room camera without a flat window wall.
kit('near-left-high','archive',[-24,19,35],.10,1.35)
kit('near-left-shoulder','spine',[-38,6,27],-.10,1.10)
kit('near-right-low','hall',[25,-1,34],-.16,1.45)
kit('near-right-high','duplex',[31,22,34],-.20,1.35)
kit('near-right-service','utility',[39,7,27],.25,1.10)
kit('near-left-under','utility',[-25,-10,24],.12,1.18)
kit('near-left-edge','lantern',[-30,-5,31],.10,.94)
kit('near-left-back','hall',[-40,1,5],.05,.92)
kit('near-left-crown','spine',[-36,14,9],-.16,.90)
kit('near-left-archive','archive',[-14,-2,23],-.20,.86)

# Every cluster has intentionally different interlocking silhouettes and gaps.
groups=[
 ('upper-left',[-48,29,-37],[
  ('spine',[-7,-4,-2],-.18,1.2),('hall',[1,0,1],.15,1.2),
  ('utility',[-10,7,0],.0,1.05),('archive',[5,9,-1],-.15,1.1),
  ('duplex',[-3,14,-5],.27,1.0),('lantern',[10,1,5],-.08,.95),
  ('utility',[3,-9,-2],.1,1.15),('spine',[-6,-15,3],-.12,.85),
  ('archive',[-12,1,7],.22,.78),('utility',[11,17,-5],.0,.85),
  ('hall',[-4,-6,10],-.12,.85),('duplex',[0,24,-8],.18,.82),
 ]),
 ('upper-right',[43,25,-31],[
  ('utility',[0,0,0],.04,1.30),('hall',[-9,1,4],-.22,1.22),
  ('spine',[8,4,-3],.12,1.42),('archive',[-4,13,0],.12,1.18),
  ('lantern',[8,-8,5],-.13,1.08),('duplex',[16,0,-1],-.16,1.05),
  ('utility',[-3,-10,0],.0,1.10),('hall',[-10,21,-5],.20,.96),
  ('spine',[16,16,-6],-.15,1.05),('archive',[1,26,-6],.17,.86),
  ('lantern',[-15,-6,10],.23,.82),('duplex',[5,-18,0],-.14,.86),
  ('utility',[21,9,-9],.05,.82),('hall',[-6,7,-10],.30,.90),
 ]),
 ('lower-right',[40,-24,6],[
  ('hall',[-3,0,4],-.22,1.1),('spine',[6,4,-1],.17,1.2),
  ('duplex',[-10,-7,0],.06,1.15),('utility',[0,-10,-3],.1,1.4),
  ('archive',[11,-5,3],-.2,1.1),('lantern',[-7,9,3],.05,1.0),
  ('utility',[5,17,-4],-.2,.95),('hall',[3,-18,6],.14,.92),
  ('spine',[-12,-18,-3],.25,.88),('archive',[14,7,-6],.0,.9),
 ]),
]
for name,center,parts in groups:
    for index,(kind,delta,yaw,scale) in enumerate(parts):
        # Staggered connected masses: larger bodies and closer attachment
        # positions create an architectural cluster instead of a cloud of boxes.
        kit(f'{name}-{kind}-{index+1:02}',kind,[round(center[i]+delta[i]*.78,4) for i in range(3)],yaw,round(scale*1.55,4))

# Sparse preserved-master repetitions establish architectural families; they
# remain explicitly separate instances and do not become accepted native rooms.
instance('upper-right-dome','masters','INSTANCE_dome-01',[43,39,-31],.12,.88)
instance('upper-left-pyramid','masters','INSTANCE_pyramid-01',[-58,47,-40],-.10,.78)
instance('lower-right-tower','masters','INSTANCE_tower-01',[58,-9,17],.10,.87)

# A smaller, lower middle cluster and distant fragments supply perspective
# depth. Fixed seed is only an authoring convenience; all results are committed.
rng=random.Random(312071)
for group,center,scale in [
 ('deep-center',[-4,-27,-96],.65),('deep-left',[-74,1,-125],.48),
 ('deep-right',[61,-15,-150],.42),('deep-high',[1,46,-154],.38),
]:
    for i,kind in enumerate(['utility','spine','hall','archive','duplex','lantern']):
        delta=[rng.uniform(-12,12),rng.uniform(-7,9),rng.uniform(-7,6)]
        kit(f'{group}-{i+1}',kind,[round(center[n]+delta[n]*.45,4) for n in range(3)],round(rng.uniform(-.3,.3),3),round(scale*rng.uniform(.8,1.15)*1.3,3))

def grain_point(v):
    x,y,z=v;t=.12
    return [round(-24+x*math.cos(t)+z*math.sin(t),5),round(y,5),round(28-x*math.sin(t)+z*math.cos(t),5)]

def straight(id,a,b,radius=.035):
    routes.append({'id':id,'kind':'work','points':[a,b],'radius':round(radius*1.45,5),'color':'#4CFFA9'})

def sag_bundle(id,a,b,depth=9,count=4):
    for cable in range(count):
        aa=[a[0]+cable*.06,a[1]+cable*.06,a[2]+cable*.06]
        bb=[b[0]+cable*.06,b[1]+cable*.06,b[2]+cable*.06]
        points=[]
        for i in range(33):
            t=i/32
            points.append([round(aa[n]*(1-t)+bb[n]*t-(math.sin(math.pi*t)*(depth+cable*.8) if n==1 else 0),5) for n in range(3)])
        routes.append({'id':f'{id}-{cable+1}','kind':'economy','points':points,'radius':.056,'color':'#A86F46'})

# Attachment endpoints are explicit sockets on the represented architecture.
straight('grain-to-right',grain_point([6.045,4.40,-2.85]),[29.1,28,-23.8])
straight('grain-to-left',grain_point([-6.045,3.20,-2.55]),[-41.8,31,-30.4])
straight('left-to-right',[-38.2,34,-31.4],[33.5,31,-25.5])
straight('left-to-right-second',[-39,36,-31],[33.5,33,-25.5],.028)
straight('right-to-lower',[47.1,24,-25.8],[33.2,-13.8,10.6])
straight('grain-to-lower',grain_point([6.045,4.40,-2.85]),[31.8,-20.3,10.5])
straight('near-right-to-upper',[18.1,2.4,37],[30.8,29.5,-24.4])
straight('near-high-to-left',[-18.7,21.4,37.5],[-39.5,32.8,-31.8])
straight('near-right-to-deep',[31.1,-21,10],[-6.1,-23,-89],.025)
straight('grain-to-deep',[-21.8,-.4,26],[-6.1,-23,-89],.025)
straight('left-internal-a',[-54.7,29,-33.5],[-42,41.5,-34])
straight('left-internal-b',[-46,18.5,-25.3],[-42,41.5,-34],.027)
straight('right-internal-a',[34,27,-25],[49.7,36,-29.5])
straight('right-internal-b',[35,46,-32],[49.7,36,-29.5])
straight('lower-internal-a',[28,-22,8],[47,-18,11])
sag_bundle('econ-grain-right',grain_point([5.15,-.535,-1.60]),[30,24.3,-24],12,4)
sag_bundle('econ-left-right',[-39.2,29.8,-32.5],[34.2,27.2,-25.8],11,4)
sag_bundle('econ-grain-lower',grain_point([5.15,-.535,-1.60]),[32.3,-22,11.3],13,5)
sag_bundle('econ-right-lower',[46.2,22,-24],[36.5,-18,10.6],9,4)
sag_bundle('econ-near-high',[-21,18.5,38],[29.2,23.3,38],10,4)
sag_bundle('econ-near-right',[24,-2,36],[-6,-24,-89],14,3)


base_light={'background':'#081217','fogColor':'#101C22','fogDensity':.0024,'ambient':.85,
 'key':{'color':'#DDE5E6','intensity':3.1,'position':[40,95,70]},
 'fill':{'color':'#6F919C','intensity':1.6,'position':[-65,30,60]},'exposure':1.15}
scene={
 'format':'spawn-reference-scene/v1','id':'grain-cluster-r3','revision':3,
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
  'limitation':'CPU proofs and WebGL use different lighting engines. They share exact source geometry, transforms, sampled connections and fixed cameras; browser captures are qualified separately.'},
 'dependencies':['grain-model','cluster-kit','masters-part01','masters-part02','masters-part03','ref-room','ref-world'],
 'assets':[
  {'id':'grain','type':'glb','dependencyId':'grain-model'},
  {'id':'kit','type':'glb','dependencyId':'cluster-kit'},
  {'id':'masters','type':'glb-parts','parts':['masters-part01','masters-part02','masters-part03'],'bytes':21328124,'sha256':'e1257bc0e571653500bdd73780999f016aea67b9ac9d79499137be7c64f6d0b0'},
 ],
 'instances':instances,'routes':routes,
 'lights':[
  {'id':'grain-warm-workbench','type':'point','position':grain_point([-2.8,4.35,-.55]),'color':'#FFD09A','intensity':65,'distance':13,'decay':2},
  {'id':'grain-warm-review','type':'point','position':grain_point([2.65,4.35,-.75]),'color':'#FFD3A3','intensity':42,'distance':11,'decay':2},
  {'id':'grain-green-practical','type':'point','position':grain_point([-4.4,4.35,2.5]),'color':'#4CFFA9','intensity':10,'distance':6,'decay':2},
  {'id':'upper-left-warm-room','type':'point','position':[-38.2,33.0,-32.7],'color':'#FFD09A','intensity':28,'distance':9,'decay':2},
  {'id':'upper-right-warm-room','type':'point','position':[27.7,22.4,-20.6],'color':'#FFD09A','intensity':26,'distance':9,'decay':2},
 ],
 'eventPlanes':[
  {'id':'review-plane-near','position':[-15,5,25],'rotation':[0,.12,0],'size':[2.1,4.4],'color':'#FF514D','opacity':.10},
  {'id':'review-plane-right','position':[29.7,30,-24.1],'rotation':[0,-.24,0],'size':[2.2,5.2],'color':'#FF514D','opacity':.10},
  {'id':'review-plane-lower','position':[31.7,-18,11.5],'rotation':[0,.12,0],'size':[1.9,4.0],'color':'#FF514D','opacity':.10},
 ],
 'lighting':base_light,
 'cameras':{
  'world':{'position':[20,24,87],'target':[0,6,-27],'fov':48,'near':.2,'far':500,'aspect':16/9},
  'room':{'position':[0,10,66],'target':[0,10,-48],'fov':62,'near':.1,'far':450,'aspect':16/9},
  'interior':{'position':grain_point([-.45,2.45,4.2]),'target':grain_point([-1.4,1.85,-2.2]),'fov':72,'near':.04,'far':400,'aspect':16/9,
    'lighting':{'fogDensity':.0005,'ambient':1.15,'exposure':1.2}},
  'neutral':{'position':grain_point([15,11,20]),'target':grain_point([0,2.5,0]),'fov':43,'near':.1,'far':450,'aspect':16/9,
    'lighting':{'background':'#414B50','fogDensity':0,'ambient':2.0,'exposure':1.0,
     'key':{'color':'#FFFFFF','intensity':4.0,'position':[-6,35,62]},
     'fill':{'color':'#D5DFE5','intensity':2.4,'position':[-50,20,38]}}},
 },
 'preservation':{'masters':'Original source GLB bytes and material values are unchanged; explicit parent-wrapper placements only.','approvedReferences':'Exact supplied world and room reference bytes are hard-pinned.','existingViews':'Architecture, atlas, journey and model workshop remain independently available.'},
}
OUT.write_text(json.dumps(scene,indent=2)+'\n')
print(json.dumps({'output':str(OUT),'instances':len(instances),'workLinks':sum(r['kind']=='work' for r in routes),'copperCables':sum(r['kind']=='economy' for r in routes),'views':list(scene['cameras'])}))
