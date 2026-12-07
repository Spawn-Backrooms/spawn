// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAtlasProjection, filterAtlasNodes, selectAtlasNode, selectAtlasRequests } from '../web/atlas/projection.js';
import { ATLAS_LAYOUT, ATLAS_LAYOUT_VERSION, getAtlasLayout, getAtlasGroups, getAtlasBounds, validateAtlasLayout } from '../web/atlas/layout.js';

const atlas = JSON.parse(await readFile(new URL('../../../backrooms/catalogue/bull-atlas.v1.json', import.meta.url), 'utf8'));
const metadata = JSON.parse(await readFile(new URL('../web/fixtures/atlas-metadata.v1.json', import.meta.url), 'utf8'));
const coverage = JSON.parse(await readFile(new URL('../coverage/world-coverage.json', import.meta.url), 'utf8'));
const projection = createAtlasProjection(atlas, metadata);
const copy = value => JSON.parse(JSON.stringify(value));

test('full atlas projection preserves the source denominators and distinct proposed role definitions', () => {
  assert.deepEqual(projection.counts, {
    blueprints: 100, nativeReferences: 8, stages: 325, requests: 101,
    blueprintRequests: 78, nativeRequests: 23, districtMemberships: 100, topicMemberships: 100,
    editorialDistricts: 10, topics: 31, proposedAgentRoles: 184, proposedHumanRoles: 97,
    namedCampuses: null, installedRooms: null,
  });
  assert.equal(projection.nodes.length, 108);
  assert.equal(new Set(projection.nodes.map(node => node.id)).size, 108);
  assert.equal(projection.layout.status, 'proposed');
  assert.equal(projection.layout.version, ATLAS_LAYOUT_VERSION);
  assert.equal(projection.source.sha256, 'd082d0d3ba70e628c5e2f91ac42e6ecbf506febd22d2bb6ebd719afc0993ad0c');
  assert.equal(projection.metadataSource.assetSha256, 'a1d17b32a38019e963c33e837e7ecbc6f12b9d2f5a40e7303b0753917cd9b2ce');
});

test('every blueprint retains exact source content and every ordered stage, including both five-stage workflows', () => {
  for (const original of atlas.rooms) {
    const node = selectAtlasNode(projection, `blueprint:${original.id}`);
    assert.deepEqual(node.sourceRecord, original);
    assert.deepEqual(node.stages, original.stages);
    assert.equal(node.definitionHash, original.definition_hash);
    assert.equal(node.input, original.input);
    assert.equal(node.deliverable, original.deliverable);
    assert.equal(node.acceptance, original.acceptance);
    assert.deepEqual(node.workflow.map(stage => stage.id), original.stages.map(stage => stage.id));
    assert.equal(node.nativeRoomId, null);
  }
  assert.deepEqual([3, 4, 5].map(stageCount => filterAtlasNodes(projection, { stageCount }).length), [77, 21, 2]);
  assert.deepEqual(filterAtlasNodes(projection, { stageCount: 5 }).map(node => node.label), ['EMBER-51', 'PETTY-25']);
});

test('every source membership and proposed role action joins its exact blueprint without asserting resident installation', () => {
  for (const original of metadata.blueprints) {
    const node = selectAtlasNode(projection, `blueprint:${original.id}`);
    assert.deepEqual(node.catalogueRecord, original);
    assert.equal(node.district.id, original.districtId);
    assert.equal(node.topic.id, original.topicId);
    assert.equal(node.groupId, `district:${original.districtId}`);
    assert.deepEqual(node.proposedRoles, original.residents);
    assert.deepEqual(node.workflow, original.workflow);
    for (const stage of node.workflow) {
      const role = node.proposedRoles.find(role => role.id === stage.roleId);
      assert.equal(role.kind, node.stages.find(item => item.id === stage.id).contributor);
    }
    assert.equal(node.residents.status, 'unavailable');
    assert.equal(node.campus.status, 'unavailable');
    assert.equal(node.availability.status, 'unavailable');
    assert.equal(node.geometry.installed, false);
    assert.equal(node.geometry.productionAssetBinding, 'unmapped');
  }
  assert.deepEqual(projection.groups.filter(group => group.kind === 'editorial-district').map(group => group.districtId), metadata.districts.map(district => district.id));
});

test('native references preserve both source labels and room IDs and cannot alias blueprint or fixture identities', () => {
  assert.equal(filterAtlasNodes(projection, { kind: 'native-reference' }).length, 8);
  for (const original of atlas.native_targets) {
    const node = selectAtlasNode(projection, `native:${original.id}`);
    assert.deepEqual(node.sourceRecord, original);
    assert.equal(node.nativeRoomId, original.room_id);
    assert.equal(node.blueprintId, null);
    assert.equal(node.definitionHash, null);
    assert.deepEqual(node.stages, []);
    assert.deepEqual(node.proposedRoles, []);
    assert.equal(node.catalogueRecord, null);
    assert.equal(node.groupId, 'native-references');
    assert.equal(node.district.status, 'unavailable');
    assert.equal(node.geometry.installed, false);
  }
  for (const id of ['CLIPS-00', 'blueprint:CLIPS-00', 'native:GRAIN-02', 'creative:room:clips', 'asset-proposal:native_CLIPS_00', 'toString', '__proto__']) {
    assert.equal(selectAtlasNode(projection, id), null);
    assert.equal(getAtlasLayout(id), null);
  }
});

test('all 101 directed declarations join existing coverage rows with exact endpoints and text', () => {
  for (const request of projection.requests) {
    const row = coverage.records.find(record => record.coverageId === request.id);
    assert.ok(row, request.id);
    assert.equal(row.kind, 'directed-request');
    assert.equal(request.sourceId, row.from);
    assert.equal(request.targetId, row.to);
    assert.equal(request.request, row.sourceRecord.request);
    assert.deepEqual(request.sourceRecord, row.sourceRecord);
    assert.equal(request.sourceIndex, row.ordinal);
    assert.equal(request.kind, 'directed-request-definition');
    assert.equal(request.evidenceStatus, 'declared-request-only');
    assert.ok(selectAtlasNode(projection, request.sourceId));
    assert.ok(selectAtlasNode(projection, request.targetId));
  }
  for (const node of projection.nodes) {
    const row = coverage.records.find(record => record.coverageId === node.coverageId);
    assert.ok(row, node.id);
    assert.deepEqual(node.sourceRecord, row.sourceRecord);
  }
});

test('incoming and outgoing selection preserves source direction and does not manufacture reciprocal returns', () => {
  const grain = 'blueprint:GRAIN-02', splice = 'blueprint:SPLICE-01', clips = 'native:CLIPS-00';
  assert.deepEqual(selectAtlasRequests(projection, grain, { direction: 'outgoing' }).map(request => request.targetId), [splice]);
  assert.deepEqual(selectAtlasRequests(projection, splice, { direction: 'outgoing' }).map(request => request.targetId), [clips]);
  assert.ok(selectAtlasRequests(projection, splice, { direction: 'incoming' }).some(request => request.sourceId === grain));
  assert.deepEqual(selectAtlasRequests(projection, clips, { direction: 'outgoing' }), []);
  assert.equal(selectAtlasRequests(projection).length, 101);
  assert.deepEqual(selectAtlasRequests(projection, 'GRAIN-02'), []);
  assert.throws(() => selectAtlasRequests(projection, splice, { direction: 'undirected' }), /ATLAS_FILTER/);
  for (const node of projection.nodes) {
    assert.equal(node.incomingCount, selectAtlasRequests(projection, node.id, { direction: 'incoming' }).length);
    assert.equal(node.outgoingCount, selectAtlasRequests(projection, node.id, { direction: 'outgoing' }).length);
  }
});

test('search and compound filters preserve identities, exact declared capabilities and cohort counts', () => {
  assert.deepEqual(filterAtlasNodes(projection, { query: ' GRAIN-02 ' }).map(node => node.id), ['blueprint:GRAIN-02']);
  assert.deepEqual(filterAtlasNodes(projection, { query: 'room_352cc372cf5a46f99e8f5311244ed2a6' }).map(node => node.id), ['native:CLIPS-00']);
  for (const district of metadata.districts) {
    const expected = metadata.blueprints.filter(room => room.districtId === district.id).map(room => `blueprint:${room.id}`);
    assert.deepEqual(filterAtlasNodes(projection, { districtId: district.id }).map(node => node.id), expected);
    assert.deepEqual(filterAtlasNodes(projection, { groupId: `district:${district.id}` }).map(node => node.id), expected);
  }
  assert.equal(filterAtlasNodes(projection, { districtId: 'unassigned' }).length, 8);
  const expected = atlas.rooms.filter(room => room.stages.length === 4 && room.stages.some(stage => stage.contributor === 'human') && room.stages.some(stage => stage.evidence === 'image')).map(room => `blueprint:${room.id}`);
  assert.deepEqual(filterAtlasNodes(projection, { kind: 'blueprint', stageCount: '4', contributor: 'human', evidence: 'image' }).map(node => node.id), expected);
  assert.ok(filterAtlasNodes(projection, { capability: 'media.upload' }).every(node => node.declaredCapabilities.includes('media.upload')));
  assert.equal(filterAtlasNodes(projection, { query: 'absent blueprint query xyz' }).length, 0);
  assert.equal(projection.counts.blueprints, 100);
  assert.throws(() => filterAtlasNodes(projection, { kind: 'installed-room' }), /ATLAS_FILTER/);
  assert.throws(() => filterAtlasNodes(projection, { stageCount: 2 }), /ATLAS_FILTER/);
});

test('filtering, selection and source-list order do not repack retained spatial positions', () => {
  const before = Object.fromEntries(projection.nodes.map(node => [node.id, [...node.position]]));
  const groups = getAtlasGroups();
  for (const group of groups) for (const node of filterAtlasNodes(projection, { groupId: group.id })) {
    assert.deepEqual(node.position, before[node.id]);
    assert.deepEqual(getAtlasLayout(node.id).position, before[node.id]);
  }
  assert.equal(validateAtlasLayout([...projection.nodes.map(node => node.id)].reverse()).blueprints, 100);
  assert.deepEqual(Object.fromEntries(projection.nodes.map(node => [node.id, node.position])), before);
  const renamedDisplayCopy = { ...selectAtlasNode(projection, 'blueprint:GRAIN-02'), label: 'A different display name' };
  assert.deepEqual(getAtlasLayout(renamedDisplayCopy.id).position, before[renamedDisplayCopy.id]);
});

test('layout refuses changed coordinates, changed membership, missing or duplicate identities and unsupported revisions', () => {
  const ids = projection.nodes.map(node => node.id);
  assert.throws(() => validateAtlasLayout(ids.slice(1)), /ATLAS_LAYOUT_COHORT/);
  assert.throws(() => validateAtlasLayout([...ids.slice(0, -1), ids[0]]), /ATLAS_LAYOUT_COHORT/);
  assert.throws(() => validateAtlasLayout(ids, ATLAS_LAYOUT, 'atlas-archipelago/v2'), /ATLAS_LAYOUT_VERSION/);
  const removed = copy(ATLAS_LAYOUT); delete removed[ids[0]];
  assert.throws(() => validateAtlasLayout(ids, removed), /ATLAS_LAYOUT_COVERAGE/);
  const moved = copy(ATLAS_LAYOUT); moved[ids[0]].position[0] += 1;
  assert.throws(() => validateAtlasLayout(ids, moved), /ATLAS_LAYOUT_REVISION/);
  const regrouped = copy(ATLAS_LAYOUT); regrouped[ids[0]].groupId = 'district:visual';
  assert.throws(() => validateAtlasLayout(ids, regrouped), /ATLAS_LAYOUT_REVISION/);
  const invalid = copy(ATLAS_LAYOUT); invalid[ids[0]].position[1] = Infinity;
  assert.throws(() => validateAtlasLayout(ids, invalid), /ATLAS_LAYOUT_POSITION/);
});

test('bounds contain every footprint, maintain separated islands and handle empty selection explicitly', () => {
  const bounds = getAtlasBounds();
  assert.ok(bounds.size[0] > 300 && bounds.size[2] > 200);
  assert.ok(new Set(projection.nodes.map(node => node.position[1])).size > 4);
  for (const node of projection.nodes) for (let axis = 0; axis < 3; axis++) {
    assert.ok(node.position[axis] >= bounds.min[axis]);
    assert.ok(node.position[axis] <= bounds.max[axis]);
  }
  for (let i = 0; i < projection.nodes.length; i++) for (let j = i + 1; j < projection.nodes.length; j++) {
    const a = projection.nodes[i], b = projection.nodes[j];
    assert.ok(Math.abs(a.position[0] - b.position[0]) >= 8 || Math.abs(a.position[2] - b.position[2]) >= 7, `${a.id} / ${b.id}`);
  }
  assert.equal(getAtlasBounds([]), null);
  assert.throws(() => getAtlasBounds(['invented-room']), /ATLAS_LAYOUT_SELECTION/);
});

test('missing optional metadata retains the source atlas, unknown memberships and the same fixed coordinates', () => {
  const withoutMetadata = createAtlasProjection(atlas);
  assert.equal(withoutMetadata.nodes.length, 108);
  assert.equal(withoutMetadata.requests.length, 101);
  assert.equal(withoutMetadata.counts.districtMemberships, 0);
  assert.equal(withoutMetadata.counts.topicMemberships, 0);
  assert.equal(withoutMetadata.counts.namedCampuses, null);
  assert.equal(withoutMetadata.metadataSource, null);
  for (const node of withoutMetadata.nodes) {
    assert.equal(node.district.status, 'unavailable');
    assert.equal(node.topic.status, 'unavailable');
    assert.deepEqual(node.proposedRoles, []);
    assert.deepEqual(node.position, selectAtlasNode(projection, node.id).position);
  }
  assert.deepEqual(withoutMetadata.groups.map(group => [group.id, group.count]), [['native-references', 8], ['unassigned-blueprints', 100]]);
});

test('altered atlas content and altered public source metadata reject before projection', () => {
  const changes = [
    value => value.rooms.pop(),
    value => value.rooms[0].stages.reverse(),
    value => value.rooms[0].exchanges[0].target = 'INVENTED-00',
    value => value.native_targets[0].room_id = value.native_targets[1].room_id,
  ];
  for (const change of changes) { const altered = copy(atlas); change(altered); assert.throws(() => createAtlasProjection(altered, metadata), /ATLAS_SOURCE/); }
  for (const change of [
    value => value.blueprints.pop(),
    value => value.blueprints[0].districtId = 'visual',
    value => value.blueprints[0].topicId = 'screen',
    value => value.blueprints[0].workflow[0].action = 'Invented action',
    value => value.source.assetSha256 = '0'.repeat(64),
  ]) { const altered = copy(metadata); change(altered); assert.throws(() => createAtlasProjection(atlas, altered), /ATLAS_METADATA_SOURCE/); }
});

test('projection is immutable and independent of mutable input objects', () => {
  const mutableAtlas = copy(atlas), mutableMetadata = copy(metadata);
  const frozen = createAtlasProjection(mutableAtlas, mutableMetadata);
  mutableAtlas.rooms[0].input = 'changed after projection';
  mutableMetadata.blueprints[0].residents[0].name = 'changed after projection';
  assert.notEqual(frozen.nodes[0].input, mutableAtlas.rooms[0].input);
  assert.notEqual(frozen.nodes[0].proposedRoles[0].name, mutableMetadata.blueprints[0].residents[0].name);
  assert.throws(() => { frozen.nodes[0].position[0] = 0; }, TypeError);
  assert.throws(() => { frozen.requests[0].request = 'changed'; }, TypeError);
  assert.throws(() => { frozen.nodes[0].workflow[0].action = 'changed'; }, TypeError);
});
