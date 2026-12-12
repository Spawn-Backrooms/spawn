// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// A catalogue projection. Request definitions are not observations or effects.
import { freezeJson } from '../contracts/world-contract.js';
import { sha256Text } from '../contracts/sha256.js';
import { ATLAS_PIN } from '../journey/atlas.js';
import { ATLAS_LAYOUT_VERSION, getAtlasLayout, getAtlasGroups, validateAtlasLayout } from './layout.js';

export const ATLAS_PROJECTION_FORMAT = 'spawn-observatory.atlas-projection/v1';
export const ATLAS_METADATA_OBJECT_PIN = 'ec15d1379c638225330e8c5c0347bff6ea8389a5a20d9fb8ed0e888351f5e9a4';
const ATLAS_OBJECT_PIN = '41848dfee51299c5d17ff00d605aaa20d9d517e5fd14f0ccfc59c1677e1aa9ba';
const fail = code => { throw new Error(`ATLAS_${code}`); };
const clone = value => JSON.parse(JSON.stringify(value));

/** Accept only the already byte-verified atlas's exact source-owned content. */
function verifyAtlas(atlas) {
  let serialized;
  try { serialized = JSON.stringify(atlas); } catch { fail('SOURCE'); }
  if (typeof serialized !== 'string' || serialized.length > 100_000 || sha256Text(serialized) !== ATLAS_OBJECT_PIN) fail('SOURCE');
  return clone(atlas);
}

function metadataIndex(metadata, blueprintIds) {
  if (metadata === null) return null;
  let serialized;
  try { serialized = JSON.stringify(metadata); } catch { fail('METADATA_SOURCE'); }
  if (typeof serialized !== 'string' || serialized.length > 250_000 || sha256Text(serialized) !== ATLAS_METADATA_OBJECT_PIN) fail('METADATA_SOURCE');
  if (!metadata || metadata.format !== 'spawn-observatory.atlas-metadata/v1' || !Array.isArray(metadata.districts) || !Array.isArray(metadata.blueprints)) fail('METADATA');
  if (!metadata.source || typeof metadata.source.url !== 'string' || !/^https:\/\//.test(metadata.source.url) || !/^[a-f0-9]{64}$/.test(metadata.source.sha256)) fail('METADATA_SOURCE');
  const districts = new Map(), topics = new Map(), records = new Map();
  for (const district of metadata.districts) {
    if (!district || typeof district.id !== 'string' || !district.id || typeof district.label !== 'string' || !district.label || districts.has(district.id)) fail('METADATA_DISTRICT');
    districts.set(district.id, clone(district));
  }
  for (const topic of metadata.topics ?? []) {
    if (!topic || typeof topic.id !== 'string' || !topic.id || typeof topic.label !== 'string' || !topic.label || topics.has(topic.id) || !districts.has(topic.districtId)) fail('METADATA_TOPIC');
    topics.set(topic.id, clone(topic));
  }
  for (const record of metadata.blueprints) {
    if (!record || !blueprintIds.has(record.id) || records.has(record.id) || !districts.has(record.districtId)) fail('METADATA_MEMBERSHIP');
    if (record.topicId != null && (!topics.has(record.topicId) || topics.get(record.topicId).districtId !== record.districtId)) fail('METADATA_TOPIC');
    records.set(record.id, clone(record));
  }
  if (records.size !== blueprintIds.size || districts.size !== 10 || topics.size !== 31) fail('METADATA_COVERAGE');
  return { source: clone(metadata.source), districts, topics, records };
}

const unavailable = gapId => ({ status: 'unavailable', gapId });

/** One immutable projection for geometry, list, search, inspector and export. */
export function createAtlasProjection(atlas, metadata = null) {
  const sourceAtlas = verifyAtlas(atlas);
  const blueprintIds = new Set(sourceAtlas.rooms.map(room => room.id));
  const nativeLabels = new Set(sourceAtlas.native_targets.map(room => room.id));
  const nativeRoomIds = new Set(sourceAtlas.native_targets.map(room => room.room_id));
  if (blueprintIds.size !== 100 || nativeLabels.size !== 8 || nativeRoomIds.size !== 8 || [...nativeLabels].some(id => blueprintIds.has(id))) fail('ROSTER');
  const indexed = metadataIndex(metadata, blueprintIds);
  const records = [];
  const source = { id: 'atlas', sha256: ATLAS_PIN, version: sourceAtlas.version };
  const geometry = { status: 'proposed-blueprint-envelope', installed: false, productionAssetBinding: 'unmapped', ownerIssue: 843 };
  for (const [index, record] of sourceAtlas.rooms.entries()) {
    const id = `blueprint:${record.id}`, placement = getAtlasLayout(id);
    if (!placement) fail('LAYOUT_MISSING');
    const membership = indexed?.records.get(record.id), district = membership && indexed.districts.get(membership.districtId), topic = membership?.topicId && indexed.topics.get(membership.topicId);
    if (district && placement.groupId !== `district:${district.id}`) fail('LAYOUT_MEMBERSHIP');
    if (membership) {
      const roles = new Map(membership.residents.map(role => [role.id, role]));
      if (roles.size !== membership.residents.length || membership.workflow.length !== record.stages.length || membership.workflow.some((stage, index) => stage.id !== record.stages[index].id || roles.get(stage.roleId)?.kind !== record.stages[index].contributor)) fail('METADATA_WORKFLOW');
    }
    records.push({
      id, coverageId: id, kind: 'blueprint', label: record.id,
      source: { ...source, pointer: `/rooms/${index}` }, sourceRecord: record,
      blueprintId: record.id, nativeRoomId: null, definitionHash: record.definition_hash,
      input: record.input, deliverable: record.deliverable, acceptance: record.acceptance,
      stages: record.stages,
      catalogueRecord: membership ?? null, catalogueSource: indexed?.source ?? null,
      capability: membership?.capability ?? null, method: membership?.method ?? null, requirements: membership?.requirements ?? null,
      tags: membership?.tags ?? [], declaredCapabilities: membership?.nativeCapabilities ?? [],
      proposedRoles: membership?.residents ?? [], workflow: membership?.workflow ?? [],
      district: district ? { status: 'source-observed-editorial', id: district.id, label: district.label, source: indexed.source } : unavailable('district-membership'),
      topic: topic ? { status: 'source-observed-editorial', id: topic.id, label: topic.label, source: indexed.source } : unavailable('topic-taxonomy'),
      campus: unavailable('campus-roster'), residents: unavailable('resident-role-bindings'), availability: unavailable('live-directory-and-service'),
      groupId: district ? `district:${district.id}` : 'unassigned-blueprints', position: [...placement.position],
      geometry: { ...geometry },
    });
  }
  for (const [index, record] of sourceAtlas.native_targets.entries()) {
    const id = `native:${record.id}`, placement = getAtlasLayout(id);
    if (!placement) fail('LAYOUT_MISSING');
    records.push({
      id, coverageId: id, kind: 'native-reference', label: record.id,
      source: { ...source, pointer: `/native_targets/${index}` }, sourceRecord: record,
      blueprintId: null, nativeRoomId: record.room_id, definitionHash: null,
      input: null, deliverable: null, acceptance: null, stages: [],
      catalogueRecord: null, catalogueSource: null, capability: null, method: null, requirements: null,
      tags: [], declaredCapabilities: [], proposedRoles: [], workflow: [],
      district: unavailable('district-membership'), topic: unavailable('topic-taxonomy'), campus: unavailable('campus-roster'),
      residents: unavailable('resident-role-bindings'), availability: unavailable('live-directory-and-service'),
      groupId: 'native-references', position: [...placement.position],
      geometry: { ...geometry, status: 'proposed-reference-marker' },
    });
  }
  const requests = sourceAtlas.rooms.flatMap((room, roomIndex) => room.exchanges.map((exchange, index) => {
    const targetId = blueprintIds.has(exchange.target) ? `blueprint:${exchange.target}` : nativeLabels.has(exchange.target) ? `native:${exchange.target}` : null;
    if (!targetId) fail('REQUEST_TARGET');
    const id = `request:${room.id}/${index + 1}`;
    return { id, coverageId: id, kind: 'directed-request-definition', sourceId: `blueprint:${room.id}`, targetId, request: exchange.request, sourceIndex: index,
      source: { ...source, pointer: `/rooms/${roomIndex}/exchanges/${index}` }, sourceRecord: exchange, evidenceStatus: 'declared-request-only' };
  }));
  if (requests.length !== 101) fail('REQUEST_COVERAGE');
  const nodes = records.map(node => ({ ...node, outgoingCount: requests.filter(request => request.sourceId === node.id).length, incomingCount: requests.filter(request => request.targetId === node.id).length }));
  validateAtlasLayout(nodes.map(node => node.id));
  const allGroups = getAtlasGroups();
  const presentGroupIds = new Set(nodes.map(node => node.groupId));
  const groupIds = [...allGroups.map(group => group.id).filter(id => presentGroupIds.has(id)), ...[...presentGroupIds].filter(id => !allGroups.some(group => group.id === id))];
  const groups = groupIds.map(id => {
    const members = nodes.filter(node => node.groupId === id), districtId = id.startsWith('district:') ? id.slice(9) : null;
    const layoutGroup = allGroups.find(group => group.id === id);
    const district = districtId && indexed?.districts.get(districtId);
    if (district && !layoutGroup) fail('LAYOUT_GROUP');
    const center = layoutGroup ? [...layoutGroup.position] : [0, 0, 0];
    return { id, districtId, label: district?.label ?? (id === 'native-references' ? 'Native references' : 'Unassigned blueprints'),
      kind: district ? 'editorial-district' : id === 'native-references' ? 'native-references' : 'unassigned',
      status: district ? 'source-observed-editorial' : 'navigation-group',
      position: center, center: [...center],
      nodeIds: members.map(node => node.id), count: members.length,
      source: district ? indexed.source : null };
  });
  return freezeJson({
    format: ATLAS_PROJECTION_FORMAT, source,
    metadataSource: indexed?.source ?? null,
    layout: { version: ATLAS_LAYOUT_VERSION, status: 'proposed', ownerIssue: 844, geometryIssue: 843, meaning: 'Fixed presentation coordinates; distance and elevation establish no ownership, importance, latency or authority.' },
    counts: { blueprints: blueprintIds.size, nativeReferences: nativeLabels.size, stages: sourceAtlas.rooms.reduce((sum, room) => sum + room.stages.length, 0), requests: requests.length,
      blueprintRequests: requests.filter(request => request.targetId.startsWith('blueprint:')).length, nativeRequests: requests.filter(request => request.targetId.startsWith('native:')).length,
      districtMemberships: indexed?.records.size ?? 0, topicMemberships: indexed ? [...indexed.records.values()].filter(record => record.topicId != null).length : 0,
      editorialDistricts: indexed?.districts.size ?? 0, topics: indexed?.topics.size ?? 0,
      proposedAgentRoles: nodes.reduce((sum, node) => sum + node.proposedRoles.filter(role => role.kind === 'agent').length, 0),
      proposedHumanRoles: nodes.reduce((sum, node) => sum + node.proposedRoles.filter(role => role.kind === 'human').length, 0),
      namedCampuses: null, installedRooms: null },
    nodes, requests, groups,
  });
}

export function selectAtlasNode(projection, id) {
  return typeof id === 'string' ? projection.nodes.find(node => node.id === id) ?? null : null;
}

export function selectAtlasRequests(projection, id = null, { direction = 'all' } = {}) {
  if (!['all', 'incoming', 'outgoing'].includes(direction)) fail('FILTER');
  if (id !== null && !selectAtlasNode(projection, id)) return [];
  return projection.requests.filter(request => id === null || (direction !== 'incoming' && request.sourceId === id) || (direction !== 'outgoing' && request.targetId === id));
}

/** Filtering returns source records and never repacks layout or changes selection. */
export function filterAtlasNodes(projection, filters = {}) {
  const { query = '', kind = 'all', stageCount = 'all', districtId = 'all', groupId = 'all', topicId = 'all', contributor = 'all', evidence = 'all', capability = 'all' } = filters;
  if (typeof query !== 'string' || query.length > 2000 || !['all', 'blueprint', 'native-reference'].includes(kind) || !['all', 3, 4, 5, '3', '4', '5'].includes(stageCount)) fail('FILTER');
  const needle = query.trim().toLocaleLowerCase('en-US');
  return projection.nodes.filter(node => {
    if (kind !== 'all' && node.kind !== kind) return false;
    if (stageCount !== 'all' && node.stages.length !== Number(stageCount)) return false;
    if (districtId !== 'all' && (districtId === 'unassigned' ? node.district.status !== 'unavailable' : node.district.id !== districtId)) return false;
    if (groupId !== 'all' && node.groupId !== groupId) return false;
    if (topicId !== 'all' && (topicId === 'unassigned' ? node.topic.status !== 'unavailable' : node.topic.id !== topicId)) return false;
    if (contributor !== 'all' && !node.stages.some(stage => stage.contributor === contributor)) return false;
    if (evidence !== 'all' && !node.stages.some(stage => stage.evidence === evidence)) return false;
    if (capability !== 'all' && !node.declaredCapabilities.includes(capability) && node.capability !== capability) return false;
    return !needle || [node.label, node.nativeRoomId, node.input, node.deliverable, node.acceptance, node.capability, node.method, node.requirements, node.district.label, node.topic.label, ...node.tags].filter(Boolean).join('\n').toLocaleLowerCase('en-US').includes(needle);
  });
}
