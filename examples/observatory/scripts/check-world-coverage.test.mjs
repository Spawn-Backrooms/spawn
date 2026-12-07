import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import {
  buildCoverage, loadCoverageInputs, packageRoot, parseHistoricalCanvas, parseSources,
  renderCoverageMarkdown, sha256, validateCatalogueInventory,
} from '../coverage/generate-world-coverage.mjs';
import { checkWorldCoverage, validateWorldCoverage } from './check-world-coverage.mjs';
import { publicCatalogEvidencePaths } from './extract-public-catalog.mjs';

const sourceInput = await loadCoverageInputs();
const original = JSON.parse(await readFile(resolve(packageRoot, 'coverage/world-coverage.json'), 'utf8'));
const originalMarkdown = await readFile(resolve(packageRoot, 'WORLD-COVERAGE.md'), 'utf8');
const input = () => ({
  lock: structuredClone(sourceInput.lock),
  bytes: Object.fromEntries(Object.entries(sourceInput.bytes).map(([id, value]) => [id, Buffer.from(value)])),
  register: structuredClone(original), markdown: originalMarkdown,
});
const record = (context, kind) => context.register.records.find(row => row.kind === kind);
const reject = (change, expected = /world-coverage|source-lock|source-scope/) => {
  const context = input(); change(context);
  assert.throws(() => validateWorldCoverage(context), expected);
};

test('full pinned source census passes with separate identities and owned unknowns', async () => {
  const result = await checkWorldCoverage();
  assert.equal(result.status, 'pass');
  assert.equal(result.sourceFiles, 16);
  assert.equal(result.denominators.blueprints, 100);
  assert.equal(result.denominators.stages, 325);
  assert.equal(result.denominators.requests, 101);
  assert.equal(result.denominators.blueprintTargetRequests, 78);
  assert.equal(result.denominators.nativeTargetRequests, 23);
  assert.deepEqual(result.denominators.workflowsByStageCount, { 3: 77, 4: 21, 5: 2 });
  assert.equal(result.denominators.namedCampuses.count, null);
  assert.equal(result.denominators.installedRooms.count, null);
  assert.equal(result.denominators.catalogDistricts, 10);
  assert.equal(result.denominators.topics.count, 31);
  assert.equal(result.denominators.proposedAgentRoles, 184);
  assert.equal(result.denominators.proposedHumanRoles, 97);
  assert.equal(result.denominators.proposedStageRoleBindings, 325);
  assert.equal(result.denominators.sourceCandidateModels, 37);
  assert.equal(result.denominators.derivativeCandidateModels, 3);
  assert.equal(result.denominators.candidateModels, 40);
  assert.equal(result.denominators.candidateLODs, 120);
  assert.equal(result.denominators.blueprintAssetProposals, 100);
  assert.equal(result.denominators.proposedStageTrackBindings, 325);
  assert.equal(result.denominators.proposedNativeAssetBindings, 8);
  assert.equal(result.denominators.publicNativeDisplayRecords, 11);
  assert.equal(result.denominators.candidateSocketModels, 11);
  assert.equal(result.denominators.candidateSocketDefinitions, 17);
  assert.equal(result.openGaps.length, 8);
  assert.deepEqual(result.resolvedGaps.map(gap=>gap.id), ['district-membership','topic-taxonomy']);
  assert.equal(result.denominators.historicalRooms, 21);
  assert.equal(result.denominators.historicalGroups, 5);
  assert.equal(result.denominators.historicalP2PPairs, 21);
  assert.equal(result.denominators.historicalEconomicPairs, 8);
  assert.equal(result.denominators.historicalFirewallPairs, 4);
  assert.equal(original.sourceMetadata.historicalCanvas.executed, false);
  assert.equal(result.denominators.creativeFixturePlaces, 5);
  assert.equal(result.denominators.creativeFixtureScenarios, 8);
  assert.equal(result.denominators.creativeFixtureWorkflows, 2);
  assert.equal(result.denominators.creativeFixtureStageReferences, 8);
  assert.equal(result.denominators.creativeFixtureEvents, 73);
  assert.equal(result.denominators.diagnosticSubregisters, 1);
  assert.equal(original.gaps.find(g=>g.id==='commissioning-place').status,'unavailable');
  assert.equal(original.gaps.find(g=>g.id==='blueprint-asset-mapping').status,'partial');
  assert.equal(original.sourceMetadata.diagnosticConformance.excludedFromWorldPlaceCensus,true);
});

test('deterministic regeneration preserves pins and the complete readable register', () => {
  const before = JSON.stringify(sourceInput.lock);
  const generated = buildCoverage(parseSources(sourceInput.bytes), sourceInput.lock);
  assert.deepEqual(generated, original);
  assert.equal(renderCoverageMarkdown(generated), originalMarkdown);
  assert.equal(JSON.stringify(sourceInput.lock), before);
});

test('missing blueprint fails even if other cohorts remain', () => reject(c => { c.register.records = c.register.records.filter(r => r.coverageId !== 'blueprint:BACKLABEL-84'); }, /dangling|stage parent/));
test('duplicate blueprint fails without relying on total count', () => reject(c => { c.register.records.push(structuredClone(record(c, 'blueprint'))); }, /duplicate coverage/));
test('changed definition hash fails source comparison', () => reject(c => { record(c, 'blueprint').sourceRecord.definition_hash = `sha256:${'f'.repeat(64)}`; }, /source or contract drift/));
test('changed input, deliverable or acceptance text fails', () => {
  for (const field of ['input', 'deliverable', 'acceptance']) reject(c => { record(c, 'blueprint').sourceRecord[field] = 'A different room requirement.'; }, /source or contract drift/);
});
test('dropped workflow stage fails even if aggregate counts are unchanged', () => reject(c => { record(c, 'blueprint').sourceRecord.stages.pop(); }, /candidate stage count mismatch/));
test('reordered stages fail despite unchanged identities and counts', () => reject(c => { record(c, 'blueprint').sourceRecord.stages.reverse(); }, /source or contract drift/));
test('rewritten stage contributor/evidence and lost standalone stage fail', () => {
  for (const field of ['contributor', 'evidence']) reject(c => { record(c, 'workflow-stage').sourceRecord[field] = 'invented'; }, /source or contract drift/);
  reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === 'workflow-stage'), 1); }, /dangling dependency/);
});
test('five-stage room cannot be reduced to a four-step interior', () => reject(c => {
  const room = c.register.records.find(r => r.coverageId === 'blueprint:EMBER-51');
  assert.equal(room.sourceRecord.stages.length, 5);
  room.sourceRecord.stages.length = 4;
}, /candidate stage count mismatch/));
test('missing or rewritten directed request fails', () => {
  reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === 'directed-request'), 1); }, /dangling dependency/);
  reject(c => { record(c, 'directed-request').sourceRecord.request = 'Different work on the same endpoints.'; }, /source or contract drift/);
});
test('reordered requests fail while preserving their endpoints, text and counts', () => reject(c => {
  const room = c.register.records.find(row => row.kind === 'blueprint' && row.sourceRecord.exchanges.length > 1);
  assert.ok(room, 'baseline must exercise multiple ordered requests');
  room.sourceRecord.exchanges.reverse();
}, /source or contract drift/));
test('reversed request fails even where both endpoints are blueprints', () => reject(c => {
  const edge = c.register.records.find(r => r.kind === 'directed-request' && r.to.startsWith('blueprint:'));
  [edge.from, edge.to] = [edge.to, edge.from];
}, /source or contract drift/));
test('request target substitution and dangling target both fail', () => {
  reject(c => { record(c, 'directed-request').to = 'native:CATGPT-00'; }, /source or contract drift/);
  reject(c => { record(c, 'directed-request').to = 'native:NOT-A-ROOM'; }, /request target mismatch/);
});
test('request cannot be promoted from declared text to accepted work', () => reject(c => { record(c, 'directed-request').evidenceStatus = 'accepted'; }, /evidence overclaim/));
test('exact native room_id binding is retained and substitutions fail', () => reject(c => { record(c, 'native-directory-reference').sourceRecord.room_id = 'room_wrong_identity'; }, /source or contract drift/));
test('stale source bytes and stale recorded hash both fail', () => {
  reject(c => { c.bytes.atlas = Buffer.concat([c.bytes.atlas, Buffer.from(' ')]); }, /stale source atlas/);
  reject(c => { c.lock.files.find(f => f.id === 'atlas').sha256 = '0'.repeat(64); }, /stale source atlas/);
});
test('reviewed source-pin edit still requires semantic regeneration', () => reject(c => {
  const atlas = JSON.parse(c.bytes.atlas);
  atlas.rooms[0].deliverable += ' Reviewed revision.';
  c.bytes.atlas = Buffer.from(JSON.stringify(atlas));
  const pin = c.lock.files.find(f => f.id === 'atlas');
  pin.sha256 = sha256(c.bytes.atlas); pin.byteLength = c.bytes.atlas.length;
  reviseCreativePin(c, source => source.scenarios.forEach(scenario => { scenario.source_atlas.sha256 = `sha256:${pin.sha256}`; }));
}, /full definition hash or atlas projection mismatch/));
test('source lock cannot change a path or duplicate a source', () => {
  reject(c => { c.lock.files[0].path = '../outside.json'; }, /wrong path/);
  reject(c => { c.lock.files[0] = structuredClone(c.lock.files[1]); }, /duplicate/);
  reject(c => { c.lock.baselineCommit = '0'.repeat(40); }, /baseline commit differs/);
});
test('new catalogue export requires explicit source registration', () => {
  assert.doesNotThrow(() => validateCatalogueInventory(['platform-rooms.v1.json', 'bull-atlas.v1.json']));
  assert.throws(() => validateCatalogueInventory(['platform-rooms.v1.json', 'bull-atlas.v1.json', 'campuses.v1.json']), /inventory changed/);
  assert.throws(() => validateCatalogueInventory(['bull-atlas.v1.json']), /inventory changed/);
});
test('missing ownership profile and unknown owner issue fail', () => {
  reject(c => { record(c, 'blueprint').profileId = 'no-owner'; }, /missing profile/);
  reject(c => { c.register.profiles.blueprint.ownerIssue = 99999; }, /unknown issue/);
});
test('invalid issue links and unowned issue dependencies fail', () => {
  reject(c => { c.register.issueCatalog['830'].url = 'https://example.com/830'; }, /invalid issue link/);
  reject(c => { c.register.profiles.blueprint.dependencies.push(99999); }, /unknown issue/);
});
test('unresolved mapping must name an existing owned gap', () => {
  reject(c => { delete record(c, 'blueprint').membership.campus.gapId; }, /unowned unresolved status/);
  reject(c => { record(c, 'blueprint').assetMapping.gapId = 'hidden-gap'; }, /unowned unresolved mapping/);
  reject(c => { c.register.gaps.find(g => g.id === 'campus-roster').ownerIssue = null; }, /unowned/);
});
test('invented campus membership is not accepted as a resolved source fact', () => reject(c => {
  record(c, 'blueprint').membership.campus = { status: 'known', campusId: 'Campus 01' };
}, /source or contract drift/));
test('asset family, private variant and actual identity cannot be conflated', () => {
  reject(c => { record(c, 'shell-family').kind = 'private-variant'; }, /conflation/);
  reject(c => { c.register.relations.find(r => r.type === 'same-label-reference').type = 'same-installed-room'; }, /conflation/);
  reject(c => { record(c, 'native-art-proposal').assetMapping.status = 'delivered'; }, /source or contract drift/);
});
test('missing shared kit and changed master geometry contract fail', () => {
  reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === 'shared-kit'), 1); }, /dangling dependency/);
  reject(c => { record(c, 'delivered-architectural-master').sourceRecord.contract.anchors.pop(); }, /source or contract drift/);
});
test('platform roles, purpose and no-automatic-run policy cannot silently drift', () => {
  reject(c => { record(c, 'platform-seed').sourceRecord.roles = []; }, /source or contract drift/);
  reject(c => { record(c, 'platform-seed').sourceRecord.purpose = 'Different purpose'; }, /source or contract drift/);
  reject(c => { record(c, 'platform-seed').policy.automatic_runs = true; }, /source or contract drift/);
});
test('historical demonstration rooms and links remain exhaustive but distinct', () => {
  reject(c => { record(c, 'historical-demo-room').sourceRecord.id = 'RENAMED'; }, /source or contract drift/);
  reject(c => { record(c, 'historical-demo-economic-line').sourceRecord.reverse(); }, /source or contract drift/);
  reject(c => { record(c, 'historical-demo-room').availability.status = 'installed-private'; }, /source or contract drift/);
});
test('historical parser refuses executable expressions in literal declarations', () => {
  const html = sourceInput.bytes.canvas.toString('utf8');
  assert.equal(parseHistoricalCanvas(html).rooms.length, 21);
  assert.throws(() => parseHistoricalCanvas(html.replace("id: 'AL1C3-HOME'", "id: globalThis.execute()")), /unsupported HERO_LAYOUT/);
  assert.throws(() => parseHistoricalCanvas(html.replace("['AL1C3-HOME', 'SPLICE-01']", "[globalThis.execute(), 'SPLICE-01']")), /unsupported P2P_PAIRS/);
  assert.throws(() => parseHistoricalCanvas(html.replace("createFirewall('AL1C3-HOME', 'PRIV-VAULT-11')", "createFirewall(globalThis.execute(), 'PRIV-VAULT-11')")), /unsupported firewall call/);
  assert.throws(() => parseHistoricalCanvas(html.replace('addBackgroundRooms(250)', 'addBackgroundRooms(globalThis.execute())')), /unsupported background instance/);
  const changedCount = parseHistoricalCanvas(html.replace('addBackgroundRooms(250)', 'addBackgroundRooms(251)'));
  assert.equal(changedCount.backgroundInstances, 251);
  assert.deepEqual(changedCount.laterBackgroundIncrements, [100, 500]);
});
test('fresh source projection refuses dangling declared endpoints and duplicated identities', () => {
  const sources = parseSources(sourceInput.bytes);
  sources.atlas.rooms[0].exchanges[0].target = 'MISSING-ROOM';
  assert.throws(() => buildCoverage(sources, sourceInput.lock), /full definition hash or atlas projection mismatch/);
  const duplicate = parseSources(sourceInput.bytes);
  duplicate.atlas.rooms.push(structuredClone(duplicate.atlas.rooms[0]));
  assert.throws(() => buildCoverage(duplicate, sourceInput.lock), /duplicate identity/);
});
test('readable matrix omissions fail without writing generated files', () => reject(c => { c.markdown = c.markdown.replace('EMBER-51', 'OMITTED-51'); }, /readable matrix is stale/));

test('creative place and scenario coverage rows cannot disappear',()=>{
  reject(c=>{c.register.records=c.register.records.filter(r=>r.coverageId!=='creative-place:creative:room:commissioner');},/dangling dependency/);
  reject(c=>{c.register.records=c.register.records.filter(r=>r.coverageId!=='creative-scenario:receiver-offline');},/source or contract drift/);
});

function reviseCreativePin(context,change){
  const source=JSON.parse(context.bytes.creative);change(source);context.bytes.creative=Buffer.from(JSON.stringify(source));
  const pin=context.lock.files.find(p=>p.id==='creative');pin.sha256=sha256(context.bytes.creative);pin.byteLength=context.bytes.creative.length;
}
test('a reviewed source pin cannot silently drop a place, timeline or ordered stage reference',()=>{
  reject(c=>reviseCreativePin(c,s=>{s.scenarios[0].place_requirements.pop();}),/creative-coverage: dropped/);
  reject(c=>reviseCreativePin(c,s=>{s.scenarios.splice(1,1);}),/creative-coverage: dropped/);
  reject(c=>reviseCreativePin(c,s=>{s.scenarios[0].snapshot.entities.find(e=>e.ref.kind==='workflow').payload.ordered_stage_ids.pop();}),/creative-coverage: dropped\/reordered stage/);
});
test('creative copied stages must retain contributor, evidence, definition and order',()=>{
  reject(c=>reviseCreativePin(c,s=>{s.scenarios[0].snapshot.entities.find(e=>e.ref.kind==='workflow_stage').payload.evidence='invented';}),/creative-coverage: missing or altered stage/);
  reject(c=>reviseCreativePin(c,s=>{s.scenarios[0].snapshot.entities.find(e=>e.ref.kind==='workflow').payload.ordered_stage_ids.reverse();}),/creative-coverage: dropped\/reordered stage/);
});
test('creative fixture records cannot become installed-room or native-identity evidence',()=>{
  reject(c=>{record(c,'creative-fixture-place').evidenceStatus='installed-native';},/creative fixture evidence/);
  reject(c=>{c.register.relations.find(r=>r.type==='creative-fixture-blueprint-reference').type='same-installed-room';},/conflation/);
});
test('diagnostic input exclusion stays explicit and owned without expanding the world roster',()=>{
  reject(c=>{record(c,'contract-conformance-input').excludedFromWorldPlaceCensus=false;},/diagnostic fixture census/);
  assert.equal(original.records.filter(r=>r.kind==='contract-conformance-input').length,1);
  assert.equal(original.records.some(r=>r.kind==='creative-fixture-place' && ['room:a','room:b'].includes(r.logicalRoomRef.id)),false);
});
test('the coverage loader verifies bytes behind the linked diagnostic subregister',async()=>{
  const root=await mkdtemp(join(tmpdir(),'spawn-coverage-diagnostic-'));
  try{
    const put=async(path,bytes)=>{const absolute=resolve(root,path);await mkdir(dirname(absolute),{recursive:true});await writeFile(absolute,bytes);};
    await put('examples/observatory/coverage/sources.json',JSON.stringify(sourceInput.lock));
    for(const pin of sourceInput.lock.files)await put(pin.path,sourceInput.bytes[pin.id]);
    for(const path of publicCatalogEvidencePaths)await put(`examples/observatory/${path}`,await readFile(resolve(packageRoot,path)));
    const diagnostic=JSON.parse(sourceInput.bytes.diagnostic);
    for(const pin of diagnostic.inputs)await put(`examples/observatory/${pin.path}`,await readFile(resolve(packageRoot,pin.path)));
    await put('examples/observatory/fixtures/world-contract-v1/synthetic-initial.json',Buffer.from('{}\n'));
    await assert.rejects(()=>loadCoverageInputs(root),/diagnostic-coverage: linked conformance input is stale/);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('public metadata augments every blueprint without promoting installation or campus authority',()=>{
  const rows=new Map(original.records.map(row=>[row.coverageId,row]));
  for(const blueprint of original.records.filter(row=>row.kind==='blueprint')){
    assert.equal(rows.get(blueprint.membership.district.coverageId).kind,'catalog-subject-district');
    assert.equal(rows.get(blueprint.membership.topic.coverageId).kind,'catalog-topic');
    assert.equal(rows.get(blueprint.catalogDefinition).definitionHash,blueprint.sourceRecord.definition_hash);
    assert.equal(blueprint.membership.campus.status,'unavailable');
    assert.equal(blueprint.availability.status,'unavailable');
    assert.equal(blueprint.residentBindings.status,'unavailable');
  }
  assert.equal(original.records.filter(row=>row.kind==='proposed-blueprint-role').length,281);
  assert.equal(original.records.filter(row=>row.kind==='proposed-stage-role-binding').length,325);
});
test('taxonomy, role and stage-binding records cannot disappear or become installed identities',()=>{
  for(const kind of ['catalog-subject-district','catalog-topic','proposed-blueprint-role','proposed-stage-role-binding']){
    reject(c=>{c.register.records.splice(c.register.records.findIndex(r=>r.kind===kind),1);},/dangling|source or contract drift/);
  }
  reject(c=>{record(c,'proposed-blueprint-role').evidenceStatus='installed-resident';},/proposed role overclaim/);
  reject(c=>{record(c,'catalog-subject-district').evidenceStatus='campus-owner';},/catalog classification overclaim/);
});
test('same subject labels cannot collapse catalog districts into visual asset families',()=>{
  reject(c=>{c.register.relations.find(r=>r.type==='same-subject-label').type='same-installed-room';},/conflation/);
  reject(c=>{record(c,'blueprint').membership.district.coverageId='district:film_visual_art';},/source or contract drift/);
});
test('proposed contributor binding cannot move to another blueprint or stage ordinal',()=>{
  reject(c=>{record(c,'proposed-stage-role-binding').role='proposed-role:GRAIN-02/restoration-editor';},/proposed stage role mismatch|dangling/);
  reject(c=>{record(c,'proposed-stage-role-binding').ordinal=8;},/proposed stage role mismatch/);
});
test('reviewed metadata pin cannot alter source taxonomy or a proposed instruction',()=>{
  for(const change of [source=>{source.blueprints[0].districtId='visual';},source=>{source.blueprints[0].residents[0].instruction='A replacement instruction.';}]){
    reject(c=>{
      const data=JSON.parse(c.bytes.catalogMetadata);change(data);c.bytes.catalogMetadata=Buffer.from(JSON.stringify(data));
      const pin=c.lock.files.find(p=>p.id==='catalogMetadata');pin.byteLength=c.bytes.catalogMetadata.length;pin.sha256=sha256(c.bytes.catalogMetadata);
    },/metadata derivation mismatch/);
  }
});
test('blueprint-only resolution cannot erase broader source gap scope',()=>{
  reject(c=>{const gap=c.register.gaps.find(g=>g.id==='district-membership');gap.resolutionScope='all-installed-campuses';},/unscoped gap resolution/);
  reject(c=>{c.register.gaps.find(g=>g.id==='resident-role-bindings').status='resolved-blueprint-scope';},/unscoped gap resolution/);
  reject(c=>{c.register.denominators.installedRooms={status:'known',count:100};},/source or contract drift/);
});

function reviseCandidatePin(context, id, change) {
  const source = JSON.parse(context.bytes[id]); change(source);
  context.bytes[id] = Buffer.from(JSON.stringify(source));
  const pin = context.lock.files.find(row => row.id === id);
  pin.sha256 = sha256(context.bytes[id]); pin.byteLength = context.bytes[id].length;
}

test('each actual candidate, LOD and blueprint proposal remains an owned coverage record', () => {
  for (const kind of ['authored-asset-candidate', 'candidate-lod-delivery', 'proposed-blueprint-asset-binding']) {
    reject(c => { c.register.records.splice(c.register.records.findIndex(r => r.kind === kind), 1); }, /dangling|candidate binding mismatch/);
  }
  reject(c => { record(c, 'authored-asset-candidate').planSource.id = 'assets'; }, /candidate source identity/);
});

test('reviewed delivery pin cannot drop a model or silently replace its exact LOD cohort', () => {
  reject(c => reviseCandidatePin(c, 'candidateCatalog', s => { s.assets.pop(); }), /candidate inventory differs/);
  reject(c => reviseCandidatePin(c, 'candidateCatalog', s => { s.assets[0].lods.pop(); }), /missing\/reordered LOD/);
  reject(c => reviseCandidatePin(c, 'candidateCatalog', s => { s.assets[0].lods[0].sha256 = 'unknown'; }), /LOD digest\/measurement\/budget drift/);
});

test('new authored candidates cannot rewrite historical proposals or explicit derivative parents', () => {
  reject(c => reviseCandidatePin(c, 'catalogPlan', s => { s.assets[0].sourceDeliveryStatus = 'delivered'; }), /historical proposal status changed/);
  reject(c => reviseCandidatePin(c, 'candidateCatalog', s => { s.assets.find(a => a.derivedFrom).derivedFrom = 'backroom_03_cinema'; }), /derivative parent\/source identity drift/);
  reject(c => { record(c, 'authored-asset-candidate').cohort = 'delivered-original-master'; }, /candidate cohort mismatch/);
});

test('candidate and blueprint proposals cannot become approval, installation or campus authority', () => {
  reject(c => { record(c, 'authored-asset-candidate').acceptance.productionApproved = true; }, /candidate approval\/installation overclaim/);
  reject(c => { record(c, 'candidate-lod-delivery').acceptance.installed = true; }, /candidate LOD approval\/installation overclaim/);
  reject(c => { record(c, 'proposed-blueprint-asset-binding').authority.campusId = 'invented-owner-campus'; }, /blueprint candidate authority overclaim/);
  reject(c => reviseCandidatePin(c, 'candidateCatalog', s => { s.assets[0].acceptance.installed = true; }), /candidate authority overclaim/);
});

test('independent coverage join rejects shortened five-stage tracks and substituted GRAIN architecture', () => {
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => { s.blueprints.find(b => b.blueprintId === 'PETTY-25').interior.candidateTrackAssetId = 'INT_StageTrack_4Step'; }), /truncated\/padded stage geometry/);
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => {
    const grain = s.blueprints.find(b => b.blueprintId === 'GRAIN-02');
    grain.architecture.geometryAssetId = 'backroom_03_cinema'; grain.architecture.candidateAssetId = 'catalog-v1/backroom_03_cinema';
  }), /GRAIN restoration-specific candidate lost/);
  reject(c => { c.register.relations.find(r => r.type === 'proposed-stage-track-slot').to = 'asset-proposal:INT_StageTrack_4Step'; }, /conflation/);
});

test('exact per-room source action and required port dependencies cannot be dropped during mapping', () => {
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => { s.blueprints[0].interior.workflow[0].action = 'Unrelated work'; }), /stage\/role\/action drift/);
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => { s.blueprints[0].requiredAssets = s.blueprints[0].requiredAssets.filter(a => a.sourceAssetId !== 'PORT_GOV_StewardCrown'); }), /missing required asset/);
  reject(c => { record(c, 'proposed-blueprint-asset-binding').dependencies.pop(); }, /source or contract drift/);
});

test('reviewed mapping pins cannot erase independent inputs or rewrite branch dependencies', () => {
  const cases = [
    ['BLINDSTAIR-42', 'step-02', stage => { delete stage.inputStepIds; }],
    ['EMBER-51', 'step-03', stage => { stage.inputStepIds = ['step-02']; }],
    ['PETTY-25', 'step-04', stage => { stage.inputStepIds = ['step-03', 'step-02']; }],
    ['SPLICE-01', 'step-01', stage => { stage.inputStepIds = []; }],
  ];
  for (const [id, stageId, change] of cases) {
    reject(c => reviseCandidatePin(c, 'blueprintAssets', mapping => {
      change(mapping.blueprints.find(row => row.blueprintId === id).interior.workflow.find(stage => stage.sourceStageId === stageId));
    }), /stage\/role\/action drift/);
  }
});

test('reviewed mapping pins preserve explicit manual-evidence presence independently of normalized evidence', () => {
  const cases = [
    ['step-02', stage => { delete stage.manualEvidence; }],
    ['step-02', stage => { stage.manualEvidence = 'text'; }],
    ['step-01', stage => { stage.manualEvidence = 'text'; }],
  ];
  for (const [stageId, change] of cases) {
    reject(c => reviseCandidatePin(c, 'blueprintAssets', mapping => {
      change(mapping.blueprints.find(row => row.blueprintId === 'BACKLABEL-84').interior.workflow.find(stage => stage.sourceStageId === stageId));
    }), /stage\/role\/action drift/);
  }
});

test('native candidate proposals keep exact source identity and public display count boundaries', () => {
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => { s.nativeReferences[0].roomId = 'room_label_alias'; }), /native label\/room_id\/authority drift/);
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => { s.nativeReferences[0].sourceAssetId = 'native_CLIPS_00'; s.nativeReferences[0].candidateAssetId = 'catalog-v1/native_CLIPS_00'; }), /native label\/room_id\/authority drift/);
  reject(c => reviseCandidatePin(c, 'blueprintAssets', s => { s.publicNativeDisplay.count = 8; }), /public display count promoted/);
});

test('candidate generation leaves the asset gap partial and preserves independent world denominators', () => {
  assert.equal(original.records.filter(r => r.kind === 'delivered-architectural-master').length, 4);
  assert.equal(original.records.filter(r => r.kind === 'source-fixture').length, 5);
  assert.equal(original.records.filter(r => r.kind === 'native-directory-reference').length, 8);
  assert.equal(original.records.filter(r => r.kind === 'native-art-proposal').length, 11);
  assert.equal(original.records.filter(r => r.kind === 'launchpad-template').length, 3);
  reject(c => { c.register.gaps.find(g => g.id === 'blueprint-asset-mapping').status = 'resolved-blueprint-scope'; }, /unscoped gap resolution/);
});

test('source-derived kit socket frames remain pinned, complete and explicitly separate from runtime authority', () => {
  const candidates=original.records.filter(r=>r.kind==='authored-asset-candidate'&&r.socketContract);
  assert.equal(candidates.length,11);
  assert.equal(candidates.reduce((sum,r)=>sum+r.socketContract.expectedFrames.sockets.length,0),17);
  reject(c=>{delete c.register.records.find(r=>r.socketContract).socketContract;},/source or contract drift/);
  reject(c=>reviseCandidatePin(c,'kitSocketContract',s=>{s.sourcePins[0].sha256='0'.repeat(64);}),/kit socket source pin drift/);
  reject(c=>reviseCandidatePin(c,'kitSocketContract',s=>{s.authority.installed=true;}),/kit socket contract format\/authority drift/);
});

test('reviewed socket source pin cannot silently omit a kit or change the source-to-glTF frame convention', () => {
  reject(c=>reviseCandidatePin(c,'kitSocketContract',s=>{s.assets.pop();}),/kit socket candidate inventory drift/);
  reject(c=>reviseCandidatePin(c,'kitSocketContract',s=>{s.assets[0].sockets[0].position[2]*=-1;}),/kit socket coordinate\/orientation\/scale drift/);
  reject(c=>reviseCandidatePin(c,'kitSocketContract',s=>{s.assets[0].sockets[0].scale=[2,1,1];}),/kit socket coordinate\/orientation\/scale drift/);
});
