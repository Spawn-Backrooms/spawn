import assert from 'node:assert/strict';
import test from 'node:test';
import { indexBackroomManifests, loadBackroomCatalogue } from '../src/duty-catalogue.ts';

test('two manifests cannot claim the same site under different room IDs', () => {
  const [first] = loadBackroomCatalogue().manifests;
  const squatter = structuredClone(first!);
  squatter.room_id = 'SQUATTER-01';
  assert.throws(
    () => indexBackroomManifests([first!, squatter]),
    new RegExp(`DUPLICATE_BACKROOM_SITE:${first!.site}`),
  );
});

test('distinct sites index by room ID and a repeated room ID still refuses', () => {
  const [first, second] = loadBackroomCatalogue().manifests;
  const index = indexBackroomManifests([first!, second!]);
  assert.equal(index.get(first!.room_id), first);
  assert.equal(index.get(second!.room_id), second);
  assert.throws(
    () => indexBackroomManifests([first!, structuredClone(first!)]),
    /DUPLICATE_BACKROOM_MANIFEST:/,
  );
});
