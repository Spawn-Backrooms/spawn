// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { sha256Text } from '../contracts/sha256.js';
import { loadAtlas } from '../journey/atlas.js';

const hash = value => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,160}$/.test(value);
const positive = value => Number.isSafeInteger(value) && value > 0;
const unavailable = () => ({ status: 'unavailable', rooms: [], connections: [] });
const retained = new Set(['retained_reviewed_text', 'retained_reviewed_video_reference']);

function requireFact(condition) {
  if (!condition) throw new Error('Observation unavailable');
}

function unique(rows, key) {
  requireFact(Array.isArray(rows));
  const result = new Map();
  for (const row of rows) {
    const id = key(row);
    requireFact(!result.has(id));
    result.set(id, row);
  }
  return result;
}

// Read small, non-cacheable JSON envelopes. Ignore server error bodies, session
// metadata beyond project scope, and private values that are unnecessary for display.
async function readEnvelope(url, signal, limit) {
  const response = await fetch(url, {
    method: 'GET', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
    redirect: 'error', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' }, signal,
  });
  requireFact(response.status === 200 && !response.redirected &&
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json');
  const length = response.headers.get('content-length');
  requireFact(length === null || (/^\d+$/.test(length) && Number(length) <= limit));
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let body = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error('Observation unavailable');
      }
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  signal.throwIfAborted();
  return JSON.parse(body + decoder.decode()).data;
}

function projectCensus(census, atlas) {
  requireFact(census?.schema === 'spawn.owner-bull-census.v1' &&
    census.scope === 'owner_project_ordinary_rooms_only' && census.complete === true &&
    census.scope_complete === true && census.scope_error === null && census.invalid_retained_rooms === 0 &&
    census.guarded_rooms_included === false && census.global_census === false &&
    census.qualification_authority === false && census.current_chain_verified === false &&
    census.media_bytes_reverified === false);

  const source = unique(census.rooms, row => row.id);
  requireFact(source.size === atlas.rooms.length);
  const originRooms = new Map();
  const materializations = new Set();
  const directions = new Map();
  const nativeTargets = new Map(atlas.native_targets.map(row => [row.id, row.room_id]));

  for (const definition of atlas.rooms) {
    const room = source.get(definition.id);
    requireFact(room && room.definition_hash === definition.definition_hash && Array.isArray(room.instances));
    for (const instance of room.instances) {
      requireFact(identifier(instance.room_id) && positive(instance.room_revision) &&
        !materializations.has(instance.room_id));
      materializations.add(instance.room_id);
    }
    for (const edge of definition.exchanges) {
      directions.set(definition.id + '/' + edge.target, edge.request);
    }
    if (room.instances.length === 0) {
      requireFact(room.status === 'no_authorized_materialization');
      continue;
    }
    requireFact(room.status === 'observed');
    // Multiple private instances share one displayed shell. Their work cannot
    // be attributed to a single physical room without a separate binding.
    if (room.instances.length !== 1) continue;
    const [instance] = room.instances;
    if (instance.definition_status !== 'current' || instance.readiness !== 'ready' ||
        instance.peer_report_status !== 'complete') continue;
    const stages = unique(room.stages, row => row.id);
    requireFact(stages.size === definition.stages.length);
    const checkpoints = new Set();
    for (const expected of definition.stages) {
      const row = stages.get(expected.id);
      requireFact(row && row.status === 'observed' && row.contributor === expected.contributor &&
        row.evidence === expected.evidence && Array.isArray(row.observations) && row.observations.length === 1);
      const [observation] = row.observations;
      requireFact(observation.stage_id === expected.id && observation.room_id === instance.room_id &&
        observation.room_revision === instance.room_revision);
      if (observation.disposition === 'checkpoint_current') {
        requireFact(hash(observation.checkpoint_hash) && hash(observation.artifact_hash) &&
          positive(observation.artifact_revision));
        checkpoints.add(expected.id);
      }
    }
    originRooms.set(definition.id, { instance, checkpoints, reviewedReturnCount: 0 });
  }

  const seen = new Set();
  const wireDirections = unique(census.directions, row => row.from + '/' + row.to);
  requireFact(wireDirections.size === directions.size);
  for (const [pair, request] of directions) {
    const row = wireDirections.get(pair);
    requireFact(row && row.request_hash === 'sha256:' + sha256Text(request) &&
      row.recipient_status === 'unresolved_live_service_qualification' &&
      row.target_kind === (nativeTargets.has(row.to) ? 'native' : 'blueprint') &&
      row.native_directory_room_id === nativeTargets.get(row.to) && Array.isArray(row.reports));
    const origin = originRooms.get(row.from);
    if (!origin) continue;
    requireFact(row.status === 'observed' && row.reports.length === 1);
    const [report] = row.reports;
    requireFact(report.room_id === origin.instance.room_id &&
      report.room_revision === origin.instance.room_revision && Array.isArray(report.observations));
    if (report.status === 'no_original_observed') {
      requireFact(report.observations.length === 0);
      continue;
    }
    requireFact(report.status === 'observed' && report.observations.length > 0);
    for (const evidence of report.observations) {
      if (!retained.has(evidence.disposition)) continue;
      requireFact(origin.checkpoints.has(evidence.stage_id) && identifier(evidence.child_order_id) &&
        hash(evidence.peer_request_digest) && hash(evidence.receipt_hash) && hash(evidence.order_digest) &&
        hash(evidence.service_revision) && hash(evidence.enrollment_revision) &&
        hash(evidence.artifact_hash) && positive(evidence.artifact_revision) &&
        identifier(evidence.delivery_receipt_id) && identifier(evidence.review_receipt_id) &&
        !seen.has(evidence.receipt_hash));
      seen.add(evidence.receipt_hash);
      origin.reviewedReturnCount++;
    }
  }

  const rooms = [];
  for (const [id, origin] of originRooms) {
    if (origin.checkpoints.size) {
      rooms.push({ id, stages: [...origin.checkpoints].map(id => ({ id, status: 'checkpoint-current' })),
        reviewedReturnCount: origin.reviewedReturnCount });
    }
  }
  // Census v1 confirms retained returns at the source. It does not attest the
  // named destination room. A reviewed return therefore cannot light a pair.
  return { status: 'available', rooms, connections: [] };
}

/** Call only after an explicit authenticated-work request. No polling, storage, or import-time I/O. */
export async function readObservations({ signal } = {}) {
  try {
    if (!signal || typeof signal.throwIfAborted !== 'function') return unavailable();
    signal.throwIfAborted();
    const origin = new URL(globalThis.location.href);
    if (origin.protocol !== 'https:') return unavailable();
    const session = await readEnvelope(new URL('/api/v1/auth/session', origin), signal, 64 * 1024);
    requireFact(session?.authenticated === true && typeof session.project_id === 'string' &&
      /^[A-Za-z0-9_-]{1,160}$/.test(session.project_id));
    const atlas = await loadAtlas({ signal, fetchImpl: (url, options) =>
      fetch(new URL(url.pathname, origin), { ...options, mode: 'same-origin', referrerPolicy: 'no-referrer' }) });
    const endpoint = '/api/v1/projects/' + encodeURIComponent(session.project_id) + '/backrooms/bull-coverage';
    const census = await readEnvelope(new URL(endpoint, origin), signal, 8 * 1024 * 1024);
    return projectCensus(census, atlas);
  } catch {
    if (signal?.aborted) throw new DOMException('Observation request cancelled', 'AbortError');
    return unavailable();
  }
}
