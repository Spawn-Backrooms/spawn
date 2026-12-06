import { cloneJson, freezeJson, refKey, requireWorld, scopeKey, stableStringify } from './world-contract.js';
import { sha256Text } from './sha256.js';

export function selectEntity(state, ref) {
  const entity = state.entities[refKey(ref)];
  return entity && entity.availability !== 'redacted' ? entity : null;
}

/** All surfaces receive the same records and evidence axes, including fixture mode. */
export function selectWorld(state) {
  const entities = state.snapshot.entities.filter(entity => entity.availability !== 'redacted');
  const visible = new Set(entities.map(entity => refKey(entity.ref)));
  return freezeJson({
    schema_version: state.snapshot.schema_version, mode: state.snapshot.mode, snapshot_id: state.snapshot.snapshot_id,
    visibility_scope_ref: state.snapshot.visibility_scope_ref, as_of: state.snapshot.as_of,
    completeness: state.snapshot.completeness, source_revisions: state.snapshot.source_revisions,
    entities, edges: state.snapshot.edges.filter(edge => visible.has(refKey(edge.source)) && visible.has(refKey(edge.target))),
    asset_bindings: state.snapshot.asset_bindings, capabilities: state.snapshot.capabilities,
  });
}

/** Selection is transient and scope-bound, never a second domain-state store. */
export function resolveSelection(state, selection) {
  if (!selection || scopeKey(selection.visibility_scope_ref) !== scopeKey(state.snapshot.visibility_scope_ref)) return null;
  const entity = selectEntity(state, selection.ref);
  if (!entity) return null;
  const port = selection.port ?? null;
  if (port !== null && !['IN', 'OUT', 'ECON', 'GOV'].includes(port)) return null;
  return freezeJson({ visibility_scope_ref: state.snapshot.visibility_scope_ref, ref: entity.ref, port, entity });
}

/** The legacy authored assembly is a public illustrative-only compatibility surface. */
export function selectIllustrativeWorld(state) {
  const view = selectWorld(state);
  requireWorld(view.mode === 'illustrative', 'WORLD_EVIDENCE');
  const assembly = view.entities.find(entity => entity.ref.kind === 'assembly');
  requireWorld(assembly?.availability === 'available', 'WORLD_REFERENCE');
  const assets = view.entities.filter(entity => entity.ref.kind === 'visual_asset' && entity.availability === 'available');
  requireWorld(assets.length > 0, 'WORLD_REFERENCE');
  const buildings = assets.map(entity => ({ ...cloneJson(entity.payload), id: entity.identity.visual_asset_id, label: entity.label }));
  const ids = new Set(buildings.map(building => building.id));
  // Geometry remains authored data. Its membership comes from normalized typed edges.
  const routes = assembly.payload.route_geometry;
  requireWorld(routes && Array.isArray(routes.work) && Array.isArray(routes.economy), 'WORLD_REFERENCE');
  const work = new Map(view.edges.filter(edge => edge.ref.kind === 'work_dependency').map(edge => [edge.ref.id, edge]));
  const economy = new Map(view.edges.filter(edge => edge.ref.kind === 'economic_movement').map(edge => [edge.ref.id, edge]));
  const join = (items, allowed) => items.filter(item => allowed.has(item.id)).map(item => {
    const edge = allowed.get(item.id);
    requireWorld(ids.has(edge.source.id) && ids.has(edge.target.id), 'WORLD_REFERENCE');
    requireWorld(item.source === edge.source.id && item.target === edge.target.id, 'WORLD_REFERENCE');
    return cloneJson(item);
  });
  return freezeJson({ ...cloneJson(assembly.payload.metadata), buildings, workRoutes: join(routes.work, work), economicLinks: join(routes.economy, economy) });
}

/** Static diagram geometry is only usable for the exact public authored assembly. */
export function joinIllustrativeDiagram(data, projection) {
  const expected = data.buildings.map(building => building.id).sort();
  const actual = projection.buildings?.map(building => building.id).sort();
  requireWorld(JSON.stringify(expected) === JSON.stringify(actual), 'WORLD_REFERENCE');
  const join = (geometry, records) => {
    const byId = new Map((geometry || []).map(record => [record.id, record]));
    requireWorld(byId.size === (geometry || []).length, 'WORLD_DUPLICATE');
    return records.map(record => { const value = byId.get(record.id); requireWorld(value, 'WORLD_REFERENCE'); return cloneJson(value); });
  };
  for (const [geometry, records] of [[projection.workRoutes, data.workRoutes], [projection.economicLinks, data.economicLinks]]) {
    for (const record of records) {
      const value = geometry?.find(item => item.id === record.id);
      requireWorld(value && value.source === record.source && value.target === record.target, 'WORLD_REFERENCE');
      // The original projection omits port labels; if present, they must agree.
      for (const key of ['sourcePort', 'targetPort']) if (Object.hasOwn(value, key)) requireWorld(value[key] === record[key], 'WORLD_REFERENCE');
    }
  }
  requireWorld(sha256Text(stableStringify(projection)) === '37180f687c209607200e6ab1e8ac7e909007dc4c023a857f6d2f3cf8c0db0ddc', 'WORLD_SOURCE');
  return freezeJson({ ...cloneJson(projection), buildings: join(projection.buildings, data.buildings),
    workRoutes: join(projection.workRoutes, data.workRoutes), economicLinks: join(projection.economicLinks, data.economicLinks) });
}
