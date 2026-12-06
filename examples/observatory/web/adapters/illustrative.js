import { cloneJson, makeEntity, makeEvidence, requireWorld, SNAPSHOT_VERSION, stableStringify, validateSnapshot } from '../contracts/world-contract.js';
import { sha256Text } from '../contracts/sha256.js';

export const ILLUSTRATIVE_SOURCE = 'observatory:authored-assembly-v1';
export const WORLD_MANIFEST_SHA256 = '3b2c6e41eca96bd055c26c18bcfe4baa806e4637166ec963f41279c3aa747152';
export const WORLD_CANONICAL_SHA256 = 'd19dd4f2079f2ba7c0912619b796475f7f5885a24ed91c1a15e9408c07e8ba9d';
const REVISION = `sha256:${WORLD_MANIFEST_SHA256}`;
const AS_OF = '2026-12-06T00:00:00.000Z';
export const illustrativeAssetRef = id => ({ source_id: ILLUSTRATIVE_SOURCE, kind: 'visual_asset', id });

/** Explicit legacy migration, not a permissive unknown-schema fallback. */
export function adaptIllustrativeWorld(input) {
  const world = cloneJson(input);
  requireWorld(world.version === 1, 'WORLD_SCHEMA');
  requireWorld(sha256Text(stableStringify(world)) === WORLD_CANONICAL_SHA256, 'WORLD_SOURCE');
  requireWorld(Array.isArray(world.buildings) && JSON.stringify(world.buildings.map(building => building.id).sort()) === JSON.stringify(['dome-01', 'pyramid-01', 'splice-01', 'tower-01']), 'WORLD_REFERENCE');
  requireWorld(Array.isArray(world.workRoutes) && Array.isArray(world.economicLinks), 'WORLD_SHAPE');
  for (const building of world.buildings) {
    requireWorld(JSON.stringify(Object.keys(building.ports).sort()) === JSON.stringify(['ECON', 'GOV', 'IN', 'OUT']), 'WORLD_REFERENCE');
  }
  const { buildings, workRoutes, economicLinks, ...metadata } = world;
  const evidence = id => makeEvidence(ILLUSTRATIVE_SOURCE, id, REVISION, 'illustrative');
  const axes = { ownership: 'not_applicable', visibility: 'public', lifecycle: 'not_applicable', connectivity: 'not_applicable', action_authority: 'not_applicable' };
  const assembly = makeEntity({ ref: { source_id: ILLUSTRATIVE_SOURCE, kind: 'assembly', id: world.assetId }, revision: REVISION,
    label: world.title, evidence: evidence(world.assetId), axes,
    payload: { metadata, route_geometry: { work: workRoutes, economy: economicLinks } } });
  const entities = [assembly, ...buildings.map(building => makeEntity({ ref: illustrativeAssetRef(building.id), revision: REVISION,
    label: building.label, evidence: evidence(building.id), axes, payload: building }))];
  const edge = (route, kind, semantics) => ({
    ref: { source_id: ILLUSTRATIVE_SOURCE, kind, id: route.id }, revision: REVISION,
    source: illustrativeAssetRef(route.source), target: illustrativeAssetRef(route.target),
    evidence: evidence(route.id), availability: 'available', freshness: 'current', completeness: 'complete',
    attachment: { source: route.sourcePort, target: route.targetPort }, semantics,
  });
  const snapshot = {
    schema_version: SNAPSHOT_VERSION, mode: 'illustrative', snapshot_id: 'observatory:preserved-assembly:v1', as_of: AS_OF,
    visibility_scope_ref: { id: 'public:authored-observatory', revision: '1' }, completeness: 'complete',
    source_revisions: [{ source_id: ILLUSTRATIVE_SOURCE, revision: REVISION, cursor: { sequence: 0, token: 'authored:0' }, evidence_class: 'illustrative', availability: 'available', freshness: 'current' }],
    entities,
    edges: [
      ...workRoutes.map(route => edge(route, 'work_dependency', { state: 'proposed', dependency_kind: 'authored_work_route' })),
      ...economicLinks.map(route => edge(route, 'economic_movement', { state: 'proposed', amount: { status: 'unknown' }, ledger: 'unknown', finality: 'not_applicable' })),
    ],
    asset_bindings: buildings.map(building => ({
      ref: { source_id: ILLUSTRATIVE_SOURCE, kind: 'asset_binding', id: `unmapped:${building.id}` }, revision: REVISION,
      visual_asset: illustrativeAssetRef(building.id), subject: null, status: 'unavailable', representation_role: null, evidence: evidence(building.id),
    })),
    capabilities: ['inspect', 'replay', 'export', 'review_handoff'].map(key => ({ key, source_id: ILLUSTRATIVE_SOURCE,
      availability: key === 'review_handoff' ? 'unavailable' : 'available', reason: key === 'review_handoff' ? 'No native action adapter is mounted.' : 'Public authored illustrative assembly only.' })),
  };
  validateSnapshot(snapshot);
  return snapshot;
}
