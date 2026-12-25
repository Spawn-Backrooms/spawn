// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateAtlas, selectBlueprint, loadAtlas } from '../web/journey/atlas.js';
import { checkAtlasDelivery } from './prepare-atlas-view.mjs';
const bytes = await readFile(new URL('../../../backrooms/catalogue/bull-atlas.v1.json', import.meta.url));
test('delivered atlas preserves all 100 definitions, 325 stages and 101 requests', async () => {
  assert.deepEqual(await checkAtlasDelivery(), { blueprints: 100, stages: 325, requests: 101, bytes: 77598 });
});
test('all workflow lengths retain exact ordered source stages and both five-stage rooms', () => {
  const atlas = validateAtlas(bytes); const lengths = {};
  for (const room of atlas.rooms) { lengths[room.stages.length] = (lengths[room.stages.length] || 0) + 1; assert.deepEqual(selectBlueprint(atlas, room.id).stages, room.stages); }
  assert.deepEqual(lengths, { 3: 77, 4: 21, 5: 2 });
  assert.deepEqual(atlas.rooms.filter(room => room.stages.length === 5).map(room => room.id), ['EMBER-51', 'PETTY-25']);
  assert.equal(selectBlueprint(atlas, 'invented-campus'), null);
});
test('source pin rejects rewritten, dropped or reordered stages before display', () => {
  const atlas = JSON.parse(bytes); atlas.rooms[0].stages.reverse();
  assert.throws(() => validateAtlas(new TextEncoder().encode(JSON.stringify(atlas))), /ATLAS_SOURCE/);
  assert.throws(() => validateAtlas(new Uint8Array(100001)), /ATLAS_SIZE/);
  assert.throws(() => validateAtlas(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes])), /ATLAS_SOURCE/);
});
test('browser atlas loader rejects redirects, bad type and oversized streams', async () => {
  for (const response of [new Response('x', { headers: { 'Content-Type': 'text/html' } }), new Response('x', { headers: { 'Content-Type': 'application/json', 'Content-Length': '100001' } }), new Response(new Uint8Array(100001), { headers: { 'Content-Type': 'application/json' } })]) {
    await assert.rejects(loadAtlas({ fetchImpl: async () => response }), /ATLAS_/);
  }
  const redirected = new Response(bytes, { headers: { 'Content-Type': 'application/json' } });
  Object.defineProperty(redirected, 'redirected', { value: true });
  await assert.rejects(loadAtlas({ fetchImpl: async () => redirected }), /ATLAS_UNAVAILABLE/);
  const atlas = await loadAtlas({ fetchImpl: async (_url, options) => { assert.equal(options.redirect, 'error'); return new Response(bytes, { headers: { 'Content-Type': 'application/json' } }); } });
  assert.equal(atlas.rooms.length, 100);
});
