// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Validate source-to-design mappings and the actual candidate delivery join.
import assert from 'node:assert/strict';
import { lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PACKAGE_ROOT, PLAN_PATH, MAPPING_PATH, CATALOG_PATH, BROWSER_USE_PATH, PORT_ASSETS, ZONES, DISTRICT_DEFAULTS, ROOM_INTENTS, ROOM_OVERRIDES, TOPIC_DESIGNS, loadMappingSources, buildCatalogPlan, buildBlueprintMappings, buildBlueprintUse, digest } from '../authoring/catalog_work/plan_catalog.mjs';

const same = (actual, expected, label) => assert.deepEqual(actual, expected, `catalog-mapping: ${label}`);
const unique = (items, key, label) => { assert.ok(Array.isArray(items), `catalog-mapping: ${label} array`); const keys=items.map(x=>x?.[key]); assert.equal(new Set(keys).size,keys.length,`catalog-mapping: duplicate ${label}`); return new Map(items.map(x=>[x[key],x])); };
const noAuthority = (value,label) => {
  assert.equal(value.installed,false,`catalog-mapping: ${label} installed authority`);
  assert.equal(value.productionApproved,false,`catalog-mapping: ${label} production approval`);
};
const safeLocal = value => typeof value==='string' && value.length>0 && !/[\\\u0000-\u001f]/.test(value) && !value.startsWith('/') && !value.includes(':') && value.split('/').every(x=>x && x!=='.' && x!=='..');

export function validateCatalogMapping(plan,mapping,sources,{catalog=null}={}) {
  assert.equal(plan?.format,'spawn-observatory.catalog-plan/v1','catalog-mapping: plan format');
  assert.equal(mapping?.format,'spawn-observatory.blueprint-assets/v1','catalog-mapping: mapping format');
  for(const record of [plan,mapping]){
    assert.equal(record.revision,'catalog-v1','catalog-mapping: revision');
    assert.equal(record.status,'authored-design-proposal','catalog-mapping: status');
    same(record.sourcePins,sources.pins,'exact source pins');
  }
  same(plan.materialDecision.canonicalGreen,'#4CFFA9','canonical green');
  same(plan.zones,ZONES,'five functional zones');
  same(plan.portRoles,PORT_ASSETS,'four port roles');
  const candidates=unique(plan.assets,'sourceAssetId','candidate');
  const sourceRows=new Map(sources.catalogue.map(x=>[x.asset_id,x]));
  const derivatives=new Map(sources.derivatives.derivatives.map(x=>[x.asset_id,x]));
  same(candidates.size,40,'candidate count');same(sourceRows.size,37,'original proposal count');same(derivatives.size,3,'explicit derivative count');
  same(plan.counts,{sourceProposals:37,authoredDerivatives:3,totalCandidates:40,expectedLODOutputs:120,sharedKitEntries:12,shellFamilies:10,privateVariants:1,nativeHeroProposals:11,launchpadProposals:3,preservedMasters:4},'separate plan counts');
  same(new Set(candidates.keys()),new Set([...sourceRows.keys(),...derivatives.keys()]),'exact candidate inventory');
  const old=new Map(sources.registry.proposedAssets.map(x=>[x.sourceAssetId,x]));
  for(const item of candidates.values()){
    assert.match(item.sourceAssetId,/^[A-Za-z0-9_]+$/,'catalog-mapping: safe candidate identity');
    same(item.candidateAssetId,`catalog-v1/${item.sourceAssetId}`,'namespaced candidate identity');
    const derivative=derivatives.get(item.sourceAssetId), original=sourceRows.get(derivative?.derivedFrom||item.sourceAssetId);
    assert.ok(original,'catalog-mapping: derivative source parent');
    same(item.sourceRow,original,'unchanged original CSV row');
    if(derivative){
      same(item.kind,'authored-derivative-candidate','derivative class');same(item.derivativeSpec,derivative,'exact derivative design');
      same(item.derivedFrom,derivative.derivedFrom,'derivative parent');same(item.proposalId,null,'no fabricated original proposal');
      same(item.sourceDeliveryStatus,'not-in-original-source-catalog','derivative source status');
    }else{
      same(item.kind,'source-catalog-candidate','source class');same(item.proposalId,old.get(item.sourceAssetId).proposalId,'existing proposal identity');
      same(item.sourceDeliveryStatus,old.get(item.sourceAssetId).deliveryStatus,'historical source delivery status');
      same(item.sourceDeliveryStatus,'not-supplied','historical source delivery boundary');
    }
    same(item.triangleBudgets,Object.fromEntries([0,1,2].map(i=>[`lod${i}`,Number((derivative||original)[`lod${i}_tris_max`])])),'exact per-LOD budgets');
    same(item.expectedLODPaths,[0,1,2].map(i=>`web/assets/catalog-v1/${item.sourceAssetId}/lod${i}.glb`),'exact candidate delivery paths');
    noAuthority(item.acceptance,item.sourceAssetId);same(item.acceptance.design,'proposed','design acceptance boundary');
    same(item.acceptance.ownerIssue,843,'asset ownership');same(item.deliveryEvidence.manifest,CATALOG_PATH,'actual delivery evidence location');
  }
  const definitions=unique(mapping.blueprints,'blueprintId','blueprint mapping'), metadata=new Map(sources.metadata.blueprints.map(x=>[x.id,x]));
  same(definitions.size,100,'all100 definitions');same(new Set(definitions.keys()),new Set(sources.atlas.rooms.map(x=>x.id)),'exact blueprint inventory');
  let stages=0,requests=0,taskOverrides=0;const allStageIds=new Set(),allRequestIds=new Set(),trackCounts={3:0,4:0,5:0};
  for(let index=0;index<sources.atlas.rooms.length;index++){
    const source=sources.atlas.rooms[index], item=definitions.get(source.id), m=metadata.get(source.id);
    assert.ok(m&&ROOM_INTENTS[source.id],'catalog-mapping: exact source and authored task intent');
    same(item.id,`blueprint:${source.id}`,'typed blueprint identity');same(item.definitionHash,source.definition_hash,'definition hash');same(item.sourcePointer,`/rooms/${index}`,'source pointer');
    same(item.source,{districtId:m.districtId,topicId:m.topicId,capability:m.capability,workspaceKind:m.workspaceKind,input:source.input,deliverable:source.deliverable,acceptance:source.acceptance,requirements:m.requirements},'exact blueprint meaning');
    const design=ROOM_OVERRIDES[source.id]||TOPIC_DESIGNS[m.topicId],geometry=source.id==='GRAIN-02'?'derived_GRAIN_02_restoration':design.familyAssetId;
    same(item.architecture.familyAssetId,design.familyAssetId,'intentional family proposal');same(item.architecture.geometryAssetId,geometry,'exact candidate geometry choice');
    same(item.architecture.candidateAssetId,`catalog-v1/${geometry}`,'exact candidate identity');same(item.architecture.districtDefaultAssetId,DISTRICT_DEFAULTS[m.districtId],'retained district default');
    same(item.architecture.sourceDistrictChanged,false,'editorial district preserved');same(item.architecture.rationale,design.rationale,'authored task rationale');
    if(ROOM_OVERRIDES[source.id])taskOverrides++;
    same(item.interior.workSurface,ROOM_INTENTS[source.id].label,'per-room work surface');same(item.interior.requiredFeatures,ROOM_INTENTS[source.id].features,'per-room spatial requirements');
    same(item.interior.zones.map(x=>x.role),ZONES,'five zones independent of stages');
    same(item.interior.zones.map(x=>x.id),ZONES.map(x=>`zone:${source.id}/${x}`),'exact zone identities');
    same(item.interior.orderedStageSlots,source.stages.length,'no truncated or padded workflow');
    same(item.interior.candidateTrackSlots,source.stages.length,'matching physical track count');
    const track=({3:'derived_INT_StageTrack_3Step',4:'INT_StageTrack_4Step',5:'derived_INT_StageTrack_5Step'})[source.stages.length];
    same(item.interior.candidateTrackAssetId,track,'matching track candidate');
    same(item.interior.assignedParticipants,false,'no installed role claim');
    same(item.interior.workflow.length,source.stages.length,'exact workflow length');
    for(let j=0;j<source.stages.length;j++){
      const s=source.stages[j],w=m.workflow[j],r=m.residents.find(x=>x.id===w.roleId), actual=item.interior.workflow[j];
      same(actual,{id:`stage:${source.id}/${s.id}`,sourceStageId:s.id,order:j+1,contributor:s.contributor,evidence:s.evidence,roleId:r.id,roleName:r.name,roleKind:r.kind,action:w.action,...(Object.hasOwn(w,'manualEvidence')?{manualEvidence:w.manualEvidence}:{}),...(Object.hasOwn(w,'inputStepIds')?{inputStepIds:w.inputStepIds}:{}),proposedStationId:`station:${source.id}/${s.id}`,assignmentStatus:'unassigned-source-definition'},'ordered stage/role/action preservation');
      assert.ok(!allStageIds.has(actual.id),'catalog-mapping: duplicate stage');allStageIds.add(actual.id);stages++;
    }
    trackCounts[source.stages.length]++;
    same(item.ports.map(x=>x.role),Object.keys(PORT_ASSETS),'independent four-port contract');
    for(const port of item.ports){same(port.sourceAssetId,PORT_ASSETS[port.role],'port kit identity');same(port.anchor,`Anchor_${port.role}`,'socket identity');}
    const required=new Set(item.requiredAssets.map(x=>x.sourceAssetId));same(required.size,item.requiredAssets.length,'unique required assets');
    for(const id of [geometry,...Object.values(PORT_ASSETS),'INT_StewardConsole',track,'ART_ExchangeBriefCapsule'])assert.ok(required.has(id),`catalog-mapping: missing asset dependency ${source.id}/${id}`);
    for(const dep of item.requiredAssets){assert.ok(candidates.has(dep.sourceAssetId),'catalog-mapping: dangling asset dependency');same(dep.candidateAssetId,candidates.get(dep.sourceAssetId).candidateAssetId,'dependency namespace');}
    same(item.requests.length,source.exchanges.length,'exact outgoing declarations');
    for(let j=0;j<source.exchanges.length;j++){
      const x=source.exchanges[j],r=item.requests[j],native=sources.atlas.native_targets.some(n=>n.id===x.target);
      same(r.id,`request:${source.id}/${j+1}`,'request identity');same(r.sourceId,item.id,'request source');same(r.targetId,`${native?'native':'blueprint'}:${x.target}`,'request target');same(r.request,x.request,'exact request text');
      assert.ok(!allRequestIds.has(r.id),'catalog-mapping: duplicate request');allRequestIds.add(r.id);requests++;
    }
    noAuthority(item.authority,source.id);same(item.authority,{installed:false,campusId:null,installationId:null,ownerId:null,productionApproved:false,nativeActionsEnabled:false},'no invented campus/install/action authority');
    same(item.issues,{mapping:843,interiors:849,coverage:868,campus:826,liveDirectory:830,participants:832},'owned unresolved requirements');
  }
  same(stages,325,'stage denominator');same(requests,101,'request denominator');same(trackCounts,{3:77,4:21,5:2},'variable-length workflow census');
  const native=unique(mapping.nativeReferences,'id','native reference');same(native.size,8,'native reference count');
  for(let i=0;i<sources.atlas.native_targets.length;i++){
    const n=sources.atlas.native_targets[i],row=native.get(`native:${n.id}`);
    assert.ok(row,'catalog-mapping: native reference identity');same(row.label,n.id,'exact native label');same(row.roomId,n.room_id,'exact native room ID');same(row.sourcePointer,`/native_targets/${i}`,'native source pointer');
    assert.ok(candidates.has(row.sourceAssetId),'catalog-mapping: native proposal dependency');same(row.candidateAssetId,`catalog-v1/${row.sourceAssetId}`,'native candidate identity');noAuthority(row,n.id);same(row.availability,'unverified','native availability boundary');
  }
  same(mapping.additionalHeroProposals.length,3,'separate non-atlas hero proposals');same(mapping.launchpadProposals.length,3,'separate launchpad proposals');
  for(const item of [...mapping.additionalHeroProposals,...mapping.launchpadProposals]){noAuthority(item,item.sourceAssetId);assert.ok(candidates.has(item.sourceAssetId),'catalog-mapping: extra proposal dependency');}
  same(mapping.counts,{blueprints:100,workflowStages:325,directedRequests:101,nativeReferences:8,sourceAssetProposals:37,authoredDerivatives:3,totalCandidates:40,preservedMasters:4,creativeFixturePlaces:5,publicNativeDisplayCount:sources.publicNativeDisplayCount},'separate mapping denominators');
  // Regeneration comparison includes deliberate authored fields not all repeated above.
  same(plan,buildCatalogPlan(sources),'reviewed plan generation');same(mapping,buildBlueprintMappings(sources,plan),'reviewed per-definition generation');
  let deliveredCandidates=0,lodFiles=0;
  if(catalog){
    assert.equal(catalog.format,'spawn-production-catalog/v1','catalog-mapping: actual catalog format');same(catalog.revision,'catalog-v1','actual revision');
    const delivered=unique(catalog.assets,'sourceAssetId','actual candidate');same(new Set(delivered.keys()),new Set(candidates.keys()),'actual candidate cohort');
    for(const [id,candidate] of candidates){
      const actual=delivered.get(id);same(actual.assetId,candidate.candidateAssetId,'actual candidate identity');same(actual.derivedFrom||null,candidate.derivedFrom||null,'actual derivative parent');
      same(actual.lods.map(x=>x.level),[0,1,2],'three actual LODs');
      for(const lod of actual.lods){
        same(lod.path,`${id}/lod${lod.level}.glb`,'actual LOD path');assert.ok(safeLocal(lod.path),'catalog-mapping: local delivery only');
        assert.ok(Number.isSafeInteger(lod.bytes)&&lod.bytes>0,'catalog-mapping: positive actual bytes');assert.match(lod.sha256,/^[a-f0-9]{64}$/,'catalog-mapping: exact output digest');
        same(lod.triangleBudget,candidate.triangleBudgets[`lod${lod.level}`],'actual budget');assert.ok(lod.triangles>0&&lod.triangles<=lod.triangleBudget,'catalog-mapping: measured geometry budget');lodFiles++;
      }
      noAuthority(actual.acceptance,id);deliveredCandidates++;
    }
  }
  return {status:'PASS',scope:'Exact source-to-proposed-asset mapping; candidate delivery is separately measured and never implies production approval.',blueprints:100,stages,requests,nativeReferences:8,sourceProposals:37,authoredDerivatives:3,taskOverrides,workflowsByStageCount:trackCounts,actualCandidateManifestChecked:Boolean(catalog),deliveredCandidates,lodFiles,productionApproved:false,installed:false};
}

async function safeRead(root,relative){
  assert.ok(safeLocal(relative),'catalog-mapping: unsafe local file');const base=await realpath(root);let cursor=base;
  for(const segment of relative.split('/')){cursor=path.join(cursor,segment);assert.ok(!(await lstat(cursor)).isSymbolicLink(),'catalog-mapping: symlink input');}
  assert.ok((await lstat(cursor)).isFile(),'catalog-mapping: regular input required');return readFile(cursor);
}
export function validateBlueprintUse(projection, mappingBytes, catalogBytes) {
  same(projection, buildBlueprintUse(mappingBytes, catalogBytes), 'exact compact browser projection and source digests');
  same(projection.blueprints.length, 100, 'all browser blueprint proposals');
  same(projection.nativeReferences.length, 8, 'all browser native references');
  return { browserProjectionChecked: true, browserBlueprintRows: projection.blueprints.length, browserNativeReferences: projection.nativeReferences.length };
}
export async function checkCatalogMapping(root=PACKAGE_ROOT,{requireDelivery=true}={}){
  const sources=await loadMappingSources(root);
  const [planBytes,mappingBytes]=await Promise.all([PLAN_PATH,MAPPING_PATH].map(x=>safeRead(root,x)));
  const plan=JSON.parse(planBytes),mapping=JSON.parse(mappingBytes);
  let catalog=null,catalogBytes=null;
  try{catalogBytes=await safeRead(root,CATALOG_PATH);catalog=JSON.parse(catalogBytes);}catch(error){if(requireDelivery||error.code!=='ENOENT')throw error;}
  const result=validateCatalogMapping(plan,mapping,sources,{catalog});
  if(catalog){
    for(const asset of catalog.assets)for(const lod of asset.lods){const bytes=await safeRead(root,`web/assets/catalog-v1/${lod.path}`);same(bytes.length,lod.bytes,'actual output byte count');same(digest(bytes),lod.sha256,'actual output bytes');}
    Object.assign(result,validateBlueprintUse(JSON.parse(await safeRead(root,BROWSER_USE_PATH)),mappingBytes,catalogBytes));
  }else result.browserProjectionChecked=false;
  return result;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2);assert.ok(args.length===0||args.join(' ')==='--mapping-only','Usage: check-catalog-mapping.mjs [--mapping-only]');
  console.log(JSON.stringify(await checkCatalogMapping(PACKAGE_ROOT,{requireDelivery:args.length===0}),null,2));
}
