import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adaptIllustrativeWorld, WORLD_CANONICAL_SHA256 } from '../web/adapters/illustrative.js';
import { adaptSyntheticSnapshot, createSyntheticSnapshot } from '../web/adapters/synthetic.js';
import { stableStringify } from '../web/contracts/world-contract.js';
import { applySnapshot } from '../web/contracts/world-state.js';
import { selectIllustrativeWorld, selectWorld, joinIllustrativeDiagram } from '../web/contracts/world-selectors.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export async function checkWorldContract(root = ROOT) {
  const readJSON = async name => JSON.parse(await readFile(path.join(root, name), 'utf8'));
  const pins = await readJSON('fixtures/world-contract-v1/pins.json');
  assert.equal(pins.format, 'observatory-contract-pins/v1');
  for (const entry of pins.inputs) {
    assert.ok(!path.isAbsolute(entry.path) && !entry.path.split('/').includes('..'));
    const bytes = await readFile(path.join(root, entry.path));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, `Contract input pin: ${entry.path}`);
  }
  const world = await readJSON('web/assets/world.json');
  const diagram = await readJSON('web/assets/diagram-projection.json');
  assert.equal(createHash('sha256').update(stableStringify(world)).digest('hex'), WORLD_CANONICAL_SHA256);
  const legacy = applySnapshot(null, adaptIllustrativeWorld(world));
  const compatibilityView = selectIllustrativeWorld(legacy);
  assert.deepEqual(compatibilityView, world);
  const joined = joinIllustrativeDiagram(compatibilityView, diagram);
  assert.deepEqual(joined.buildings.map(building => building.id), world.buildings.map(building => building.id));
  const synthetic = await readJSON('fixtures/world-contract-v1/synthetic-initial.json');
  assert.deepEqual(synthetic, createSyntheticSnapshot(), 'Diagnostic fixture changes require a reviewed fixture and pin update');
  const normalized = applySnapshot(null, adaptSyntheticSnapshot(synthetic));
  assert.equal(createHash('sha256').update(stableStringify(synthetic)).digest('hex'), pins.synthetic_canonical_sha256);
  assert.equal(selectWorld(normalized).mode, 'fixture');
  const schemas = await Promise.all(['world-snapshot.schema.json', 'world-event.schema.json'].map(name => readJSON(`web/contracts/${name}`)));
  for (const schema of schemas) assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  const api = await import('../web/contracts/index.js');
  for (const name of ['validateSnapshot', 'validateEvent', 'applySnapshot', 'applyEvents', 'replay', 'selectWorld', 'resolveSelection', 'adaptIllustrativeWorld', 'adaptSyntheticSnapshot']) assert.equal(typeof api[name], 'function', `Public contract export: ${name}`);
  return {
    status: 'PASS', scope: 'Local presentation contracts and synthetic fixtures; no native authority or live source qualification',
    schemaVersion: legacy.snapshot.schema_version, eventVersion: api.EVENT_VERSION, inputsPinned: pins.inputs.length,
    preservedAssets: compatibilityView.buildings.length, preservedPorts: compatibilityView.buildings.reduce((sum, building) => sum + Object.keys(building.ports).length, 0),
    syntheticEntities: synthetic.entities.length, syntheticRelationships: synthetic.edges.length, syntheticRepresentations: synthetic.asset_bindings.length,
    modes: [legacy.snapshot.mode, normalized.snapshot.mode], legacyCanonicalSHA256: WORLD_CANONICAL_SHA256,
    syntheticCanonicalSHA256: pins.synthetic_canonical_sha256,
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(JSON.stringify(await checkWorldContract(), null, 2));
