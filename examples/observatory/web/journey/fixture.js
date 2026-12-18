// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { freezeJson, refKey, stableStringify } from '../contracts/world-contract.js';
import { applySnapshot, applyEvents } from '../contracts/world-state.js';
import { selectWorld } from '../contracts/world-selectors.js';
import { FIXTURE_PINS } from '../fixtures/creative-work-v1/pins.js';

const BASE = new URL('../fixtures/creative-work-v1/', import.meta.url);
const SOURCE = 'creative-fixture-v1';
const trustedBundles = new WeakSet();
const trustedSessions = new WeakSet();
const LIMITS = Object.freeze({ data: 2 * 1024 * 1024, artifact: 256 * 1024, text: 64 * 1024 });
const TYPES = new Set(['image/png', 'video/webm', 'application/json', 'text/vtt']);

/** Bounded failure codes deliberately contain no source locator or response body. */
export class JourneyError extends Error {
  constructor(code) { super(code); this.name = 'JourneyError'; this.code = code; }
}
export function requireJourney(condition, code) { if (!condition) throw new JourneyError(code); }
function aborted(signal) { requireJourney(!signal?.aborted, 'JOURNEY_ABORTED'); }
export async function sha256Bytes(bytes) {
  requireJourney(globalThis.crypto?.subtle && bytes instanceof Uint8Array, 'JOURNEY_CRYPTO');
  let digest;
  try { digest = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)); }
  catch { throw new JourneyError('JOURNEY_CRYPTO'); }
  return `sha256:${Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

/** Internal fixed allowlist reader shared by data loading and media previews. */
export async function readPinnedFixtureFile(pin, { fetchImpl = globalThis.fetch, signal, maxBytes = LIMITS.artifact } = {}) {
  aborted(signal);
  requireJourney(pin && FIXTURE_PINS.files[pin.path] === pin, 'JOURNEY_PATH');
  requireJourney(Number.isSafeInteger(pin.bytes) && pin.bytes > 0 && pin.bytes <= maxBytes && maxBytes <= LIMITS.data, 'JOURNEY_SIZE');
  requireJourney(TYPES.has(pin.media_type) && typeof fetchImpl === 'function', 'JOURNEY_TYPE');
  const url = new URL(pin.path, BASE);
  requireJourney(url.origin === BASE.origin && url.href.startsWith(BASE.href) && !url.search && !url.hash, 'JOURNEY_PATH');
  let response;
  try {
    response = await fetchImpl(url.href, { signal, redirect: 'error', credentials: 'omit', cache: 'no-store', mode: 'same-origin' });
  } catch { throw new JourneyError(signal?.aborted ? 'JOURNEY_ABORTED' : 'JOURNEY_FETCH'); }
  try {
    aborted(signal);
    requireJourney(response?.ok && response.status === 200, 'JOURNEY_RESPONSE');
    requireJourney(!response.redirected && response.url === url.href && !['opaque', 'opaqueredirect'].includes(response.type), 'JOURNEY_REDIRECT');
    const type = response.headers?.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    requireJourney(type === pin.media_type, 'JOURNEY_TYPE');
    const declared = response.headers.get('content-length');
    requireJourney(declared === null || (/^(0|[1-9][0-9]*)$/.test(declared) && Number(declared) === pin.bytes), 'JOURNEY_SIZE');
    requireJourney(response.body && typeof response.body.getReader === 'function', 'JOURNEY_BODY');
  } catch (error) {
    await response?.body?.cancel?.().catch(() => {});
    throw error instanceof JourneyError ? error : new JourneyError('JOURNEY_RESPONSE');
  }
  const reader = response.body.getReader();
  // One fixed allocation prevents tiny chunks or large backing buffers growing memory.
  const bytes = new Uint8Array(pin.bytes); let size = 0; let chunks = 0;
  const cancelOnAbort = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancelOnAbort, { once: true });
  try {
    while (true) {
      aborted(signal);
      const { done, value } = await reader.read();
      aborted(signal);
      if (done) break;
      requireJourney(value instanceof Uint8Array, 'JOURNEY_BODY');
      requireJourney(++chunks <= 16384, 'JOURNEY_BODY');
      const previousSize = size;
      size += value.byteLength;
      requireJourney(size <= pin.bytes && size <= maxBytes, 'JOURNEY_SIZE');
      bytes.set(value, previousSize);
    }
    requireJourney(size === pin.bytes, 'JOURNEY_SIZE');
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error instanceof JourneyError ? error : new JourneyError(signal?.aborted ? 'JOURNEY_ABORTED' : 'JOURNEY_BODY');
  } finally { signal?.removeEventListener('abort', cancelOnAbort); reader.releaseLock(); }
  requireJourney(await sha256Bytes(bytes) === pin.sha256, 'JOURNEY_DIGEST');
  aborted(signal);
  return bytes;
}

function decodeJson(bytes) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new JourneyError('JOURNEY_JSON'); }
}

/** Load only the two immutable fixture documents; media remains on demand. */
export async function loadFixture({ fetchImpl = globalThis.fetch, signal } = {}) {
  const [packBytes, corpusBytes] = await Promise.all([
    readPinnedFixtureFile(FIXTURE_PINS.files['scenarios.json'], { fetchImpl, signal, maxBytes: LIMITS.data }),
    readPinnedFixtureFile(FIXTURE_PINS.files['corpus.json'], { fetchImpl, signal, maxBytes: LIMITS.data }),
  ]);
  aborted(signal);
  const pack = decodeJson(packBytes); const corpus = decodeJson(corpusBytes);
  requireJourney(pack.schema_version === 'creative-pack/1' && pack.mode === 'fixture' && corpus.schema_version === 'creative-corpus/1'
    && corpus.mode === 'fixture' && corpus.license === 'Apache-2.0', 'JOURNEY_SCHEMA');
  requireJourney(pack.scenarios.length === FIXTURE_PINS.variants.length && corpus.artifacts.length === 19, 'JOURNEY_INVENTORY');
  for (const record of corpus.artifacts) {
    const pin = FIXTURE_PINS.files[record.path];
    requireJourney(pin && pin.artifact_id === record.artifact_id && pin.revision === record.revision
      && pin.sha256 === record.sha256 && pin.bytes === record.bytes && pin.media_type === record.media_type, 'JOURNEY_ARTIFACT_BINDING');
  }
  try {
    for (let index = 0; index < pack.scenarios.length; index++) {
      const scenario = pack.scenarios[index]; const expected = FIXTURE_PINS.variants[index];
      requireJourney(scenario.schema_version === 'creative-scenario/1' && scenario.mode === 'fixture' && scenario.variant === expected.variant
        && scenario.events.length === expected.event_count && scenario.trace.length === scenario.events.length
        && scenario.corpus_sha256 === FIXTURE_PINS.files['corpus.json'].sha256, 'JOURNEY_SCENARIO');
      scenario.trace.forEach((entry, i) => requireJourney(entry.event_id === scenario.events[i].event_id
        && entry.sequence === i + 1 && entry.occurred_at === scenario.events[i].occurred_at
        && entry.recorded_at === scenario.events[i].recorded_at, 'JOURNEY_TRACE'));
      const final = applyEvents(applySnapshot(null, scenario.snapshot), scenario.events);
      requireJourney(final.snapshot.mode === 'fixture', 'JOURNEY_MODE');
    }
  } catch (error) { throw error instanceof JourneyError ? error : new JourneyError('JOURNEY_CONTRACT'); }
  const bundle = freezeJson({ mode: 'fixture', corpus, scenarios: pack.scenarios, pins: FIXTURE_PINS });
  trustedBundles.add(bundle);
  return bundle;
}

/** Each cursor is a fresh isolated replay, never a rewind of an active store. */
export function createFixtureSession(bundle, variant = 'success', cursor = 0) {
  requireJourney(trustedBundles.has(bundle), 'JOURNEY_BUNDLE');
  const scenario = bundle.scenarios.find(candidate => candidate.variant === variant);
  requireJourney(scenario, 'JOURNEY_VARIANT');
  requireJourney(Number.isInteger(cursor) && cursor >= 0 && cursor <= scenario.events.length, 'JOURNEY_CURSOR');
  let worldState;
  try { worldState = applyEvents(applySnapshot(null, scenario.snapshot), scenario.events.slice(0, cursor)); }
  catch { throw new JourneyError('JOURNEY_CONTRACT'); }
  const session = freezeJson({ bundle, scenario, worldState, view: selectWorld(worldState), cursor,
    eventCount: scenario.events.length, trace: scenario.trace.slice(0, cursor), currentObservation: scenario.trace[cursor - 1] ?? null });
  trustedSessions.add(session);
  return session;
}

const sameRef = (a, b) => a && b && refKey(a) === refKey(b);
const hasLink = (entity, role, ref) => entity.links.some(link => link.role === role && sameRef(link.target, ref));
const sourceRef = (kind, id) => ({ source_id: SOURCE, kind, id });

/** Related records retain original refs; workflow stages are definitions, not progress. */
export function selectRoomDetail(session, roomId) {
  requireJourney(trustedSessions.has(session), 'JOURNEY_SESSION');
  const entities = session.view.entities;
  const byKey = new Map(entities.map(entity => [refKey(entity.ref), entity]));
  const room = byKey.get(refKey(sourceRef('room', roomId))) ?? null;
  const empty = { room, jobs: [], workflows: [], stages: [], artifacts: [], reviews: [], obligations: [] };
  if (!room) return freezeJson(empty);
  const jobs = entities.filter(entity => entity.ref.kind === 'job' && hasLink(entity, 'room', room.ref));
  const blueprint = room.links.find(link => link.role === 'blueprint')?.target;
  const workflows = entities.filter(entity => entity.ref.kind === 'workflow' &&
    ((blueprint && hasLink(entity, 'blueprint', blueprint)) || jobs.some(job => hasLink(job, 'workflow', entity.ref))));
  const stages = workflows.flatMap(workflow => workflow.payload.ordered_stage_ids.map(id => {
    const stage = byKey.get(refKey({ ...workflow.ref, kind: 'workflow_stage', id }));
    requireJourney(stage && hasLink(stage, 'workflow', workflow.ref), 'JOURNEY_STAGE');
    return stage;
  }));
  const jobKeys = new Set(jobs.map(job => refKey(job.ref)));
  const relatedJobs = new Map(jobs.map(job => [refKey(job.ref), job]));
  for (const edge of session.view.edges) {
    if (edge.ref.kind !== 'observed_exchange' || !(sameRef(edge.source, room.ref) || sameRef(edge.target, room.ref))) continue;
    const original = edge.semantics.execution_original;
    if (original?.status !== 'known') continue;
    const job = byKey.get(refKey({ source_id: edge.ref.source_id, kind: 'job', id: original.id }));
    if (job) relatedJobs.set(refKey(job.ref), job);
  }
  const artifactKeys = new Set();
  const addArtifact = ref => { const record = byKey.get(refKey(ref)); if (record?.ref.kind === 'artifact') artifactKeys.add(refKey(record.ref)); };
  for (const job of relatedJobs.values()) {
    for (const link of job.links) if (link.target.kind === 'artifact') addArtifact(link.target);
    for (const field of ['artifact_id', 'candidate_id', 'contribution_id', 'integrated_artifact_id', 'board_artifact_id', 'final_artifact_id', 'source_artifact_id']) {
      if (typeof job.payload[field] === 'string') addArtifact({ source_id: job.ref.source_id, kind: 'artifact', id: job.payload[field] });
    }
    for (const id of job.payload.contribution_ids ?? []) addArtifact({ source_id: job.ref.source_id, kind: 'artifact', id });
  }
  for (const edge of session.view.edges) {
    if (edge.ref.kind !== 'method_lineage' || !sameRef(edge.target, room.ref)) continue;
    const method = byKey.get(refKey(edge.source));
    if (method?.ref.kind !== 'method_release') continue;
    for (const link of method.links) if (link.target.kind === 'artifact') addArtifact(link.target);
    // Evaluation is a visible artifact explicitly derived from the released object.
    const releaseObjects = method.links.filter(link => link.role === 'artifact').map(link => link.target);
    for (const artifact of entities) if (artifact.ref.kind === 'artifact' && releaseObjects.some(ref => hasLink(artifact, 'derived_from', ref))) addArtifact(artifact.ref);
  }
  // Walk only declared ancestors. Future outputs and unrelated descendants are excluded.
  const queue = [...artifactKeys];
  for (let index = 0; index < queue.length; index++) {
    for (const link of byKey.get(queue[index]).links) {
      if (link.role !== 'derived_from' || link.target.kind !== 'artifact') continue;
      const key = refKey(link.target);
      if (byKey.has(key) && !artifactKeys.has(key)) { artifactKeys.add(key); queue.push(key); }
    }
  }
  const artifacts = entities.filter(entity => entity.ref.kind === 'artifact' && artifactKeys.has(refKey(entity.ref)));
  const reviews = entities.filter(entity => entity.ref.kind === 'review' && entity.links.some(link => link.role === 'artifact' && artifactKeys.has(refKey(link.target))));
  const obligations = entities.filter(entity => entity.ref.kind === 'obligation' && entity.links.some(link => link.role === 'dependency' && jobKeys.has(refKey(link.target))));
  return freezeJson({ room, jobs, workflows, stages, artifacts, reviews, obligations });
}

/** Internal policy gate: only an artifact in this exact cursor's view can be read. */
export function previewDescriptor(session, artifactId) {
  requireJourney(session && trustedBundles.has(session.bundle), 'JOURNEY_SESSION');
  requireJourney(typeof artifactId === 'string' && artifactId.length <= 128, 'JOURNEY_ARTIFACT');
  const entity = session.view?.entities?.find(candidate => sameRef(candidate.ref, sourceRef('artifact', artifactId)));
  requireJourney(entity && entity.availability === 'available', 'JOURNEY_UNAVAILABLE');
  const record = session.bundle.corpus.artifacts.find(candidate => candidate.artifact_id === artifactId);
  requireJourney(record && entity.evidence.class === 'synthetic' && entity.payload.mode === 'fixture' && session.view.mode === 'fixture', 'JOURNEY_MODE');
  requireJourney(entity.payload.permitted_transformations?.includes('inspect') && record.permitted_transformations.includes('inspect'), 'JOURNEY_RIGHTS');
  const { mode, ...payload } = entity.payload;
  requireJourney(payload.artifact_id === entity.ref.id && stableStringify(payload) === stableStringify(record), 'JOURNEY_ARTIFACT_BINDING');
  const pin = FIXTURE_PINS.files[record.path];
  requireJourney(pin && pin.artifact_id === artifactId && pin.revision === record.revision && pin.sha256 === record.sha256
    && pin.bytes === record.bytes && pin.media_type === record.media_type, 'JOURNEY_ARTIFACT_BINDING');
  requireJourney(trustedSessions.has(session), 'JOURNEY_SESSION');
  return { entity, record, pin };
}
