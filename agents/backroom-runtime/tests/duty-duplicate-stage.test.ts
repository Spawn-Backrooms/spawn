import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { getBackroomManifest } from '../src/duty-catalogue.ts';
import { backroomManifestSchema } from '../src/duty-contracts.ts';

test('a manifest listing one native stage id twice does not parse', () => {
  const manifest = structuredClone(getBackroomManifest('SIDECAR-08'));
  assert.equal(v.safeParse(backroomManifestSchema, manifest).success, true);
  manifest.native_stages.push(structuredClone(manifest.native_stages[0]));
  assert.equal(v.safeParse(backroomManifestSchema, manifest).success, false);
});
