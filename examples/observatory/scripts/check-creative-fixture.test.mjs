// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { checkCorpus, checkScenario, checkCreativeFixture, runScenario } from './check-creative-fixture.mjs';
import { decodePng, encodePng, readWebmMetadata, applyFrozenPatch } from '../fixtures/creative-work-v1/media.mjs';
import { applySnapshot, applyEvents } from '../web/contracts/world-state.js';
import { selectWorld } from '../web/contracts/world-selectors.js';

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'../fixtures/creative-work-v1');
const packs=JSON.parse(readFileSync(resolve(ROOT,'scenarios.json'))).scenarios;
const pack=name=>structuredClone(packs.find(p=>p.variant===name));
const sha=bytes=>`sha256:${createHash('sha256').update(bytes).digest('hex')}`;
function temporaryCorpus(action) {
  const folder=mkdtempSync(resolve(tmpdir(),'spawn-fixture-test-'));
  try { cpSync(ROOT,folder,{recursive:true}); return action(folder); }
  finally { rmSync(folder,{recursive:true,force:true}); }
}
function replaceArtifact(folder,id,bytes) {
  const path=resolve(folder,'corpus.json'); const manifest=JSON.parse(readFileSync(path));
  const artifact=manifest.artifacts.find(a=>a.artifact_id===id);
  writeFileSync(resolve(folder,artifact.path),bytes); artifact.sha256=sha(bytes); artifact.bytes=bytes.length;
  for(const a of manifest.artifacts) for(const input of a.causal_inputs) if(input.artifact_id===id) input.sha256=artifact.sha256;
  writeFileSync(path,`${JSON.stringify(manifest,null,2)}\n`);
}
function jobChanges(p,id='creative:original:restoration') {
  return p.events.flatMap(e=>e.changes).filter(c=>c.op==='put_entity'&&c.entity.ref.kind==='job'&&c.entity.ref.id===id);
}

test('eight complete fixture variants preserve all pinned projections, cursor replays and restarted originals',()=>{
  const result=checkCreativeFixture();
  assert.equal(result.passed,true); assert.equal(result.scenarios.length,8);
  assert.equal(result.artifact_count,19); assert.equal(result.method_evaluation.passed,true);
  assert.equal(result.scenarios.reduce((n,p)=>n+p.replay_cursors,0),81);
});

test('a changed binary is rejected before metadata is trusted',()=>temporaryCorpus(folder=>{
  const path=resolve(folder,'artifacts/teaser.webm'); const bytes=readFileSync(path); bytes[bytes.length-1]^=1; writeFileSync(path,bytes);
  assert.throws(()=>checkCorpus(folder),/FIXTURE_ARTIFACT_DIGEST/);
}));

test('a rehashed restoration candidate still cannot change pixels outside the approved mask',()=>temporaryCorpus(folder=>{
  const path=resolve(folder,'artifacts/corrected-master.png'); const image=decodePng(readFileSync(path)); image.pixels[0]^=1;
  replaceArtifact(folder,'creative:corrected-master',encodePng(image.pixels,image.width,image.height));
  assert.throws(()=>checkCorpus(folder),/FIXTURE_OUTSIDE_MASK/);
}));

test('declared content type cannot disguise a PNG as video',()=>temporaryCorpus(folder=>{
  const path=resolve(folder,'corpus.json'); const manifest=JSON.parse(readFileSync(path)); manifest.artifacts[0].media_type='video/webm'; writeFileSync(path,JSON.stringify(manifest));
  assert.throws(()=>checkCorpus(folder),/FIXTURE_MEDIA_TYPE/);
}));

test('unregistered or active-content fixture artifacts are rejected',()=>temporaryCorpus(folder=>{
  writeFileSync(resolve(folder,'artifacts/unregistered.html'),'<script>throw new Error("not executed")</script>');
  assert.throws(()=>checkCorpus(folder),/FIXTURE_UNREGISTERED_ARTIFACT/);
}));

test('a rehashed footage selection cannot escape its permitted range',()=>temporaryCorpus(folder=>{
  const selection=JSON.parse(readFileSync(resolve(folder,'artifacts/footage-selection.json'))); selection.selected_range.end_ms=7000;
  replaceArtifact(folder,'creative:footage-selection',Buffer.from(JSON.stringify(selection)));
  assert.throws(()=>checkCorpus(folder),/FIXTURE_MEDIA_RANGE/);
}));

test('a different permitted range with the same duration cannot reuse an unrelated teaser',()=>temporaryCorpus(folder=>{
  const selection=JSON.parse(readFileSync(resolve(folder,'artifacts/footage-selection.json'))); selection.selected_range={start_ms:1000,end_ms:4000};
  replaceArtifact(folder,'creative:footage-selection',Buffer.from(JSON.stringify(selection)));
  assert.throws(()=>checkCorpus(folder),/FIXTURE_TEASER_DERIVATION/);
}));

test('an altered source cannot retain the old teaser derivation',()=>temporaryCorpus(folder=>{
  const bytes=readFileSync(resolve(folder,'artifacts/animatic.webm'));bytes[bytes.length-1]^=1;
  replaceArtifact(folder,'creative:animatic',bytes);
  assert.throws(()=>checkCorpus(folder),/FIXTURE_MEDIA_RANGE|FIXTURE_TEASER_DERIVATION/);
}));

test('accepted review binds candidate identity, revision and digest together',()=>{
  for(const patch of [{candidate_id:'creative:source-frame'},{candidate_revision:'wrong-revision'}]){
    const p=pack('success');const accepted=jobChanges(p).find(c=>c.entity.payload.human_review==='accepted');Object.assign(accepted.entity.payload,patch);
    assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_CANDIDATE_BINDING/);
  }
});

test('a restoration request cannot change its actual commissioning endpoint',()=>{
  const p=pack('success');const exchange=p.events.flatMap(e=>e.changes).find(c=>c.edge?.ref.id==='creative:edge:restoration-request');exchange.edge.source.id='creative:room:commissioner';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_CAUSAL_ENDPOINT/);
});

test('an agent cannot replace the retained human decision actor',()=>{
  const p=pack('success');const review=p.events.flatMap(e=>e.changes).find(c=>c.entity?.ref.id==='creative:review:restore:2');review.entity.payload.actor_id='creative:agent:restorer';review.entity.links.find(l=>l.role==='participant').target.id='creative:agent:restorer';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_REVIEW_DOCUMENT|FIXTURE_REVIEW_ACTOR/);
});

test('empty or unsupported frozen method bundles cannot produce a successful evaluation',()=>{
  for(const patch of [{objects:[]},{algorithm:'unsupported-nonexistent-method'}])temporaryCorpus(folder=>{
    const release=JSON.parse(readFileSync(resolve(folder,'artifacts/method-release.json')));Object.assign(release,patch);
    replaceArtifact(folder,'creative:method-release',Buffer.from(JSON.stringify(release)));
    assert.throws(()=>checkCorpus(folder),/FIXTURE_METHOD_BUNDLE/);
  });
});

test('method evaluation cannot substitute a different release reference',()=>temporaryCorpus(folder=>{
  const evaluation=JSON.parse(readFileSync(resolve(folder,'artifacts/evaluation.json')));evaluation.method.artifact_id='creative:source-frame';
  replaceArtifact(folder,'creative:evaluation',Buffer.from(JSON.stringify(evaluation)));
  assert.throws(()=>checkCorpus(folder),/FIXTURE_METHOD_EVALUATION_REFERENCE/);
}));

test('an old human decision cannot approve changed candidate bytes',()=>{
  const p=pack('success'); const accepted=jobChanges(p).find(c=>c.entity.payload.human_review==='accepted');
  accepted.entity.payload.selected_review_id='creative:review:restore:1';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_REVIEW_INHERITANCE/);
});

test('review-to-correction loops stop at the declared attempt budget',()=>{
  const p=pack('success'); const correction=jobChanges(p).find(c=>c.entity.payload.human_review==='correction_requested');
  correction.entity.payload.attempt=3;
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_LOOP_BOUND/);
});

test('the declared fixture budget constrains accrued obligations',()=>{
  const p=pack('success');
  p.snapshot.entities.find(e=>e.ref.id==='creative:account:cost').payload.budget_atomic='10';
  for(const c of p.events.flatMap(e=>e.changes).filter(c=>c.entity?.ref.kind==='job')) c.entity.payload.budget_atomic='10';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_BUDGET/);
});

test('a correction cannot run beyond its declared deadline',()=>{
  const p=pack('success'); const correction=jobChanges(p).find(c=>c.entity.payload.human_review==='correction_requested');
  correction.entity.payload.deadline='2026-01-01T00:00:01.000Z';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_DEADLINE/);
});

test('an accepted candidate cannot silently inherit review before its new review event',()=>{
  const p=pack('success'); const changed=jobChanges(p).find(c=>c.entity.payload.candidate_id==='creative:corrected-master'&&c.entity.payload.human_review==='pending');
  changed.entity.payload.selected_review_id='creative:review:restore:1';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_REVIEW_INHERITANCE/);
});

test('lost-response recovery retains the exact original and issues no new launch',()=>{
  const p=pack('lost-response'); const recovered=jobChanges(p).find(c=>c.entity.payload.reconciliation==='recovered');
  recovered.entity.payload.recovery_original_id='creative:original:new-guess';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_ORIGINAL_CHANGED/);
});

test('a retry marked as a new execution is rejected',()=>{
  const p=pack('unknown-reconciliation'); const unknown=jobChanges(p).find(c=>c.entity.payload.retry_kind);
  unknown.entity.payload.recovery_launches=1;
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_RECOVERY_RELAUNCH/);
});

test('cancellation preserves the pre-existing unsettled obligation',()=>{
  const p=pack('cancelled-obligation'); const {projection}=runScenario(p);
  const job=projection.entities.find(e=>e.ref.id==='creative:original:restoration');
  const obligation=projection.entities.find(e=>e.ref.kind==='obligation');
  assert.equal(job.payload.status,'cancelled'); assert.equal(obligation.payload.atomic,'3'); assert.equal(obligation.payload.settlement,'unsettled');
  const mutation=p.events.flatMap(e=>e.changes).find(c=>c.entity?.ref.kind==='obligation'); mutation.entity.payload.atomic='0';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_OBLIGATION_STATE/);
});

test('obligation accounting cannot silently change units or accept fractional atomic values',()=>{
  for(const patch of [{unit:'USD'},{atomic:'3.5'}]){
    const p=pack('cancelled-obligation'); const obligation=p.events.flatMap(e=>e.changes).find(c=>c.entity?.ref.kind==='obligation');
    Object.assign(obligation.entity.payload,patch);
    assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_ACCOUNTING/);
  }
});

test('specialist contribution identity remains distinct from the integrated artifact',()=>{
  const p=pack('success'); const board=p.events.flatMap(e=>e.changes).find(c=>c.entity?.ref.id==='creative:shot-board');
  board.entity.links=board.entity.links.filter(l=>l.target.id!=='creative:restoration-contribution');
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_CONTRIBUTION_IDENTITY/);
});

test('acceptance cannot silently turn an unsettled obligation into settlement',()=>{
  const p=pack('success'); const accepted=jobChanges(p,'creative:original:clips').find(c=>c.entity.payload.status==='accepted');
  accepted.entity.payload.payment_status='settled';
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_SETTLEMENT_INVENTED/);
});

test('frozen method import executes using local bytes with no inherited authority',()=>{
  const read=name=>readFileSync(resolve(ROOT,`artifacts/${name}.png`));
  const output=applyFrozenPatch(read('source-frame'),read('edit-mask'),read('corrected-master'));
  assert.equal(sha(output),sha(read('corrected-master')));
  const p=pack('method-import-severed'); const imported=p.events.flatMap(e=>e.changes).find(c=>c.entity?.payload.method_import_status==='imported');
  imported.entity.payload.inherited_authority=['invented-grant'];
  assert.throws(()=>checkScenario(p,{checkAuthoring:false}),/FIXTURE_METHOD_AUTHORITY/);
});

test('late recovered observations preserve the earlier unknown projection',()=>{
  const p=pack('lost-response'); const unknownIndex=p.events.findIndex(e=>e.changes.some(c=>c.entity?.payload.status==='unknown'))+1;
  const before=runScenario(p,unknownIndex); const original=JSON.stringify(before.projection);
  const later=applyEvents(before.state,p.events.slice(unknownIndex));
  assert.equal(JSON.stringify(before.projection),original);
  assert.equal(selectWorld(later).entities.find(e=>e.ref.id==='creative:original:restoration').payload.status,'accepted');
  assert.equal(before.projection.entities.find(e=>e.ref.id==='creative:original:restoration').payload.status,'unknown');
});

test('a malformed tail cannot partially publish an event batch',()=>{
  const p=pack('success'); const state=applySnapshot(null,p.snapshot); const pristine=JSON.stringify(state);
  const events=structuredClone(p.events); events.at(-1).sequence+=1;
  assert.throws(()=>applyEvents(state,events)); assert.equal(JSON.stringify(state),pristine);
});

test('media parsers bound malformed inputs without invoking a media runtime',()=>{
  assert.throws(()=>readWebmMetadata(Buffer.alloc(0)),/FIXTURE_WEBM_FORMAT/);
  assert.throws(()=>decodePng(Buffer.from('not png')),/FIXTURE_PNG_FORMAT/);
  const png=readFileSync(resolve(ROOT,'artifacts/source-frame.png')); const changed=Buffer.from(png); changed[20]^=1;
  assert.throws(()=>decodePng(changed),/FIXTURE_PNG_CRC/);
});
