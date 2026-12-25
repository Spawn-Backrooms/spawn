// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JOURNEY_LAYOUT, JOURNEY_ARCHITECTURE, ROOM_IDS, ZONE_IDS, PORT_IDS, selectJourneyRooms, validateJourneyLayout, localToWorld, getJourneyBounds } from '../web/journey/layout.js';

const sourcePack = JSON.parse(await readFile(new URL('../fixtures/creative-work-v1/scenarios.json', import.meta.url), 'utf8'));
const sourceRooms = sourcePack.scenarios[0].snapshot.entities.filter(record => record.ref.kind === 'room');

test('five proposed workrooms retain exact canonical identities and finite separate bounds', () => {
  assert.deepEqual(ROOM_IDS, ['commissioner', 'splice', 'grain', 'clips', 'method-destination'].map(id => `creative:room:${id}`));
  assert.deepEqual(validateJourneyLayout(), { rooms: 5, zones: 25, ports: 20, architecture: 'proposed-fixture-architecture' });
  assert.equal(JOURNEY_ARCHITECTURE.installed, false);
  assert.equal(JOURNEY_ARCHITECTURE.originalMasterGeometryReused, false);
  const bounds = getJourneyBounds();
  assert.ok(bounds.min.every((v, i) => Number.isFinite(v) && v < bounds.max[i]));
  assert.equal(getJourneyBounds([]), null);
});

test('every functional station and local port has a distinct exact identity', () => {
  const ids = new Set();
  for (const room of Object.values(JOURNEY_LAYOUT)) {
    assert.deepEqual(Object.keys(room.zoneAnchors), ZONE_IDS);
    assert.deepEqual(Object.keys(room.ports), PORT_IDS);
    for (const station of room.workstations) {
      assert.ok(!ids.has(station.id)); ids.add(station.id);
      assert.deepEqual(localToWorld(room.id, station.position), station.position.map((v, i) => v + room.position[i]));
    }
  }
  assert.equal(ids.size, 25);
  assert.equal(localToWorld('unknown-room', [0, 0, 0]), null);
  assert.equal(localToWorld('toString', [0, 0, 0]), null);
});

test('missing identities, non-finite anchors, duplicate zones and overlapping rooms fail', () => {
  const mutate = change => { const copy = structuredClone(JOURNEY_LAYOUT); change(copy); assert.throws(() => validateJourneyLayout(copy), /journey-layout:/); };
  mutate(copy => { delete copy[ROOM_IDS[0]]; });
  mutate(copy => { copy[ROOM_IDS[0]].zoneAnchors.work[0] = Infinity; });
  mutate(copy => { copy[ROOM_IDS[0]].zoneAnchors.work = [...copy[ROOM_IDS[0]].zoneAnchors.memory]; });
  mutate(copy => { copy[ROOM_IDS[1]].position = [...copy[ROOM_IDS[0]].position]; });
  mutate(copy => { copy[ROOM_IDS[0]].workstations[1].id = copy[ROOM_IDS[0]].workstations[0].id; });
  mutate(copy => { copy[ROOM_IDS[0]].ports.OUT.position = [...copy[ROOM_IDS[0]].ports.IN.position]; });
  mutate(copy => { copy[ROOM_IDS[0]].ports.OUT.direction = [0, 0, 0]; });
});

test('functional layout does not encode or truncate three-, four- or five-stage workflows', () => {
  for (const stages of [3, 4, 5]) {
    const copy = structuredClone(JOURNEY_LAYOUT);
    for (const room of Object.values(copy)) room.sourceWorkflow = { orderedStages: Array.from({ length: stages }, (_, i) => `source-stage:${i}`) };
    assert.equal(validateJourneyLayout(copy).zones, 25);
    assert.ok(Object.values(copy).every(room => room.sourceWorkflow.orderedStages.length === stages));
  }
  assert.ok(Object.values(JOURNEY_LAYOUT).every(room => !Object.hasOwn(room, 'sourceWorkflow')));
  assert.ok(Object.isFrozen(JOURNEY_LAYOUT[ROOM_IDS[0]].zoneAnchors.work));
});

test('spatial membership preserves exact original fixture records and rejects foreign source aliases', () => {
  const selected = selectJourneyRooms(sourceRooms);
  assert.equal(selected.length, 5);
  for (const record of selected) assert.equal(record, sourceRooms.find(room => room.ref.id === record.ref.id));
  const grain = sourceRooms.find(room => room.ref.id === 'creative:room:grain');
  const foreign = structuredClone(grain); foreign.ref.source_id = 'foreign-source'; foreign.label = 'Substituted room';
  assert.deepEqual(selectJourneyRooms([foreign]), []);
  assert.equal(selectJourneyRooms([...sourceRooms, foreign]).find(room => room.ref.id === grain.ref.id), grain);
  const observed = structuredClone(grain); observed.evidence.class = 'source_observed';
  assert.deepEqual(selectJourneyRooms([observed]), []);
  const installed = structuredClone(grain); installed.payload.installed = true;
  assert.deepEqual(selectJourneyRooms([installed]), []);
  for (const availability of ['redacted', 'unavailable', 'unknown']) assert.deepEqual(selectJourneyRooms([{ ...grain, availability }]), []);
});

test('duplicate canonical room claims are omitted regardless of order instead of overwriting a place', () => {
  const grain = sourceRooms.find(room => room.ref.id === 'creative:room:grain');
  const changed = structuredClone(grain); changed.label = 'Conflicting claim'; changed.revision = '999';
  for (const input of [[...sourceRooms, changed], [changed, ...sourceRooms], [...sourceRooms, grain]]) {
    const selected = selectJourneyRooms(input);
    assert.equal(selected.length, 4);
    assert.equal(selected.some(room => room.ref.id === grain.ref.id), false);
    assert.ok(selected.every(room => sourceRooms.includes(room)));
  }
  assert.deepEqual(selectJourneyRooms(Array.from({ length: 65 }, () => grain)), []);
});
