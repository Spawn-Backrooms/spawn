// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PACKAGE_ROOT, PLAN_PATH, MAPPING_PATH, CATALOG_PATH, BROWSER_USE_PATH, loadMappingSources } from '../authoring/catalog_work/plan_catalog.mjs';
import { validateCatalogMapping, validateBlueprintUse } from './check-catalog-mapping.mjs';
const sources=await loadMappingSources();
const plan=JSON.parse(await readFile(path.join(PACKAGE_ROOT,PLAN_PATH)));
const mapping=JSON.parse(await readFile(path.join(PACKAGE_ROOT,MAPPING_PATH)));
const copy=()=>({plan:structuredClone(plan),mapping:structuredClone(mapping)});

test('all source definitions, variable workflows and explicit derivative dependencies are mapped without installation claims',()=>{
  const result=validateCatalogMapping(plan,mapping,sources);
  assert.equal(result.blueprints,100);assert.equal(result.stages,325);assert.equal(result.requests,101);assert.equal(result.nativeReferences,8);
  assert.deepEqual(result.workflowsByStageCount,{3:77,4:21,5:2});assert.equal(result.sourceProposals,37);assert.equal(result.authoredDerivatives,3);
  assert.equal(result.actualCandidateManifestChecked,false);assert.equal(result.deliveredCandidates,0);
  assert.equal(mapping.blueprints.find(x=>x.blueprintId==='GRAIN-02').architecture.geometryAssetId,'derived_GRAIN_02_restoration');
});
test('a dropped blueprint or directed declaration cannot pass registered coverage',()=>{
  let c=copy();c.mapping.blueprints.pop();assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/catalog-mapping:/);
  c=copy();c.mapping.blueprints.find(x=>x.requests.length).requests.pop();assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/exact outgoing declarations/);
});
test('five-stage workflow ordering and exact human/agent actions survive the asset mapping',()=>{
  const c=copy(),room=c.mapping.blueprints.find(x=>x.blueprintId==='PETTY-25');
  [room.interior.workflow[3],room.interior.workflow[4]]=[room.interior.workflow[4],room.interior.workflow[3]];
  assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/ordered stage\/role\/action preservation/);
});
test('optional stage input branches and manual evidence retain exact source values and property presence',()=>{
  let inputLists=0,emptyInputLists=0,manualEvidence=0;
  for(const source of sources.metadata.blueprints){
    const mapped=mapping.blueprints.find(row=>row.blueprintId===source.id).interior.workflow;
    for(const stage of source.workflow){
      const actual=mapped.find(row=>row.sourceStageId===stage.id);
      for(const field of ['inputStepIds','manualEvidence']){
        assert.equal(Object.hasOwn(actual,field),Object.hasOwn(stage,field),`${source.id}/${stage.id}/${field} presence`);
        if(Object.hasOwn(stage,field))assert.deepEqual(actual[field],stage[field]);
      }
      if(Object.hasOwn(stage,'inputStepIds')){inputLists++;if(stage.inputStepIds.length===0)emptyInputLists++;}
      if(Object.hasOwn(stage,'manualEvidence'))manualEvidence++;
    }
  }
  assert.deepEqual({inputLists,emptyInputLists,manualEvidence},{inputLists:22,emptyInputLists:7,manualEvidence:118});
});
test('blinded independent inputs, branch joins and absent defaults cannot be replaced by a sequential workflow',()=>{
  const cases=[
    ['BLINDSTAIR-42','step-02',stage=>{delete stage.inputStepIds;}],
    ['EMBER-51','step-03',stage=>{stage.inputStepIds=['step-02'];}],
    ['PETTY-25','step-04',stage=>{stage.inputStepIds=['step-03','step-02'];}],
    ['SPLICE-01','step-01',stage=>{stage.inputStepIds=[];}],
  ];
  for(const [id,stageId,change] of cases){
    const c=copy(),stage=c.mapping.blueprints.find(row=>row.blueprintId===id).interior.workflow.find(row=>row.sourceStageId===stageId);
    change(stage);assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/ordered stage\/role\/action preservation/);
  }
});
test('explicit manual evidence cannot be dropped, changed or added where the source leaves it absent',()=>{
  const cases=[
    ['BACKLABEL-84','step-02',stage=>{delete stage.manualEvidence;}],
    ['BACKLABEL-84','step-02',stage=>{stage.manualEvidence='text';}],
    ['BACKLABEL-84','step-01',stage=>{stage.manualEvidence='text';}],
  ];
  for(const [id,stageId,change] of cases){
    const c=copy(),stage=c.mapping.blueprints.find(row=>row.blueprintId===id).interior.workflow.find(row=>row.sourceStageId===stageId);
    change(stage);assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/ordered stage\/role\/action preservation/);
  }
});
test('three-stage and five-stage definitions cannot silently fall back to the four-pad source kit',()=>{
  for(const count of [3,5]){
    const c=copy(),room=c.mapping.blueprints.find(x=>x.interior.workflow.length===count);room.interior.candidateTrackAssetId='INT_StageTrack_4Step';
    assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/matching track candidate/);
  }
});
test('candidate geometry substitution and missing port dependencies are rejected',()=>{
  let c=copy();c.mapping.blueprints.find(x=>x.blueprintId==='GRAIN-02').architecture.candidateAssetId='catalog-v1/backroom_03_cinema';
  assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/exact candidate identity/);
  c=copy();c.mapping.blueprints[0].requiredAssets=c.mapping.blueprints[0].requiredAssets.filter(x=>x.sourceAssetId!=='PORT_GOV_StewardCrown');
  assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/missing asset dependency/);
});
test('same native label cannot substitute a different room identity or establish availability',()=>{
  let c=copy();c.mapping.nativeReferences[0].roomId='room_replacement';assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/exact native room ID/);
  c=copy();c.mapping.nativeReferences[0].availability='available';assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/native availability boundary/);
});
test('source proposals and derivatives cannot be relabeled as approved or installed assets',()=>{
  for(const mutate of [
    c=>{c.plan.assets[0].sourceDeliveryStatus='delivered';},
    c=>{c.plan.assets.at(-1).proposalId='production-pack-v2/derived';},
    c=>{c.mapping.blueprints[0].authority.campusId='fabricated-campus';},
    c=>{c.plan.assets[0].acceptance.productionApproved=true;},
  ]){const c=copy();mutate(c);assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/catalog-mapping:/);}
});
test('source metadata drift and request endpoint aliasing fail rather than silently changing coverage',()=>{
  let c=copy();c.mapping.sourcePins[0].sha256='0'.repeat(64);assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/exact source pins/);
  c=copy();c.mapping.blueprints.find(x=>x.requests.some(r=>r.targetKind==='native-reference')).requests.find(r=>r.targetKind==='native-reference').targetId='blueprint:CLIPS-00';
  assert.throws(()=>validateCatalogMapping(c.plan,c.mapping,sources),/request target/);
});

test('compact browser projection preserves exact blueprint/native joins and actual source digests', async () => {
  const [mappingBytes,catalogBytes,browserBytes] = await Promise.all([MAPPING_PATH,CATALOG_PATH,BROWSER_USE_PATH].map(relative=>readFile(path.join(PACKAGE_ROOT,relative))));
  const projection=JSON.parse(browserBytes);
  const result=validateBlueprintUse(projection,mappingBytes,catalogBytes);
  assert.equal(result.browserBlueprintRows,100);assert.equal(result.browserNativeReferences,8);
  assert.equal(projection.blueprints.find(row=>row.blueprintId==='GRAIN-02').sourceAssetId,'derived_GRAIN_02_restoration');
  assert.equal(projection.blueprints.find(row=>row.blueprintId==='PETTY-25').stageTrackSourceAssetId,'derived_INT_StageTrack_5Step');
  for(const mutate of [p=>p.blueprints.pop(),p=>{p.blueprints[0].installed=true;},p=>{p.nativeReferences[0].roomId='room_alias';},p=>{p.sourcePins[1].sha256='0'.repeat(64);}]){
    const changed=structuredClone(projection);mutate(changed);
    assert.throws(()=>validateBlueprintUse(changed,mappingBytes,catalogBytes),/exact compact browser projection/);
  }
});

test('compact browser pins fail when source bytes change even if JSON meaning remains the same', async () => {
  const [mappingBytes,catalogBytes,browserBytes] = await Promise.all([MAPPING_PATH,CATALOG_PATH,BROWSER_USE_PATH].map(relative=>readFile(path.join(PACKAGE_ROOT,relative))));
  const projection=JSON.parse(browserBytes);
  assert.throws(()=>validateBlueprintUse(projection,Buffer.concat([mappingBytes,Buffer.from(' ')]),catalogBytes),/exact compact browser projection/);
  assert.throws(()=>validateBlueprintUse(projection,mappingBytes,Buffer.concat([catalogBytes,Buffer.from(' ')])),/exact compact browser projection/);
});
