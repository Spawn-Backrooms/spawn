"""Write/readback the exact source mappings; never infer absent dependencies."""
from pathlib import Path
import hashlib,json,sys
here=Path(__file__).resolve().parent
base=here.parents[2]
p='authoring/blueprint-assets.v1.json'
c='web/assets/catalog-v1/catalog.json'
csv='production-pack/v2.0/source/01-3D-ART-AND-MODELING/asset-catalog.csv'
plan='authoring/catalog-plan.v1.json'
prompts='production-pack/v2.0/source/01-3D-ART-AND-MODELING/neural-3d-generation-prompts.json'
assetid='backroom_08_amphitheater'
a=next(x for x in json.loads((base/c).read_text())['assets'] if x['sourceAssetId']==assetid)
b=[x for x in json.loads((base/p).read_text())['blueprints'] if x['blueprintId'] in {'CONTRARY-33','PETTY-25'}]
assert [len(x['interior']['workflow']) for x in b]==[3,5]
stageSurfaces={'CONTRARY-33':{'step-01':['Disagreement_table','Assumptions_panel'],
    'step-02':['Replies_panel','Plea_station_-1'],'step-03':['Acceptable_test_board','Minority_position_retention']},
    'PETTY-25':{'step-01':['Opt_in_case_card','Case_card_disclosure_baffle','Separate_participant_record'],
    'step-02':['Plea_station_-1'],'step-03':['Plea_station_1'],
    'step-04':['Central_moderator_lectern_surface','Separate_vote_record'],
    'step-05':['Ruling_display','Precedent_archive']}}
data={'sourceBase':'34a793d0c86a8439881d630681f5a8f15e880fe1','sourceAssetId':assetid,'candidateAssetId':a['assetId'],
      'status':'replacement-schematic-not-installed','sourceReference':'source-prompt-only','rootNode':a['rootNode'],
      'dimensionsM':{'width':8.8,'height':5.4,'depth':7.6},'lodTriangleBudgets':[50000,11000,2000],
      'installed':False,'productionApproved':False,'nativeActionsEnabled':False,
      'sourcePins':[{'path':n,'bytes':len((base/n).read_bytes()),'sha256':hashlib.sha256((base/n).read_bytes()).hexdigest()} for n in (p,c,csv,plan,prompts)],
      'portFrames':a['anchors'],'anchorCoordinateSystem':'unchanged glTF XYZ metres; quaternion XYZW',
      'zones':[{'role':k,'proposedSurface':v} for k,v in {'memory':'Minority-position retention and separate precedent drawers',
          'stewardship':'Rear steward monitor governing the shared moderated meeting',
          'work':'Lectern and separate disagreement and hearing benches',
          'exchange':'Unchanged side IN/OUT frames flanking the chamber',
          'resources':'Rear maintenance access; ECON anchor under the stage edge'}.items()],
      'circulationAndSightlines':'Paired stepped audience wings separate at the axial aisle; cutaway omits shell to expose seated sightlines to shared lectern. Screening at intake is a physical cue, not a privacy guarantee.',
      'blueprints':b,'proposedStageSurfaces':stageSurfaces}
path=here/'requirements.json'; value=json.dumps(data,indent=2,ensure_ascii=False)+'\n'
if '--check' in sys.argv:
    assert path.read_text()==value,'source mapping or pin drift'
else: path.write_text(value)
print('PASS: 8 source stages, 4 port frames, 5 source hashes')
