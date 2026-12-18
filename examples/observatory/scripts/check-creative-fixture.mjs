// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { applySnapshot, applyEvents, serializeSnapshot } from '../web/contracts/world-state.js';
import { selectWorld } from '../web/contracts/world-selectors.js';
import { stableStringify } from '../web/contracts/world-contract.js';
import { decodePng, readWebmMetadata, applyFrozenPatch } from '../fixtures/creative-work-v1/media.mjs';
import { buildScenario, VARIANTS } from '../fixtures/creative-work-v1/scenario.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../fixtures/creative-work-v1');
const sha = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const requireFixture = (condition, code) => { if (!condition) throw new Error(code); };
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

export function checkCorpus(root = DEFAULT_ROOT) {
  const corpusBytes = readFileSync(resolve(root, 'corpus.json'));
  const corpus = JSON.parse(corpusBytes);
  requireFixture(corpus.schema_version === 'creative-corpus/1' && corpus.mode === 'fixture' && corpus.license === 'Apache-2.0', 'FIXTURE_CORPUS_SCHEMA');
  const records = new Map(); const loaded = new Map();
  for (const artifact of corpus.artifacts) {
    requireFixture(typeof artifact.artifact_id === 'string' && !records.has(artifact.artifact_id), 'FIXTURE_ARTIFACT_DUPLICATE');
    requireFixture(/^artifacts\/[a-z0-9-]+\.(png|webm|json|vtt)$/.test(artifact.path), 'FIXTURE_ARTIFACT_PATH');
    const bytes = readFileSync(resolve(root, artifact.path));
    requireFixture(bytes.length === artifact.bytes && sha(bytes) === artifact.sha256 && bytes.length <= 1_000_000, 'FIXTURE_ARTIFACT_DIGEST');
    requireFixture(artifact.license === 'Apache-2.0' && artifact.permitted_transformations.includes('derive'), 'FIXTURE_ARTIFACT_RIGHTS');
    requireFixture(['image/png', 'video/webm', 'application/json', 'text/vtt'].includes(artifact.media_type), 'FIXTURE_MEDIA_TYPE');
    if (artifact.media_type === 'image/png') {
      requireFixture(artifact.path.endsWith('.png'), 'FIXTURE_MEDIA_TYPE');
      const image = decodePng(bytes);
      requireFixture(image.width === artifact.width && image.height === artifact.height, 'FIXTURE_IMAGE_DIMENSIONS');
    } else if (artifact.media_type === 'video/webm') {
      requireFixture(artifact.path.endsWith('.webm'), 'FIXTURE_MEDIA_TYPE');
      const metadata = readWebmMetadata(bytes);
      requireFixture(metadata.width === artifact.width && metadata.height === artifact.height && metadata.duration_ms === artifact.duration_ms && metadata.codec === artifact.codec, 'FIXTURE_VIDEO_METADATA');
    } else if (artifact.media_type === 'application/json') {
      requireFixture(artifact.path.endsWith('.json') && JSON.parse(bytes).mode === 'fixture', 'FIXTURE_DOCUMENT_MODE');
    } else requireFixture(artifact.path.endsWith('.vtt') && bytes.toString('utf8').startsWith('WEBVTT\n'), 'FIXTURE_CAPTIONS');
    records.set(artifact.artifact_id, artifact); loaded.set(artifact.artifact_id, bytes);
  }
  requireFixture(isDeepStrictEqual(readdirSync(resolve(root, 'artifacts')).sort(), corpus.artifacts.map(a => a.path.slice('artifacts/'.length)).sort()), 'FIXTURE_UNREGISTERED_ARTIFACT');
  for (const artifact of corpus.artifacts) for (const input of artifact.causal_inputs) {
    const source = records.get(input.artifact_id);
    requireFixture(source && source.sha256 === input.sha256 && source.revision === input.revision, 'FIXTURE_CAUSAL_INPUT');
  }
  const bytes = name => loaded.get(`creative:${name}`);
  const document = name => JSON.parse(bytes(name));
  const original = decodePng(bytes('source-frame')); const mask = decodePng(bytes('edit-mask'));
  requireFixture(original.width === mask.width && original.height === mask.height, 'FIXTURE_MASK_DIMENSIONS');
  let changed = 0;
  for (const candidateName of ['candidate-1', 'corrected-master']) {
    const candidate = decodePng(bytes(candidateName));
    requireFixture(candidate.width === original.width && candidate.height === original.height, 'FIXTURE_IMAGE_DIMENSIONS');
    for (let p = 0; p < original.pixels.length; p += 4) {
      requireFixture([0,255].includes(mask.pixels[p]) && mask.pixels[p] === mask.pixels[p+1] && mask.pixels[p] === mask.pixels[p+2] && mask.pixels[p+3] === 255, 'FIXTURE_MASK_NOT_BINARY');
      const differs = !original.pixels.subarray(p,p+4).equals(candidate.pixels.subarray(p,p+4));
      if (differs) { requireFixture(mask.pixels[p] === 255, 'FIXTURE_OUTSIDE_MASK'); changed++; }
    }
  }
  requireFixture(changed > 0 && !bytes('candidate-1').equals(bytes('corrected-master')), 'FIXTURE_CANDIDATES_IDENTICAL');
  const first = document('review-1'); const accepted = document('review-2');
  requireFixture(first.decision === 'request_correction' && first.candidate.sha256 === records.get('creative:candidate-1').sha256 && accepted.decision === 'accept' && accepted.candidate.sha256 === records.get('creative:corrected-master').sha256 && accepted.candidate.sha256 !== first.candidate.sha256, 'FIXTURE_REVIEW_BINDING');
  const selection = document('footage-selection'); const board = document('shot-board');
  const source = records.get(selection.source.artifact_id);
  requireFixture(source && source.sha256 === selection.source.sha256 && selection.selected_range.start_ms < selection.selected_range.end_ms && selection.selected_range.start_ms >= 0 && selection.selected_range.end_ms <= source.duration_ms, 'FIXTURE_MEDIA_RANGE');
  requireFixture(selection.permitted_ranges.some(r => r.start_ms <= selection.selected_range.start_ms && r.end_ms >= selection.selected_range.end_ms), 'FIXTURE_MEDIA_RANGE');
  requireFixture(selection.take_ids.every(id => board.shots.some(s => s.take_id === id && s.start_ms <= selection.selected_range.start_ms && s.end_ms >= selection.selected_range.end_ms)), 'FIXTURE_TAKE_BINDING');
  requireFixture(records.get('creative:teaser').duration_ms === selection.selected_range.end_ms - selection.selected_range.start_ms, 'FIXTURE_TEASER_DURATION');
  const teaser=records.get('creative:teaser'); const derivation=teaser.derivation;
  const exactRef=r=>{const value=records.get(r?.artifact_id);return value && value.sha256===r.sha256 && value.revision===r.revision;};
  requireFixture(derivation?.operation==='trim-decoded-video' && exactRef(derivation.source) && exactRef(derivation.selection)
    && derivation.source.artifact_id===selection.source.artifact_id && derivation.selection.artifact_id==='creative:footage-selection'
    && derivation.start_ms===selection.selected_range.start_ms && derivation.end_ms===selection.selected_range.end_ms
    && derivation.pixel_format==='yuv420p' && derivation.decoded_bytes===teaser.width*teaser.height*3/2*teaser.frame_rate*teaser.duration_ms/1000
    && /^sha256:[0-9a-f]{64}$/.test(derivation.decoded_source_slice_sha256) && derivation.decoded_source_slice_sha256===derivation.decoded_output_sha256, 'FIXTURE_TEASER_DERIVATION');
  requireFixture(board.shots.every(s => s.edit_reason) && board.shots.some(s => s.id === board.test_cut.before_shot && s.end_ms === board.test_cut.at_ms) && board.shots.some(s => s.id === board.test_cut.after_shot && s.start_ms === board.test_cut.at_ms), 'FIXTURE_SHOT_BOARD');
  const accounting = document('accounting');
  requireFixture(accounting.unit === 'fixture-credit' && accounting.scale === 0 && accounting.production_value === false && accounting.settlement === 'unsettled', 'FIXTURE_ACCOUNTING');
  requireFixture(accounting.obligations.every(o=>/^(0|[1-9][0-9]{0,77})$/.test(o.accrued_atomic) && o.settled_atomic==='0'), 'FIXTURE_ACCOUNTING');
  const sum = accounting.obligations.reduce((n,o) => n + BigInt(o.accrued_atomic), 0n);
  requireFixture(sum + BigInt(accounting.remaining_budget_atomic) === BigInt(accounting.opening_budget_atomic) && accounting.obligations.every(o=>o.settled_atomic === '0'), 'FIXTURE_ACCOUNTING');
  const brief=document('brief');
  requireFixture(accounting.opening_budget_atomic===brief.budget.atomic && accounting.unit===brief.budget.unit && accounting.scale===brief.budget.scale, 'FIXTURE_BUDGET');
  const release = document('method-release'); const evaluation = document('evaluation');
  requireFixture(release.inherited_authority.length === 0 && !release.live_source_access_required && evaluation.source_live_access === 'severed' && evaluation.inherited_authority.length === 0, 'FIXTURE_METHOD_AUTHORITY');
  requireFixture(release.algorithm==='binary-mask-frozen-patch-v1' && Array.isArray(release.objects) && release.objects.length===2
    && isDeepStrictEqual(release.objects.map(o=>o.role).sort(),['mask','patch']) && release.objects.every(o=>exactRef(o) && records.get(o.artifact_id).media_type==='image/png'), 'FIXTURE_METHOD_BUNDLE');
  requireFixture(exactRef(evaluation.method) && evaluation.method.artifact_id==='creative:method-release' && exactRef(evaluation.input) && exactRef(evaluation.expected_output), 'FIXTURE_METHOD_EVALUATION_REFERENCE');
  // Resolve algorithm inputs exclusively from the frozen bundle and declared evaluation.
  const maskObject=release.objects.find(o=>o.role==='mask'); const patchObject=release.objects.find(o=>o.role==='patch');
  const result = applyFrozenPatch(loaded.get(evaluation.input.artifact_id), loaded.get(maskObject.artifact_id), loaded.get(patchObject.artifact_id));
  requireFixture(sha(result) === evaluation.expected_output.sha256, 'FIXTURE_METHOD_EVALUATION');
  const receipt=readJson(resolve(root,'media-verification.json'));
  requireFixture(receipt.corpus_sha256===sha(corpusBytes) && receipt.decode.files.every(f=>records.get(corpus.artifacts.find(a=>a.path===f.path)?.artifact_id)?.sha256===f.sha256 && f.exit_code===0)
    && receipt.derivation?.source_sha256===source.sha256 && receipt.derivation.output_sha256===teaser.sha256
    && receipt.derivation.selection_sha256===records.get('creative:footage-selection').sha256
    && receipt.derivation.start_ms===derivation.start_ms && receipt.derivation.end_ms===derivation.end_ms
    && receipt.derivation.decoded_source_slice_sha256===derivation.decoded_source_slice_sha256 && receipt.derivation.decoded_output_sha256===derivation.decoded_output_sha256
    && receipt.derivation.equal===true,'FIXTURE_MEDIA_RECEIPT');
  return { corpus, corpus_sha256: sha(corpusBytes), artifact_count: records.size, artifact_bytes: [...loaded.values()].reduce((n,b)=>n+b.length,0), changed_pixels_checked: changed, method_evaluation: { mode: 'fixture', source_live_access: 'severed', output_sha256: sha(result), passed: true } };
}

export function runScenario(pack, cursor = pack.events.length) {
  requireFixture(Number.isSafeInteger(cursor) && cursor >= 0 && cursor <= pack.events.length, 'FIXTURE_CURSOR');
  const state = applyEvents(applySnapshot(null, pack.snapshot), pack.events.slice(0,cursor));
  return { state, projection: selectWorld(state) };
}

export function checkScenario(pack, { root = DEFAULT_ROOT, checkAuthoring = true } = {}) {
  requireFixture(pack.schema_version === 'creative-scenario/1' && pack.mode === 'fixture' && VARIANTS.includes(pack.variant), 'FIXTURE_SCENARIO_SCHEMA');
  if (checkAuthoring) requireFixture(isDeepStrictEqual(pack, buildScenario(pack.variant, { root })), 'FIXTURE_AUTHORED_DRIFT');
  requireFixture(pack.corpus_sha256 === sha(readFileSync(resolve(root,'corpus.json'))), 'FIXTURE_CORPUS_PIN');
  requireFixture(pack.trace.length === pack.events.length && pack.trace.every((t,i)=>t.event_id===pack.events[i].event_id && t.sequence===pack.events[i].sequence && t.occurred_at===pack.events[i].occurred_at && t.recorded_at===pack.events[i].recorded_at), 'FIXTURE_TRACE');
  const reviewDocuments=new Map(['review-1','review-2','final-review'].map(name=>{const d=readJson(resolve(root,`artifacts/${name}.json`));return[d.decision_id,d];}));
  const endpointPairs={
    commission:['room','creative:room:commissioner','room','creative:room:splice'],
    'restoration-request':['room','creative:room:splice','room','creative:room:grain'],
    'restoration-return':['room','creative:room:grain','room','creative:room:splice'],
    'clips-offer':['room','creative:room:splice','room','creative:room:clips'],
    'restoration-dependency':['job','creative:original:commission','job','creative:original:restoration'],
    'coverage-dependency':['job','creative:original:commission','job','creative:original:coverage-audit'],
    'method-release':['artifact','creative:restoration-contribution','method_release','creative:method:restoration:v1'],
    'method-import':['method_release','creative:method:restoration:v1','room','creative:room:method-destination'],
  };
  let state = applySnapshot(null, pack.snapshot); const prefixes = [selectWorld(state)];
  let parallel = false; let correction = false; let freshReview = false;
  for (const event of pack.events) {
    state = applyEvents(state,[event]);
    const view = selectWorld(state); prefixes.push(view);
    requireFixture(view.mode === 'fixture', 'FIXTURE_MODE_LOST');
    const entities = view.entities; const byId = new Map(entities.map(e=>[e.ref.id,e]));
    requireFixture(byId.size===entities.length,'FIXTURE_AMBIGUOUS_IDENTITY');
    const jobs = entities.filter(e=>e.ref.kind==='job');
    const budget=byId.get('creative:account:cost').payload.budget_atomic;
    const currentObligations=entities.filter(e=>e.ref.kind==='obligation');
    requireFixture(currentObligations.every(e=>e.payload.unit==='fixture-credit' && e.payload.scale===0 && /^(0|[1-9][0-9]{0,77})$/.test(e.payload.atomic)), 'FIXTURE_ACCOUNTING');
    requireFixture(/^(0|[1-9][0-9]{0,77})$/.test(budget) && currentObligations.reduce((n,e)=>n+BigInt(e.payload.atomic),0n)<=BigInt(budget), 'FIXTURE_BUDGET');
    for (const item of jobs) {
      const p=item.payload;
      requireFixture(['commission','restoration','coverage-audit','clips'].some(id=>item.ref.id===`creative:original:${id}`), 'FIXTURE_UNDECLARED_ORIGINAL');
      requireFixture(p.original_id===item.ref.id && (!p.recovery_original_id || p.recovery_original_id===p.original_id), 'FIXTURE_ORIGINAL_CHANGED');
      requireFixture(p.budget_atomic===budget && p.unit==='fixture-credit' && p.scale===0, 'FIXTURE_BUDGET');
      requireFixture(p.attempt>=0 && p.attempt<=p.max_attempts && p.max_attempts===2 && p.review_cycle>=0 && p.review_cycle<=p.max_review_cycles && p.max_review_cycles===2, 'FIXTURE_LOOP_BOUND');
      requireFixture(Date.parse(event.occurred_at)<=Date.parse(p.deadline), 'FIXTURE_DEADLINE');
      requireFixture(p.payment_status!=='settled', 'FIXTURE_SETTLEMENT_INVENTED');
      if (p.retry_kind) requireFixture(p.retry_kind==='lookup_original' && p.recovery_launches===0, 'FIXTURE_RECOVERY_RELAUNCH');
      if(p.candidate_id){const candidate=byId.get(p.candidate_id);requireFixture(candidate?.ref.kind==='artifact' && candidate.payload.sha256===p.candidate_digest && candidate.payload.revision===p.candidate_revision,'FIXTURE_CANDIDATE_BINDING');}
      if (p.human_review==='accepted') {
        requireFixture(typeof p.selected_review_id==='string', 'FIXTURE_REVIEW_INHERITANCE');
        const review=byId.get(p.selected_review_id);
        requireFixture(review?.ref.kind==='review' && review.payload.decision==='accept' && review.payload.candidate.sha256===p.accepted_digest && review.payload.candidate.sha256===p.candidate_digest && review.payload.candidate.artifact_id===p.candidate_id && review.payload.candidate.revision===p.candidate_revision, 'FIXTURE_REVIEW_INHERITANCE');
      }
      if (p.human_review==='pending' && p.candidate_id==='creative:corrected-master') { requireFixture(p.selected_review_id===null, 'FIXTURE_REVIEW_INHERITANCE'); freshReview=true; }
      if (p.human_review==='correction_requested') correction=true;
    }
    const restoration=byId.get('creative:original:restoration'); const audit=byId.get('creative:original:coverage-audit');
    if (restoration?.payload.handling_status==='running' && audit?.payload.handling_status==='running') parallel=true;
    for (const review of entities.filter(e=>e.ref.kind==='review')) {
      requireFixture(isDeepStrictEqual(review.payload,reviewDocuments.get(review.ref.id)),'FIXTURE_REVIEW_DOCUMENT');
      const candidate=byId.get(review.payload.candidate.artifact_id);
      requireFixture(candidate?.payload.sha256===review.payload.candidate.sha256 && candidate.payload.revision===review.payload.candidate.revision, 'FIXTURE_REVIEW_BINDING');
      const participant=byId.get(review.payload.actor_id);
      requireFixture(participant?.ref.kind==='participant' && participant.payload.participant_kind==='human' && ['reviewer','commissioner'].includes(participant.payload.assigned_role)
        && review.links.some(l=>l.role==='participant' && l.target.source_id===participant.ref.source_id && l.target.id===participant.ref.id), 'FIXTURE_REVIEW_ACTOR');
    }
    for (const item of entities) requireFixture(item.axes.action_authority!=='external_review' && !(item.payload.inherited_authority?.length), 'FIXTURE_METHOD_AUTHORITY');
    for(const edge of view.edges){const pair=endpointPairs[edge.ref.id.replace(/^creative:edge:/,'')];requireFixture(pair && isDeepStrictEqual([edge.source.kind,edge.source.id,edge.target.kind,edge.target.id],pair) && edge.source.source_id==='creative-fixture-v1' && edge.target.source_id==='creative-fixture-v1','FIXTURE_CAUSAL_ENDPOINT');}
    const originals={commission:'commission','restoration-request':'restoration','restoration-return':'restoration','clips-offer':'clips'};
    for (const edge of view.edges.filter(e=>e.ref.kind==='observed_exchange')) requireFixture(edge.semantics.execution_original.status==='known' && edge.semantics.execution_original.id===`creative:original:${originals[edge.ref.id.replace(/^creative:edge:/,'')]}` && jobs.some(j=>j.ref.id===edge.semantics.execution_original.id), 'FIXTURE_EXCHANGE_ORIGINAL');
  }
  const final=selectWorld(state); const entities=final.entities; const byId=new Map(entities.map(e=>[e.ref.id,e])); const expected=pack.expected;
  requireFixture(entities.filter(e=>e.ref.kind==='room').length===expected.places && expected.places===5, 'FIXTURE_PLACE_CENSUS');
  requireFixture(byId.get('creative:original:restoration')?.payload.status===expected.restoration_status, 'FIXTURE_TERMINAL_STATE');
  requireFixture((byId.get('creative:room:method-destination').payload.method_import_status==='imported')===expected.method_imported, 'FIXTURE_METHOD_STATE');
  requireFixture((byId.get('creative:original:commission')?.payload.final_artifact_id ?? null)===expected.final_output, 'FIXTURE_FINAL_OUTPUT');
  const obligations=entities.filter(e=>e.ref.kind==='obligation');
  requireFixture(obligations.reduce((n,o)=>n+BigInt(o.payload.atomic),0n)===BigInt(expected.retained_obligation_atomic) && obligations.every(o=>o.payload.settlement==='unsettled'), 'FIXTURE_OBLIGATION_STATE');
  if (expected.completed_journey) {
    requireFixture(parallel && correction && freshReview, 'FIXTURE_JOURNEY_MISSING');
    const contribution=byId.get('creative:restoration-contribution'); const integrated=byId.get('creative:shot-board');
    requireFixture(contribution && integrated && contribution.ref.id!==integrated.ref.id && integrated.links.some(l=>l.target.id===contribution.ref.id), 'FIXTURE_CONTRIBUTION_IDENTITY');
    requireFixture(byId.get('creative:original:clips')?.payload.status==='accepted' && byId.get('creative:original:clips')?.payload.payment_status==='unsettled', 'FIXTURE_ACCEPTANCE_PAYMENT');
  } else {
    requireFixture(!byId.has('creative:teaser') && !byId.has('creative:method:restoration:v1') && final.edges.every(e=>e.ref.kind!=='method_lineage'), 'FIXTURE_FABRICATED_SUCCESS');
  }
  if (pack.variant==='lost-response') requireFixture(pack.events.some(e=>e.occurred_at<pack.events[e.sequence-2]?.occurred_at), 'FIXTURE_LATE_OBSERVATION');
  // Every cursor reproduces its original projection, and a serialized restart resumes it.
  for (let cursor=0; cursor<=pack.events.length; cursor++) {
    const replay=runScenario(pack,cursor);
    requireFixture(isDeepStrictEqual(replay.projection,prefixes[cursor]), 'FIXTURE_REPLAY_DRIFT');
    const resumed=applyEvents(applySnapshot(null,JSON.parse(serializeSnapshot(replay.state))),pack.events.slice(cursor));
    requireFixture(isDeepStrictEqual(selectWorld(resumed),final), 'FIXTURE_RESTART_DRIFT');
  }
  requireFixture(isDeepStrictEqual(runScenario(pack).projection,final), 'FIXTURE_BATCH_DRIFT');
  return { variant:pack.variant, mode:'fixture', events:pack.events.length, entities:final.entities.length, edges:final.edges.length, projection_sha256:sha(stableStringify(final)), replay_cursors:prefixes.length, expected, final };
}

export function checkCreativeFixture({ root = DEFAULT_ROOT, checkExpectations = true } = {}) {
  const corpus=checkCorpus(root);
  const pack=readJson(resolve(root,'scenarios.json'));
  requireFixture(pack.schema_version==='creative-pack/1' && pack.mode==='fixture' && isDeepStrictEqual(pack.scenarios.map(s=>s.variant),VARIANTS), 'FIXTURE_VARIANTS');
  const results=pack.scenarios.map(s=>checkScenario(s,{root}));
  const compact=results.map(({final,...r})=>r);
  if (checkExpectations) requireFixture(isDeepStrictEqual(readJson(resolve(root,'expected-projections.json')),compact), 'FIXTURE_EXPECTED_PROJECTION');
  return { mode:'fixture', passed:true, scenarios:compact, artifact_count:corpus.artifact_count, artifact_bytes:corpus.artifact_bytes, method_evaluation:corpus.method_evaluation };
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const scenarioIndex=process.argv.indexOf('--scenario'); const cursorIndex=process.argv.indexOf('--cursor');
  if (scenarioIndex>=0) {
    const pack=readJson(resolve(DEFAULT_ROOT,'scenarios.json')).scenarios.find(p=>p.variant===process.argv[scenarioIndex+1]);
    requireFixture(pack,'FIXTURE_VARIANT_UNKNOWN');
    const cursor=cursorIndex<0?pack.events.length:Number(process.argv[cursorIndex+1]);
    const {projection}=runScenario(pack,cursor);
    process.stdout.write(`${JSON.stringify({mode:'fixture',variant:pack.variant,cursor,projection},null,2)}\n`);
  } else {
    const result=checkCreativeFixture({checkExpectations:!process.argv.includes('--write-expectations')});
    if (process.argv.includes('--write-expectations')) writeFileSync(resolve(DEFAULT_ROOT,'expected-projections.json'),`${JSON.stringify(result.scenarios,null,2)}\n`);
    process.stdout.write(`${JSON.stringify(result,null,2)}\n`);
  }
}
