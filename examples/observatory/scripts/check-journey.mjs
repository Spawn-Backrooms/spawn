// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { prepareJourney } from './prepare-journey.mjs';
import { checkAtlasDelivery } from './prepare-atlas-view.mjs';
import { JOURNEY_LAYOUT, JOURNEY_ARCHITECTURE } from '../web/journey/layout.js';

export async function checkJourney() {
  const root = path.resolve(fileURLToPath(new URL('../web/', import.meta.url)));
  const html = await readFile(path.join(root, 'journey.html'), 'utf8');
  const app = await readFile(path.join(root, 'journey/app.js'), 'utf8');
  const ids = [...html.matchAll(/\sid=(['"])(.*?)\1/g)].map(match => match[2]);
  assert.equal(new Set(ids).size, ids.length, 'Journey HTML IDs must be unique');
  for (const [, id] of app.matchAll(/(?<!\$)\$\(['"]([^'"]+)['"]\)/g)) assert.ok(ids.includes(id), `Missing journey control: ${id}`);
  for (const [, , reference] of html.matchAll(/\b(?:src|href)=(['"])(.*?)\1/g)) {
    if (reference.startsWith('#')) assert.ok(ids.includes(reference.slice(1)), `Missing journey fragment: ${reference}`);
    else if (reference === 'https://github.com/Spawn-Backrooms/spawn/issues/868') continue;
    else { assert.ok(reference.startsWith('./'), 'Journey resources must be local'); const file = path.resolve(root, reference); assert.ok(file.startsWith(`${root}${path.sep}`)); assert.ok((await stat(file)).isFile(), `Missing journey resource: ${reference}`); }
  }
  const fixture = await prepareJourney();
  const atlas = await checkAtlasDelivery();
  const pack = JSON.parse(await readFile(new URL('../fixtures/creative-work-v1/scenarios.json', import.meta.url)));
  const places = pack.scenarios[0].snapshot.entities.filter(entity => entity.ref.kind === 'room').map(entity => entity.ref.id).sort();
  assert.deepEqual(Object.keys(JOURNEY_LAYOUT).sort(), places, 'Every represented place must match the exact fixture roster');
  const coverage = JSON.parse(await readFile(new URL('../coverage/world-coverage.json', import.meta.url)));
  for (const id of places) {
    const record = coverage.records.find(record => record.coverageId === `creative-place:${id}`);
    assert.equal(record?.kind, 'creative-fixture-place', `Unregistered journey place: ${id}`);
    assert.deepEqual(record.logicalRoomRef, { source_id: 'creative-fixture-v1', kind: 'room', id });
    assert.ok(coverage.profiles[record.profileId]?.ownerIssue, `Unowned journey place: ${id}`);
  }
  assert.equal(JOURNEY_ARCHITECTURE.status, 'proposed-fixture-architecture');
  assert.equal(JOURNEY_ARCHITECTURE.ownerIssue, 843);
  assert.equal(JOURNEY_ARCHITECTURE.installed, false);
  return { fixture, atlas, places: places.length, representation: JOURNEY_ARCHITECTURE.status, browser: 'Separate real-browser qualification required' };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await checkJourney()));
