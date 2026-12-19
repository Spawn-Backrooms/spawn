import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest } from '../src/duty-catalogue.ts';

test('a padded room id still resolves that manifest', () => {
  assert.equal(getBackroomManifest('  AL1C3-00\n').room_id, 'AL1C3-00');
});

test('an unknown or blank room id still throws', () => {
  assert.throws(() => getBackroomManifest('  no-such-room  '), /BACKROOM_MANIFEST_NOT_FOUND/);
  assert.throws(() => getBackroomManifest('   '), /BACKROOM_MANIFEST_NOT_FOUND/);
});
