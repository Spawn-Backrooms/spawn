"""Copy immutable source rows and add an explicitly proposed workstation mapping."""
from pathlib import Path
import json, hashlib
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
def read(p):return json.loads((ROOT/p).read_text())
B='authoring/blueprint-assets.v1.json'
C='web/assets/catalog-v1/catalog.json'
D='web/fixtures/bull-atlas.v1.json'
M='web/fixtures/atlas-metadata.v1.json'
P='production-pack/v2.0/source/01-3D-ART-AND-MODELING/'
F='backroom_07_acoustic'
ids=('BEND-19','DOGEAR-13')
seen={}
def find(d):
 if isinstance(d,dict):
    if d.get('blueprintId') in ids and 'definitionHash' in d:seen[d['blueprintId']]=d
    else:
        for v in d.values():find(v)
 elif isinstance(d,list):
    for v in d:find(v)
find(read(B))
c=next(x for x in read(C)['assets'] if x['sourceAssetId']==F)
bp=[]
for i,features in zip(ids,[
 {'01':'Dual take playback, stage mic and tactile faders','02':'Isolated target note / reference-pulse display','03':'Separate overlaid-in-time waveform strips with cue markers','04':'Learner-operated private retention drawer'},
 {'01':'Two separate chapter folios and persistent protected-line rail','02':'Side-by-side continuity reading and passage-level annotation surface','03':'Screened author-rationale folio and a table-read position'}]):
 ar=next(x for x in read(D)['rooms'] if x['id']==i)
 m=next(x for x in read(M)['blueprints'] if x['id']==i)
 bp.append({'blueprintId':i,'definitionHash':seen[i]['definitionHash'],'stageCount':len(ar['stages']),
     'sourceMapping':seen[i], 'sourceAtlasStages':ar['stages'],'sourceWorkflowWithDependencies':m['workflow'],
     'dependencyPolicy':'Source declaration copied as-is; absent dependency fields are not inferred.',
     'proposedStationMapping':{f'step-{k}':v for k,v in features.items()}})
paths=[B,C,D,M,P+'asset-catalog.csv',P+'neural-3d-generation-prompts.json','authoring/catalog-plan.v1.json','authoring/catalog_work/family-design-notes.json','authoring/catalog_work/families.py']
result={'schema':'spawn.observatory.family-schematic/v1','assetId':c['assetId'],'sourceAssetId':F,'sourceBaseSHA':'34a793d0c86a8439881d630681f5a8f15e880fe1','status':'replacement-proposal-awaiting-independent-review',
 'dimensionsMetres':{'widthX':8.4,'heightBlenderZ':5.2,'depthBlenderY':6.8},'rootNode':c['rootNode'],
 'trianglePlanningLimits':[v['triangleBudget'] for v in c['lods']],
 'portFrameCoordinates':'glTF root local metres, Y-up, +Z front; XYZW quaternion; Blender (X,-Z,Y).',
 'portFrames':c['anchors'],'portRoles':seen['BEND-19']['ports'],
 'zones':[{'role':'memory','design':'Rear segmented evidence cabinets; retention drawer remains learner-controlled.'},
 {'role':'stewardship','design':'Distinct centered rear decision console; not a work stage, authority stays with the owner.'},
 {'role':'work','design':'Two independent authoring and listening bays, each with seats and work outputs.'},
 {'role':'exchange','design':'Recessed front reveal and preserved IN, OUT interface frames; no transfer implicit.'},
 {'role':'resources','design':'Copper service band and closed resource cavity behind the front fascia; no economic power implicit.'}],
 'circulation':'Proposed clear central spine between separated desks; furniture and human figures are schematic, not egress or accessibility certification.',
 'inspectionSightlines':'Front/right cutaway reveals both work surfaces and fins. Rationale folio has a side privacy wing; neither real access nor a digital policy is modeled.',
 'blueprints':bp,'sourcePins':[{'path':p,'bytes':(ROOT/p).stat().st_size,'sha256':hashlib.sha256((ROOT/p).read_bytes()).hexdigest()} for p in paths],
 'authority':{'productionApproved':False,'installed':False,'participantAssignments':False,'portGrants':False}}
(HERE/'requirements.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
