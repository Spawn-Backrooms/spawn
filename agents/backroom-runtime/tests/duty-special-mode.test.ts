import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultArchetypeProvider } from '../src/duty-archetypes.ts';
import { getBackroomManifest } from '../src/duty-catalogue.ts';

test('a room id naming an Object.prototype member has no special site mode', async () => {
  const provider = createDefaultArchetypeProvider();
  const base = getBackroomManifest('AL1C3-00');
  const run = (roomId: string) => {
    const manifest = structuredClone(base);
    manifest.room_id = roomId;
    return provider.executeStage({
      manifest,
      service: manifest.services[0],
      stage: manifest.native_stages[0],
      brief: 'Review the selected synthetic material.',
      materials_and_permissions: 'Synthetic fixture, private review only.',
      visible_prior_receipts: [],
      declared_capabilities: manifest.declared_capabilities,
    });
  };

  for (const roomId of ['constructor', 'toString', 'hasOwnProperty']) {
    const result = await run(roomId);
    assert.equal(
      Object.hasOwn(result.output, 'special_mode'),
      false,
      roomId,
    );
  }
  const known = await run('AL1C3-00');
  assert.equal(known.output.special_mode, 'alice_code_auditor');
});
