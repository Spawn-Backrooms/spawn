// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../web/vendor/three.module.js';
import { createWorkLinkGlow, configureWorkLinkGlow } from '../web/reference/work-link-glow.js';

const scene = JSON.parse(await readFile(new URL('../web/reference/scene-r3.json', import.meta.url), 'utf8'));
const profile = { enabled: true, widthPixels: 4, opacity: 0.16 };
const vertices = [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]];
function dispose(mesh) { mesh.geometry.dispose(); mesh.material.dispose(); }

test('halo geometry retains every exact manifest endpoint pair in finite triangle attributes', () => {
  const routes = scene.routes.filter(route => route.kind === 'work');
  assert.ok(routes.length > 0);
  for (const route of routes) {
    const before = structuredClone(route.points);
    const frozen = Object.freeze(route.points.map(point => Object.freeze([...point])));
    const mesh = createWorkLinkGlow(frozen, route.color || '#4CFFA9');
    try {
      const { geometry } = mesh;
      assert.equal(geometry.index, null);
      const position = geometry.getAttribute('position'), start = geometry.getAttribute('segmentStart'), end = geometry.getAttribute('segmentEnd'), corner = geometry.getAttribute('segmentCorner');
      const count = (route.points.length - 1) * 6;
      for (const attribute of [position, start, end, corner]) {
        assert.equal(attribute.count, count);
        assert.ok([...attribute.array].every(Number.isFinite));
      }
      assert.equal(count % 3, 0);
      for (let segment = 0; segment < route.points.length - 1; segment++) {
        for (let i = 0; i < 6; i++) {
          const index = segment * 6 + i;
          assert.deepEqual(Array.from(start.array.slice(index * 3, index * 3 + 3)), route.points[segment].map(Math.fround));
          assert.deepEqual(Array.from(end.array.slice(index * 3, index * 3 + 3)), route.points[segment + 1].map(Math.fround));
          assert.deepEqual(Array.from(corner.array.slice(index * 2, index * 2 + 2)), vertices[i]);
          assert.deepEqual(Array.from(position.array.slice(index * 3, index * 3 + 3)), route.points[segment + vertices[i][0]].map(Math.fround));
        }
      }
      assert.ok(Number.isFinite(geometry.boundingSphere.radius));
      assert.equal(mesh.frustumCulled, false, 'screen-space expansion cannot be culled by the unexpanded source bound');
      assert.deepEqual(frozen, before);
      assert.deepEqual(route.points, before);
    } finally { dispose(mesh); }
  }
});

test('multi-segment geometry preserves ordering without inventing curves or interpolated endpoints', () => {
  const points = [[0, 0, 0], [1.25, 2.5, -3.75], [8, 1, -6]];
  const mesh = createWorkLinkGlow(points, '#4CFFA9');
  try {
    assert.equal(mesh.geometry.getAttribute('position').count, 12);
    const start = mesh.geometry.getAttribute('segmentStart');
    assert.deepEqual(Array.from(start.array.slice(18, 21)), points[1]);
    points[1][0] = 999;
    assert.deepEqual(Array.from(start.array.slice(18, 21)), [1.25, 2.5, -3.75]);
  } finally { dispose(mesh); }
});

test('material has the additive, depth-tested, unlit display contract and ordinary disposable resources', () => {
  const color = new THREE.Color('#4CFFA9');
  const mesh = createWorkLinkGlow([[0, 0, 0], [1, 1, -1]], color);
  const material = mesh.material;
  try {
    assert.equal(material.isShaderMaterial, true);
    assert.equal(material.blending, THREE.AdditiveBlending);
    assert.equal(material.depthTest, true);
    assert.equal(material.depthWrite, false);
    assert.equal(material.toneMapped, false);
    assert.equal(material.transparent, true);
    assert.equal(material.forceSinglePass, true, 'a flat additive ribbon needs only one two-sided draw');
    assert.equal(material.lights, false);
    assert.equal(mesh.visible, false);
    assert.equal(material.uniforms.glowColor.value.getHexString(), '4cffa9');
    assert.notEqual(material.uniforms.glowColor.value, color);
    assert.ok(material.fragmentShader.includes('#include <colorspace_fragment>'));
    assert.equal(THREE.ShaderChunk.colorspace_fragment, 'gl_FragColor = linearToOutputTexel( gl_FragColor );');
    assert.equal(material.fragmentShader.includes('<tonemapping_fragment>'), false);
    const root = new THREE.Group(); root.add(mesh);
    const geometries = [], materials = [];
    root.traverse(object => { if (object.geometry) geometries.push(object.geometry); if (object.material) materials.push(object.material); });
    assert.deepEqual(geometries, [mesh.geometry]);
    assert.deepEqual(materials, [material]);
    let geometryDisposed = false, materialDisposed = false;
    mesh.geometry.addEventListener('dispose', () => { geometryDisposed = true; });
    material.addEventListener('dispose', () => { materialDisposed = true; });
    dispose(mesh);
    assert.equal(geometryDisposed, true); assert.equal(materialDisposed, true);
  } finally { dispose(mesh); }
});

test('configuration uses CSS viewport dimensions and disables glow without rewriting geometry', () => {
  const mesh = createWorkLinkGlow([[0, 0, 0], [1, 1, -1]], '#4CFFA9');
  try {
    const geometry = mesh.geometry, material = mesh.material, version = material.version;
    const before = new Float32Array(geometry.getAttribute('position').array);
    assert.equal(configureWorkLinkGlow(mesh, profile, 1280, 720, 0.004), mesh);
    assert.deepEqual(material.uniforms.viewportSize.value.toArray(), [1280, 720]);
    assert.equal(material.uniforms.widthPixels.value, 4);
    assert.equal(material.uniforms.opacity.value, 0.16);
    assert.equal(material.opacity, 0.16);
    assert.equal(material.uniforms.fogDensity.value, 0.004);
    assert.equal(mesh.visible, true);
    configureWorkLinkGlow(mesh, { enabled: false, widthPixels: 0, opacity: 0 }, 676, 380.25, 0);
    assert.equal(mesh.visible, false);
    assert.deepEqual(material.uniforms.viewportSize.value.toArray(), [676, 380.25]);
    assert.equal(mesh.geometry, geometry); assert.equal(mesh.material, material);
    assert.equal(material.version, version, 'uniform updates do not recompile the material');
    assert.deepEqual(geometry.getAttribute('position').array, before);
  } finally { dispose(mesh); }
});

test('invalid construction and configuration fail before changing a valid configured mesh', () => {
  for (const points of [null, [], [[0, 0, 0]], [[0, 0], [1, 1, 1]], [[0, NaN, 0], [1, 1, 1]], [[0, Infinity, 0], [1, 1, 1]], [[0, 1e100, 0], [1, 1, 1]], [[0, '0', 0], [1, 1, 1]]]) {
    assert.throws(() => createWorkLinkGlow(points, '#4CFFA9'), /Work-link glow/);
  }
  for (const color of [null, 'green', '#4cfa', -1, new THREE.Color(NaN, 0, 0)]) {
    assert.throws(() => createWorkLinkGlow([[0, 0, 0], [1, 1, 1]], color), /Work-link glow/);
  }
  const mesh = createWorkLinkGlow([[0, 0, 0], [1, 1, -1]], '#4CFFA9');
  try {
    configureWorkLinkGlow(mesh, profile, 1280, 720, 0.004);
    const calls = [
      [null, 1280, 720, 0],
      [{ ...profile, enabled: 1 }, 1280, 720, 0],
      [{ ...profile, widthPixels: 0 }, 1280, 720, 0],
      [{ ...profile, widthPixels: NaN }, 1280, 720, 0],
      [{ ...profile, opacity: 1.1 }, 1280, 720, 0],
      [{ ...profile, opacity: -1 }, 1280, 720, 0],
      [profile, 0, 720, 0], [profile, 1280, Infinity, 0], [profile, 1280, 720, -1],
    ];
    for (const args of calls) assert.throws(() => configureWorkLinkGlow(mesh, ...args), /Work-link glow|Enabled work-link glow/);
    assert.equal(mesh.visible, true);
    assert.deepEqual(mesh.material.uniforms.viewportSize.value.toArray(), [1280, 720]);
    assert.equal(mesh.material.uniforms.widthPixels.value, 4);
    assert.equal(mesh.material.uniforms.opacity.value, 0.16);
    assert.equal(mesh.material.uniforms.fogDensity.value, 0.004);
    assert.throws(() => configureWorkLinkGlow(new THREE.Mesh(), profile, 1280, 720, 0), /created by this helper/);
  } finally { dispose(mesh); }
});
