// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Consume the same explicit art primitives as the CPU proof renderer.
const MINT = '#4CFFA9';
const ROOFS = new Map([
  ['upper-left-utility-13', 'risers'], ['upper-left-spine-14', 'risers'],
  ['upper-right-hall-11', 'canopy'], ['upper-right-hall-15', 'canopy'],
]);
const FIXTURES = ['Practical_warm_amber', 'SPAWN_green_4CFFA9_practical'];
const finite3 = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const close = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 1e-10;
const same3 = (a, b) => finite3(a) && finite3(b) && a.every((v, i) => close(v, b[i]));
const requireArt = (condition, message) => { if (!condition) throw new Error(`Reference art integrity: ${message}`); };
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,159}$/.test(value);

export function validateArtComposition(art, instances, routes) {
  requireArt(art?.format === 'spawn-reference-art/v1' && art.revision === 6, 'unsupported composition');
  const materials = art.materials;
  requireArt(materials && Object.keys(materials).sort().join(',') === 'canopy,graphite,mint', 'material inventory');
  for (const key of ['graphite', 'canopy']) {
    const material = materials[key];
    requireArt(/^#[0-9a-f]{6}$/i.test(material?.color) && Number.isFinite(material.roughness) && material.roughness >= 0 && material.roughness <= 1
      && Number.isFinite(material.metalness) && material.metalness >= 0 && material.metalness <= 1 && !material.unlit, `${key} material`);
  }
  requireArt(materials.mint?.color === MINT && materials.mint.unlit === true, 'mint material');
  const policy = art.fixturePolicy;
  requireArt(policy?.color === MINT && policy.pointIntensityScale === .58
    && JSON.stringify(policy.assetIds) === JSON.stringify(['grain', 'kit'])
    && JSON.stringify(policy.materialNames) === JSON.stringify(FIXTURES), 'fixture ownership and illumination policy');
  const byId = new Map(instances.map(row => [row.id, row]));
  requireArt(Array.isArray(art.roofs) && art.roofs.length === ROOFS.size, 'four selected roof treatments required');
  const selected = new Set(), roofIds = new Set();
  for (const roof of art.roofs) {
    const instance = byId.get(roof.instanceId);
    requireArt(identifier(roof.id) && !roofIds.has(roof.id) && !selected.has(roof.instanceId) && ROOFS.get(roof.instanceId) === roof.treatment, 'roof identity or treatment');
    selected.add(roof.instanceId); roofIds.add(roof.id);
    requireArt(roof.assetId === 'kit' && instance?.assetId === 'kit' && roof.node === instance.node, 'roof must bind its authored kit root');
    requireArt(Array.isArray(roof.boxes) && roof.boxes.length > 0 && roof.boxes.length <= 128, 'bounded roof primitive inventory');
    const names = new Set();
    for (const box of roof.boxes) {
      requireArt(identifier(box.name) && !names.has(box.name), 'unique box name'); names.add(box.name);
      requireArt(['graphite', 'canopy'].includes(box.material) && finite3(box.position) && box.position.every(v => Math.abs(v) < 100)
        && finite3(box.size) && box.size.every(v => v > 0 && v < 60), 'roof box geometry');
    }
  }
  const shape = art.fittingGeometry;
  requireArt(shape?.radialSegments === 8 && shape.capEnds === true && shape.thetaStart === 0
    && close(shape.thetaLength, 2 * Math.PI) && shape.radialConvention === 'x=sin(theta),z=cos(theta)', 'fitting tessellation');
  const expected = new Map();
  for (const route of routes) {
    if (route.kind !== 'work') continue;
    requireArt(route.attachments?.length === 2, 'work fittings require two bound sockets');
    for (const index of [0, 1]) {
      const attachment = route.attachments[index], point = route.points.at(index ? -1 : 0), adjacent = route.points.at(index ? -2 : 1);
      requireArt(['grain', 'kit'].includes(byId.get(attachment?.instanceId)?.assetId)
        && ['in', 'out'].includes(attachment?.socket) && finite3(point) && finite3(adjacent), 'work fitting must bind a named authored in/out socket');
      const delta = adjacent.map((v, i) => v - point[i]), span = Math.hypot(...delta);
      requireArt(span >= 1.2, 'work fitting incident route is too short');
      const key = `${attachment.instanceId}/${attachment.socket}`;
      if (!expected.has(key)) {
        const radius = Math.max(.12, Math.min(.21, (route.radius ?? .05) * 2.4));
        expected.set(key, { attachment, point, outward: delta.map(v => v / span), radius, length: Math.max(.65, radius * 4) });
      }
    }
  }
  requireArt(Array.isArray(art.fittings) && art.fittings.length === expected.size && expected.size <= 128, 'fitting inventory must cover unique work anchors');
  const anchors = new Set(), fittingIds = new Set();
  for (const fitting of art.fittings) {
    const key = `${fitting.attachment?.instanceId}/${fitting.attachment?.socket}`, source = expected.get(key);
    requireArt(identifier(fitting.id) && !fittingIds.has(fitting.id) && source && !anchors.has(key), 'fitting identity or anchor');
    anchors.add(key); fittingIds.add(fitting.id);
    requireArt(same3(fitting.point, source.point) && same3(fitting.outward, source.outward)
      && close(fitting.radius, source.radius) && close(fitting.length, source.length), 'fitting must retain route endpoints and direction');
    requireArt(Array.isArray(fitting.segments) && fitting.segments.length === 2, 'two fitting segments required');
    const [body, band] = fitting.segments, r = fitting.radius, length = fitting.length;
    requireArt(body.name === 'recessed-connector' && body.material === 'graphite'
      && close(body.radiusTop, r * .78) && close(body.radiusBottom, r) && close(body.height, length) && close(body.centerY, length * .35), 'connector geometry');
    requireArt(band.name === 'mint-status-band' && band.material === 'mint'
      && close(band.radiusTop, r * .84) && close(band.radiusBottom, r * .86) && close(band.height, .085) && close(band.centerY, length * .79), 'status band geometry');
  }
  return art;
}

function sourceMaterialState(material) {
  return JSON.stringify({ name: material.name, type: material.type, color: material.color?.getHex(), emissive: material.emissive?.getHex(),
    roughness: material.roughness, metalness: material.metalness, emissiveIntensity: material.emissiveIntensity,
    opacity: material.opacity, transparent: material.transparent, transmission: material.transmission, ior: material.ior,
    toneMapped: material.toneMapped, map: material.map?.uuid, normalMap: material.normalMap?.uuid });
}

export function createReferenceArt(THREE, composition, instances) {
  const materials = new Map(Object.entries(composition.materials).map(([name, spec]) => {
    const material = spec.unlit ? new THREE.MeshBasicMaterial({ color: spec.color, toneMapped: false })
      : new THREE.MeshStandardMaterial({ color: spec.color, metalness: spec.metalness, roughness: spec.roughness });
    material.name = `Reference_art_${name}`; return [name, material];
  }));
  const roofs = new Map(), fittings = [], originals = new Map(), diffuserCache = new Map(), diffuserEvidence = new Map();
  const placements = new Map(instances.map(row => [row.id, row]));
  let untouchedMaterialCount = 0, workGroup = null;
  const geometry = composition.fittingGeometry;
  const visible = object => { for (let item = object; item; item = item.parent) if (!item.visible) return false; return true; };
  const world = object => object.getWorldPosition(new THREE.Vector3());
  function material(assetId, objectName, original) {
    if (!originals.has(original)) originals.set(original, sourceMaterialState(original));
    if (!composition.fixturePolicy.assetIds.includes(assetId) || !composition.fixturePolicy.materialNames.includes(original?.name)) {
      untouchedMaterialCount++; return original;
    }
    // Cache by source material identity. The source material is never modified.
    let clone = diffuserCache.get(original);
    if (!clone) {
      clone = new THREE.MeshBasicMaterial({ color: composition.fixturePolicy.color, toneMapped: false });
      clone.name = `Reference_mint_${original.name}`;
      diffuserCache.set(original, clone);
      diffuserEvidence.set(clone, { sourceName: original.name, assetIds: new Set(), lastDraw: null });
    }
    diffuserEvidence.get(clone).assetIds.add(assetId);
    return clone;
  }
  function roof(instance, placed) {
    const spec = composition.roofs.find(row => row.instanceId === instance.id);
    if (!spec) return;
    requireArt(!roofs.has(instance.id) && placements.get(instance.id)?.node === spec.node && instance.assetId === 'kit', 'roof installed exactly once on its root');
    const group = new THREE.Group(); group.name = spec.id;
    const boxes = spec.boxes.map(box => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...box.size), materials.get(box.material));
      mesh.name = box.name; mesh.position.fromArray(box.position); mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh); return { mesh, spec: box };
    });
    placed.add(group); roofs.set(instance.id, { spec, placed, group, boxes });
  }
  function endpoints(group) {
    requireArt(!workGroup, 'fittings installed once'); workGroup = group;
    for (const spec of composition.fittings) {
      const wrapper = new THREE.Group(); wrapper.name = spec.id; wrapper.position.fromArray(spec.point);
      wrapper.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...spec.outward));
      for (const segment of spec.segments) {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(segment.radiusTop, segment.radiusBottom, segment.height,
          geometry.radialSegments, 1, !geometry.capEnds, geometry.thetaStart, geometry.thetaLength), materials.get(segment.material));
        mesh.name = segment.name; mesh.position.y = segment.centerY;
        mesh.castShadow = !composition.materials[segment.material].unlit; mesh.receiveShadow = mesh.castShadow;
        wrapper.add(mesh);
      }
      group.add(wrapper); fittings.push({ spec, wrapper });
    }
  }
  function recordDraw(drawnMaterial, frame, view, uniforms) {
    const row = diffuserEvidence.get(drawnMaterial); if (!row) return;
    row.lastDraw = { frame, view, color: `#${(uniforms?.diffuse?.value || drawnMaterial.color).getHexString()}`,
      toneMapped: drawnMaterial.toneMapped, type: drawnMaterial.type };
  }
  function evidence(frame, view) {
    const position = new THREE.Vector3();
    return {
      policy: 'grain-shared-art-r6/v1',
      roofs: composition.roofs.flatMap(spec => {
        const row = roofs.get(spec.instanceId); if (!row) return [];
        row.placed.updateWorldMatrix(true, true);
        const maximumPositionError = Math.max(0, ...row.boxes.map(box => {
          position.fromArray(box.spec.position).applyMatrix4(row.placed.matrixWorld);
          return world(box.mesh).distanceTo(position);
        }));
        return [{ instanceId: spec.instanceId, treatment: spec.treatment, meshCount: row.boxes.length, maximumPositionError }];
      }),
      fittings: { count: fittings.length, visibleCount: fittings.filter(row => visible(row.wrapper)).length,
        maximumPositionError: Math.max(0, ...fittings.map(row => world(row.wrapper).distanceTo(new THREE.Vector3(...row.spec.point)))),
        anchors: fittings.map(({ spec, wrapper }) => ({ ...spec.attachment, position: world(wrapper).toArray(),
          outward: new THREE.Vector3(0, 1, 0).applyQuaternion(wrapper.getWorldQuaternion(new THREE.Quaternion())).toArray() })) },
      diffuserMaterials: [...diffuserEvidence].map(([clone, row]) => ({ assetIds: [...row.assetIds].sort(), sourceName: row.sourceName,
        name: clone.name, type: clone.type, color: `#${clone.color.getHexString()}`, toneMapped: clone.toneMapped,
        renderedInCurrentFrame: row.lastDraw?.frame === frame && row.lastDraw?.view === view,
        lastDraw: row.lastDraw ? structuredClone(row.lastDraw) : null })),
      untouchedMaterialCount,
      materialScopeViolations: [...originals].flatMap(([original, before]) => sourceMaterialState(original) === before ? [] : [original.name]),
    };
  }
  // The scene lifecycle owns attached mesh resources. Release unattached cache
  // references here, including materials allocated before a cancelled load.
  function dispose() {
    for (const value of [...materials.values(), ...diffuserCache.values()]) value.dispose();
    roofs.clear(); fittings.length = 0; originals.clear(); diffuserCache.clear(); diffuserEvidence.clear();
  }
  return { material, roof, endpoints, recordDraw, evidence, dispose };
}
