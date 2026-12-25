// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Matrix4, Vector3 } from '../web/vendor/three.module.js';
import { workTab, connectionsTab, detailsTab } from '../web/constellation/work.js';
import { directoryLookup } from '../web/constellation/directory.js';

const read = name => readFile(new URL('../web/constellation/'+name,import.meta.url));
const registry = JSON.parse(await read('registry.json'));
const rooms = new Map(registry.rooms.map(r => [r.id,r]));
const positions = JSON.parse(await read('placements.json'));
const placements = new Map(positions.rooms.map(r => [r.id,r]));
const decode = bytes => {
  assert.equal(bytes.readUInt32LE(0),0x46546c67);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  return JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
};

test('111 shells share the formation IDs and preserve handedness, shape and scale', async () => {
  const overview = decode(await read('overview-geometry.glb'));
  assert.equal(overview.nodes.length,111);
  assert.equal(new Set(overview.nodes.map(n => n.extras.roomId)).size,111);
  for (const field of ['images','textures','materials','samplers']) assert.equal(overview[field],undefined);
  assert.equal(rooms.size,111);
  assert.equal(placements.size,111);
  for (const node of overview.nodes) {
    const id = node.extras.roomId;
    const room = rooms.get(id), site = placements.get(id);
    assert.equal(site.site,room.site);
    assert.equal(site.sourceSha256,room.tripo.sha256);
    const matrix = new Matrix4().fromArray(site.matrix);
    const axes = [0,1,2].map(i => new Vector3().setFromMatrixColumn(matrix,i));
    assert.ok(matrix.determinant()>0);
    for (let i=0;i<3;i++) {
      assert.ok(Math.abs(axes[i].length()-site.scale) < .0001,id);
      assert.ok(Math.abs(axes[i].dot(axes[(i+1)%3])) < .0001,id);
    }
    for (const primitive of overview.meshes[node.mesh].primitives) {
      assert.deepEqual(Object.keys(primitive.attributes).sort(),['NORMAL','POSITION']);
    }
  }
});

test('structure includes the 11 campuses and all three source route groups',async () => {
  const structure = decode(await read('structure.glb'));
  const layers = new Set(structure.nodes.map(n => n.extras.layer));
  for (const c of registry.campuses) assert.ok(layers.has('F01.'+String(c.number).padStart(2,'0')));
  for (const layer of ['backbone','supports','work','economy','service']) assert.ok(layers.has(layer));
  assert.deepEqual(structure.scenes[0].extras.routes,{work:30,economy:27,service:11});
});

test('inspectors cover every stage, artifact record and both ends of every declared request',() => {
  let stages=0, links=0, artifacts=0;
  for (const r of rooms.values()) {
    const description = workTab(r);
    stages += (description.match(/<li>/g) || []).length;
    assert.ok(!description.includes('Current checkpoint verified'));
    const requests = connectionsTab(r,registry.edges);
    const endpoints = [...requests.matchAll(/data-room="([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(endpoints.sort(),registry.edges.flatMap(e=>e.from===r.id?[e.to]:e.to===r.id?[e.from]:[]).sort());
    links += endpoints.length;
    const details = detailsTab(r,placements.get(r.id));
    assert.ok(details.includes(r.site) && details.includes('Shell envelope'));
    artifacts += (details.match(/<li>/g) || []).length;
  }
  assert.deepEqual([stages,links,artifacts],[325,202,537]);
});

test('a dated service lookup binds only exact native room IDs and never implies job evidence',() => {
  const r = registry.rooms.find(room=>room.nativeTarget);
  const item = {id:r.id,roomId:r.nativeTarget.roomId,serviceId:'test',serviceHash:'sha256:'+'b'.repeat(64)};
  const record = { checkedAt:'2026-01-01T00:00Z',inboxes:[{...item,binding:'public_alias'}],
    queries:[{capability:'coding.diff_review',selectionHash:'sha256:'+'a'.repeat(64),candidates:[item]}] };
  const entry = directoryLookup(record,rooms).get(r.id);
  assert.equal(entry.inbox,false);
  assert.deepEqual(entry.services,['Code review']);
  assert.match(workTab(r,null,entry),/Public directory/);
  assert.doesNotMatch(workTab(r,null,entry),/Current checkpoint verified/);
  item.roomId = 'other';
  assert.equal(directoryLookup(record,rooms).size,0);
  assert.equal(directoryLookup(null,rooms).size,0);
});
