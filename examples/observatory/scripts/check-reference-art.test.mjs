// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Bounded R6 art acceptance: retained cameras and stone, shared geometry,
// material ownership and rejection of malformed but re-hashed scene data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../web/vendor/three.module.js';
import { createReferenceArt, validateArtComposition } from '../web/reference/reference-art-r6.js';
import { computeCameraDigests, sha256Hex, verifyScenePackage } from '../web/reference/integrity.js';

const web = new URL('../web/', import.meta.url);
const sourceRoot = new URL('../source/reference-r3/', import.meta.url);
const scene = JSON.parse(await readFile(new URL('reference/scene-r3.json', web), 'utf8'));
const manifest = JSON.parse(await readFile(new URL('reference/asset-manifest.json', web), 'utf8'));
const BASE_CAMERAS = Object.freeze({
  world: '82abd339ef5bd28af718177c73ba69faa6a70a4dd04a8d8cf1b43622e78c89a8',
  room: '5b5eb9a820f1ac0f15462e039edd5e6da41fce1ccc92bb5d66b0ac647806d7f8',
  interior: '856cd8b70204060e9c235de73809ec3f9a887ee98d1e9fec1057c7d27784bf27',
  neutral: '7c2cc8f01e46d04120c0399bbed4ea6d8a04b8b813559a305f248e28c558a30a',
});
const BASE_STONE = Object.freeze({
  'concrete-neutral-r3.png': '2d978188a0a7a3ffeafc22c3ab9ee73a1d4a9f35fb2abca2d3a9338ef77e289c',
  'concrete-dark-r3.png': 'a4976d614df4d6e2db0c046b385dddff7389492fed6ea7564ca4fda430b8916f',
  'concrete-normal-r3.png': '707d2ec8909b3656c73a13777ed184b1536337c6913d816e86e9485ac8a2493e',
});
function deepFreeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
}
function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label);
  assert.ok(actual.every((value, index) => Number.isFinite(value) && Math.abs(value - expected[index]) <= 1e-6),
    `${label}: ${JSON.stringify(actual)} versus ${JSON.stringify(expected)}`);
}
function makeArt() { return createReferenceArt(THREE, deepFreeze(structuredClone(scene.artComposition)), deepFreeze(structuredClone(scene.instances))); }

test('R6 retains all four cf9d22ba camera digests and the three exact stone texture sources', async () => {
  assert.deepEqual(await computeCameraDigests(scene.cameras), BASE_CAMERAS);
  for (const [name, expected] of Object.entries(BASE_STONE)) assert.equal(await sha256Hex(await readFile(new URL(name, sourceRoot))), expected, name);
});

test('mint fixtures replace only the named authored material assignments without changing source materials', () => {
  const art = makeArt(), sources = [];
  try {
    for (const assetId of ['grain', 'kit', 'masters', 'unrecognized']) {
      for (const name of ['Practical_warm_amber', 'SPAWN_green_4CFFA9_practical', 'Concrete_neutral', 'Copper_natural', 'Glass_thin_transmission_slate']) {
        const material = new THREE.MeshStandardMaterial({ color: '#909090', roughness: .81, metalness: .12, emissive: '#112233', emissiveIntensity: .4 });
        material.name = name; sources.push(material);
        const before = material.toJSON(), actual = art.material(assetId, 'synthetic-fixture', material);
        const eligible = ['grain', 'kit'].includes(assetId) && ['Practical_warm_amber', 'SPAWN_green_4CFFA9_practical'].includes(name);
        assert.deepEqual(material.toJSON(), before, `${assetId}/${name} source mutation`);
        if (eligible) {
          assert.notEqual(actual, material); assert.equal(actual.type, 'MeshBasicMaterial');
          assert.equal(actual.color.getHexString(), '4cffa9'); assert.equal(actual.toneMapped, false);
          assert.equal(actual.transparent, false); assert.equal(actual.depthTest, true); assert.equal(actual.depthWrite, true);
          assert.equal(art.material(assetId, 'second-fixture', material), actual, 'Repeated assignment reuses the scoped material clone');
          assert.equal(art.material('masters', 'same-material-on-a-master', material), material, 'A cached authored clone cannot cross the master ownership boundary');
        } else assert.equal(actual, material, `${assetId}/${name} must retain its original material object`);
      }
    }
  } finally { art.dispose(); sources.forEach(material => material.dispose()); }
});

test('roof boxes use explicit shared supports and exact fixed placement transforms', () => {
  const art = makeArt(), before = JSON.stringify(scene.artComposition);
  try {
    for (const recipe of scene.artComposition.roofs) {
      const instance = scene.instances.find(row => row.id === recipe.instanceId), placed = new THREE.Group();
      placed.position.fromArray(instance.position); placed.rotation.set(...instance.rotation); placed.scale.fromArray(instance.scale);
      const original = new THREE.Group(); original.name = 'untouched-original-root'; placed.add(original);
      art.roof(instance, placed); placed.updateMatrixWorld(true);
      assert.equal(placed.children.includes(original), true); assert.equal(original.children.length, 0);
      const meshes = []; placed.traverse(object => { if (object.isMesh) meshes.push(object); });
      assert.equal(meshes.length, recipe.boxes.length);
      for (let index = 0; index < recipe.boxes.length; index++) {
        const spec = recipe.boxes[index], mesh = meshes[index];
        const expected = new THREE.Vector3(...spec.position).applyMatrix4(placed.matrixWorld);
        near(mesh.getWorldPosition(new THREE.Vector3()).toArray(), expected.toArray(), `${recipe.instanceId}/${spec.name} center`);
        assert.equal(mesh.geometry.type, 'BoxGeometry');
        near([mesh.geometry.parameters.width, mesh.geometry.parameters.height, mesh.geometry.parameters.depth], spec.size, `${recipe.instanceId}/${spec.name} size`);
        assert.equal(mesh.castShadow, true); assert.equal(mesh.receiveShadow, true);
      }
    }
    const unrelated = new THREE.Group();
    art.roof({ id: 'unrelated-instance', assetId: 'kit' }, unrelated);
    assert.equal(unrelated.children.length, 0, 'The art layer does not decorate other catalog placements');
    assert.equal(JSON.stringify(scene.artComposition), before);
  } finally { art.dispose(); }
});

test('all fifty-four fittings retain exact route anchors, direction and shared closed cylinder dimensions', () => {
  const art = makeArt(), group = new THREE.Group();
  try {
    art.endpoints(group); group.updateMatrixWorld(true);
    assert.equal(group.children.length, 54);
    assert.equal(group.children.length, scene.artComposition.fittings.length);
    for (let index = 0; index < group.children.length; index++) {
      const wrapper = group.children[index], spec = scene.artComposition.fittings[index];
      near(wrapper.getWorldPosition(new THREE.Vector3()).toArray(), spec.point, `${spec.id} anchor`);
      near(new THREE.Vector3(0, 1, 0).applyQuaternion(wrapper.quaternion).toArray(), spec.outward, `${spec.id} axis`);
      assert.equal(wrapper.children.length, spec.segments.length + (spec.branches?.length ?? 0));
      for (let segment = 0; segment < spec.segments.length; segment++) {
        const mesh = wrapper.children[segment], expected = spec.segments[segment];
        assert.equal(mesh.geometry.type, 'CylinderGeometry');
        near([mesh.geometry.parameters.radiusTop, mesh.geometry.parameters.radiusBottom, mesh.geometry.parameters.height],
          [expected.radiusTop, expected.radiusBottom, expected.height], `${spec.id}/${expected.name} dimensions`);
        assert.equal(mesh.geometry.parameters.radialSegments, scene.artComposition.fittingGeometry.radialSegments);
        assert.equal(mesh.geometry.parameters.openEnded, !scene.artComposition.fittingGeometry.capEnds);
        near(mesh.position.toArray(), [0, expected.centerY, 0], `${spec.id}/${expected.name} center`);
      }
    }
    const keys = scene.artComposition.fittings.map(row => `${row.attachment.instanceId}/${row.attachment.socket}`);
    assert.equal(new Set(keys).size, 54, 'Repeated work routes share one physical fitting at each socket');
  } finally { art.dispose(); }
});

async function rejectArtMutation(change, pattern) {
  const mutated = structuredClone(scene); change(mutated.artComposition);
  const bytes = Buffer.from(JSON.stringify(mutated, null, 2) + '\n');
  const rebound = structuredClone(manifest), row = rebound.files.find(file => file.role === 'scene');
  row.bytes = bytes.length; row.sha256 = await sha256Hex(bytes);
  let dependencyReads = 0;
  await assert.rejects(verifyScenePackage(rebound, async file => {
    if (file.id === rebound.sceneId) return bytes;
    dependencyReads++; return new Uint8Array(await readFile(new URL(file.url, web)));
  }), pattern);
  assert.equal(dependencyReads, 0, 'Invalid shared art must fail before loading any model or reference image');
}

test('re-hashed shared art cannot redirect roofs to masters or unbound instances', async () => {
  await rejectArtMutation(art => { art.roofs[0].assetId = 'masters'; }, /art|roof/i);
  await rejectArtMutation(art => { art.roofs[0].instanceId = 'unbound-instance'; }, /art|roof/i);
  await rejectArtMutation(art => { art.roofs[0].node = 'not-the-bound-node'; }, /art|roof/i);
});

test('re-hashed shared art rejects invalid primitive dimensions and displaced or duplicated socket fittings', async () => {
  await rejectArtMutation(art => { art.roofs[0].boxes[0].size[0] = 0; }, /art|roof|size/i);
  await rejectArtMutation(art => { art.roofs[0].boxes[0].position[0] = null; }, /art|roof|position/i);
  await rejectArtMutation(art => { art.fittings[0].point[0] += 1; }, /art|fitting|endpoint|anchor/i);
  await rejectArtMutation(art => { art.fittings[0].outward = [0, 0, 0]; }, /art|fitting|direction/i);
  await rejectArtMutation(art => { art.fittings[1].attachment = structuredClone(art.fittings[0].attachment); }, /art|fitting|socket|duplicate/i);
});

test('re-hashed mint policy cannot recolor masters or stone or change the approved fixture treatment', async () => {
  await rejectArtMutation(art => { art.fixturePolicy.assetIds.push('masters'); }, /art|fixture|policy/i);
  await rejectArtMutation(art => { art.fixturePolicy.materialNames.push('Concrete_neutral'); }, /art|fixture|policy/i);
  await rejectArtMutation(art => { art.fixturePolicy.color = '#00ffff'; }, /art|fixture|policy/i);
  await rejectArtMutation(art => { art.fixturePolicy.pointIntensityScale = 2; }, /art|fixture|policy/i);
});

test('reversing and shuffling work routes retains four stable junctions and their ten rendered branches', () => {
  const source = scene.artComposition;
  for (const routes of [[...scene.routes].reverse(), [...scene.routes.slice(17), ...scene.routes.slice(0, 17)]]) {
    assert.equal(validateArtComposition(source, scene.instances, routes), source);
  }
  const art = makeArt(), group = new THREE.Group();
  try {
    art.endpoints(group);
    const junctions = source.fittings.filter(f => f.branches?.length);
    assert.equal(junctions.length, 4);
    assert.equal(junctions.reduce((n, f) => n + f.branches.length, 0), 10);
    for (const junction of junctions) {
      const parent = group.getObjectByName(junction.id);
      for (const branch of junction.branches) {
        const node = parent.getObjectByName(branch.routeId);
        near(node.getWorldPosition(new THREE.Vector3()).toArray(), junction.point, branch.routeId);
        near(new THREE.Vector3(0, 1, 0).applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion())).toArray(),
          branch.outward, branch.routeId);
        assert.equal(node.children.length, 2);
        assert.equal(node.children[1].material.toneMapped, false);
        assert.equal('#' + node.children[1].material.color.getHexString(), '#4cffa9');
      }
    }
    group.visible = false;
    assert.ok(art.evidence(0, 'world').fittings.anchors.flatMap(f => f.branches).every(b => !b.visible));
  } finally { art.dispose(); }
});

test('re-hashed art rejects a turned mount, a missing terminal and a substituted route', async () => {
  for (const change of [
    f => { f.outward = f.branches[0].outward; },
    f => { f.branches.pop(); },
    f => { f.branches[0].routeId = f.branches[1].routeId; },
    f => { f.branches[0].segments[0].height *= 2; },
  ]) await rejectArtMutation(art => change(art.fittings.find(f => f.branches?.length)), /junction/i);
});
