import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { getBackroomManifest, loadBackroomCatalogue } from '../src/duty-catalogue.ts';
import { backroomManifestSchema } from '../src/duty-contracts.ts';

test('duty manifest schema refuses identity and source incoherence the catalogue parser refuses', () => {
  const blueprint = getBackroomManifest('RUSHES-03');
  assert.equal(blueprint.source_kind, 'blueprint');
  assert.ok(blueprint.native_stages.length > 0);
  assert.equal(v.safeParse(backroomManifestSchema, blueprint).success, true);

  // The site names the campus: F01-02-01 cannot sit on campus C03.
  assert.equal(
    v.safeParse(backroomManifestSchema, { ...blueprint, campus_id: 'C03' }).success,
    false,
  );
  // A blueprint carries its definition stages and digest; without them the
  // runner would invent a custodian-duty stage instead of the defined work.
  assert.equal(
    v.safeParse(backroomManifestSchema, { ...blueprint, native_stages: [] }).success,
    false,
  );
  assert.equal(
    v.safeParse(backroomManifestSchema, { ...blueprint, definition_sha256: null }).success,
    false,
  );
  // Native stages belong to a blueprint definition, not a native target.
  assert.equal(
    v.safeParse(backroomManifestSchema, { ...blueprint, source_kind: 'nativeTarget' }).success,
    false,
  );
  // A video tool on a non-video room names a renderer the archetype never runs.
  assert.equal(
    v.safeParse(backroomManifestSchema, { ...blueprint, archetype: 'research', video_tool: 'clips' }).success,
    false,
  );
});

test('every published catalogue manifest still parses', () => {
  const catalogue = loadBackroomCatalogue();
  assert.equal(catalogue.manifests.length, 111);
  for (const manifest of catalogue.manifests) {
    assert.equal(v.safeParse(backroomManifestSchema, manifest).success, true, manifest.room_id);
  }
});
