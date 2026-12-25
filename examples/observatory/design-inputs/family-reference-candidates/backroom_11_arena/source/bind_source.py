"""Bind the unchanged public source requirements; no authored stage authority."""
import csv, hashlib, json
from pathlib import Path
D=Path(__file__).resolve().parents[1]
R=D.parents[2]
def read(s): return json.loads((R/s).read_text())
def one(rows,key,value):
    a=[x for x in rows if x[key]==value];assert len(a)==1
    return a[0]
source='backroom_11_arena'
mapping='authoring/blueprint-assets.v1.json'
atlas='web/fixtures/bull-atlas.v1.json'
meta='web/fixtures/atlas-metadata.v1.json'
catalog='web/assets/catalog-v1/catalog.json'
pack='production-pack/v2.0/source/01-3D-ART-AND-MODELING'
prompt=pack+'/neural-3d-generation-prompts.json'; table=pack+'/asset-catalog.csv'
pinned=[mapping,atlas,meta,catalog,prompt,table,'authoring/catalog-plan.v1.json','authoring/catalog_work/family-design-notes.json']
cat=one(read(catalog)['assets'],'sourceAssetId',source)
# Compare both independently derived fixtures with the interpreted blueprint join.
season=[]
stations={
 'ROUNDBELL-75':['Roundbell_reflection_console_body','Roundbell_timestamp_console_body','memory_lockers'],
 'SIGHTLINE-73':['Ticket_holder_private_review_deck','Sightline_atlas_bench_deck','Ticket_holder_packet_body'],
}
for rid in stations:
    bp=one(read(mapping)['blueprints'],'blueprintId',rid)
    raw=one(read(atlas)['rooms'],'id',rid)
    workflow=one(read(meta)['blueprints'],'id',rid)['workflow']
    assert bp['definitionHash']==raw['definition_hash']
    assert [x['sourceStageId'] for x in bp['interior']['workflow']]==[x['id'] for x in workflow]==[x['id'] for x in raw['stages']]
    season.append({'blueprintId':rid,'definitionHash':bp['definitionHash'],'stageCount':3,
      'workflow':workflow,'atlasStages':raw['stages'],'resolvedWorkflow':bp['interior']['workflow'],'ports':bp['ports'],
      'stationByStage':dict(zip((x['id'] for x in workflow),stations[rid])),
      'requiredFeatures':bp['interior']['requiredFeatures']})
spec={'status':'replacement-schematic-proposal','sourceAssetId':source,'candidateAssetId':cat['assetId'],
 'baseCommit':'34a793d0c86a8439881d630681f5a8f15e880fe1','sourceRootNode':cat['rootNode'],
 'dimensionsMetres':{'widthX':9.6,'heightZ':5.0,'depthY':7.2},'triangleBudgetsByLOD':[50000,11000,2000],
 'sourceCoordinates':read(catalog)['coordinates'],'portFrames':cat['anchors'],'blueprints':season,
 'zones':{'memory':'Rear west records lockers','stewardship':'Offset private holder review nook',
          'work':'Recessed telemetry and two purpose-built proof benches','exchange':'Front arrival band and IN/OUT markers','resources':'Rear east equipment lockers and ECON'},
 'designRequirements':{'circulation':'Front arrival band divides to west training, east evidence and side-entry private nook; no formal clearance claim.',
   'inspection':'Cutaway omits canopy, front pier and privacy wings for inspection only; full scene retains them.',
   'dependencyPolicy':'Input dependency declarations are retained exactly where supplied. Both source workflows omit explicit input fields; no dependencies inferred from order.'},
 'sourcePins':[{'path':p,'bytes':(R/p).stat().st_size,'sha256':hashlib.sha256((R/p).read_bytes()).hexdigest()} for p in pinned],
 'productionApproved':False,'installed':False}
(D/'requirements.json').write_text(json.dumps(spec,indent=2)+'\n')
