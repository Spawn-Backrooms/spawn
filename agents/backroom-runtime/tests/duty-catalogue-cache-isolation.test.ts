import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest, listBackroomManifests, loadBackroomCatalogue } from '../src/duty-catalogue.ts';

test('a caller cannot rewrite the cached duty catalogue for later readers', () => {
  const catalogue = loadBackroomCatalogue();
  const count = catalogue.manifests.length;
  const first = catalogue.manifests[0]!;
  assert.throws(() => { catalogue.manifests.length = 0; });
  assert.throws(() => { first.custodian.duties.push('caller-added duty'); });
  assert.throws(() => { (listBackroomManifests() as unknown[]).length = 0; });
  assert.equal(loadBackroomCatalogue().manifests.length, count);
  assert.equal(getBackroomManifest(first.room_id), first);
  assert.ok(!first.custodian.duties.includes('caller-added duty'));
});
