// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createAtlasProjection } from '../web/atlas/projection.js';
import { requestPath } from '../web/atlas/diagram.js';

const root = new URL('../', import.meta.url);
const atlas = JSON.parse(await readFile(new URL('web/fixtures/bull-atlas.v1.json', root), 'utf8'));
const catalog = JSON.parse(await readFile(new URL('web/fixtures/atlas-metadata.v1.json', root), 'utf8'));
const projection = createAtlasProjection(atlas, catalog);
const byId = new Map(projection.nodes.map(node => [node.id, node]));

test('all 101 directed paths end outside both actual node rectangles', () => {
  for (const request of projection.requests) {
    const source = byId.get(request.sourceId), target = byId.get(request.targetId);
    const path = requestPath(source, target);
    assert.ok([...path.start, ...path.control, ...path.end].every(Number.isFinite), request.id);
    for (const [node, endpoint] of [[source, path.start], [target, path.end]]) {
      const dx = Math.abs(endpoint[0] - node.position[0]), dz = Math.abs(endpoint[1] - node.position[2]);
      assert.ok(dx > 3.3 || dz > 2.7, `${request.id}: endpoint must clear the node footprint`);
    }
  }
});

test('reciprocal declarations keep separate directed curves under selection', () => {
  let reciprocalPairs = 0;
  for (const request of projection.requests) {
    const reverse = projection.requests.find(other => other.sourceId === request.targetId && other.targetId === request.sourceId);
    if (!reverse) continue;
    const source = byId.get(request.sourceId), target = byId.get(request.targetId);
    const outbound = requestPath(source, target), inbound = requestPath(target, source);
    assert.ok(Math.hypot(outbound.control[0] - inbound.control[0], outbound.control[1] - inbound.control[1]) > 9.9, request.id);
    assert.deepEqual(requestPath(source, target), outbound, 'Changing selection does not change the source-pair path');
    reciprocalPairs++;
  }
  assert.ok(reciprocalPairs > 0, 'The real atlas exercises reciprocal declarations');
});

test('coincident or invalid anchors cannot become an ambiguous directed path', () => {
  assert.throws(() => requestPath({ id: 'a', position: [0, 0, 0] }, { id: 'b', position: [0, 1, 0] }), /ATLAS_REQUEST_POSITION/);
  assert.throws(() => requestPath({ id: 'a', position: [NaN, 0, 0] }, { id: 'b', position: [1, 0, 1] }), /ATLAS_REQUEST_POSITION/);
});

test('atlas entry point has unique IDs and every fixed controller control', async () => {
  const html = await readFile(new URL('web/atlas.html', root), 'utf8');
  const app = await readFile(new URL('web/atlas/app.js', root), 'utf8');
  const ids = [...html.matchAll(/\sid=(['"])(.*?)\1/g)].map(match => match[2]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of app.matchAll(/\$\(['"]([^'"]+)['"]\)/g)) assert.ok(ids.includes(match[1]), `Missing fixed control ${match[1]}`);
});
