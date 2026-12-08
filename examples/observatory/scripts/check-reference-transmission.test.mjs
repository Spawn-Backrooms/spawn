// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../web/vendor/three.module.js';
import { architecturalMaterialPolicy } from '../web/reference/architectural-materials.js';
import { createPracticalLightMaterialOptimizer } from '../web/reference/practical-light-shader.js';

test('physical glass transmits the architectural shadow pass even with opaque alpha', () => {
  const glass = new THREE.MeshPhysicalMaterial({
    transmission: .96, ior: 1.46, roughness: .08, clearcoat: .22,
    clearcoatRoughness: .08, transparent: false, opacity: 1, side: THREE.FrontSide,
  });
  assert.deepEqual(architecturalMaterialPolicy(glass), { castShadow: false, transmissive: true });
  assert.equal(glass.transmission, .96);
  assert.equal(glass.transparent, false);
  assert.equal(glass.opacity, 1);
  assert.equal(glass.side, THREE.FrontSide);
});

test('solid envelopes cast shadows while existing low-alpha panes retain their policy', () => {
  const concrete = new THREE.MeshStandardMaterial({ roughness: .86 });
  const pane = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: .08 });
  assert.deepEqual(architecturalMaterialPolicy(concrete), { castShadow: true, transmissive: false });
  assert.deepEqual(architecturalMaterialPolicy(pane), { castShadow: false, transmissive: false });
  pane.opacity = .98;
  assert.deepEqual(architecturalMaterialPolicy(pane), { castShadow: true, transmissive: false });
  pane.opacity = .97;
  assert.equal(architecturalMaterialPolicy(pane).castShadow, false);
});

test('mixed-material meshes suppress the opaque shadow if any surface transmits', () => {
  const concrete = new THREE.MeshStandardMaterial();
  const glass = new THREE.MeshPhysicalMaterial({ transmission: .96 });
  const pane = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: .08 });
  assert.deepEqual(architecturalMaterialPolicy([concrete, glass]), { castShadow: false, transmissive: true });
  assert.deepEqual(architecturalMaterialPolicy([glass, concrete]), { castShadow: false, transmissive: true });
  assert.deepEqual(architecturalMaterialPolicy([concrete, pane]), { castShadow: false, transmissive: false });
  assert.deepEqual(architecturalMaterialPolicy([concrete, concrete.clone()]), { castShadow: true, transmissive: false });
  assert.deepEqual(architecturalMaterialPolicy([]), { castShadow: false, transmissive: false });
  assert.deepEqual(architecturalMaterialPolicy(null), { castShadow: false, transmissive: false });
});

test('practical-light optimization preserves physical transmission and volume inputs', () => {
  const map = new THREE.Texture();
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'Glass_thin_transmission_slate', color: '#cad5da',
    transmission: .96, transmissionMap: map, ior: 1.46,
    roughness: .08, metalness: 0, clearcoat: .22, clearcoatRoughness: .08,
    thickness: .017, thicknessMap: map, attenuationColor: '#e4ebed', attenuationDistance: 20,
    transparent: false, opacity: 1, side: THREE.FrontSide,
  });
  const before = glass.toJSON();
  const optimized = createPracticalLightMaterialOptimizer().optimize(glass);
  assert.notEqual(optimized, glass);
  for (const property of ['transmission', 'transmissionMap', 'ior', 'roughness', 'metalness',
    'clearcoat', 'clearcoatRoughness', 'thickness', 'thicknessMap', 'attenuationDistance',
    'transparent', 'opacity', 'side']) assert.equal(optimized[property], glass[property], property);
  assert.deepEqual(optimized.color, glass.color);
  assert.deepEqual(optimized.attenuationColor, glass.attenuationColor);
  assert.deepEqual(architecturalMaterialPolicy(optimized), { castShadow: false, transmissive: true });
  assert.deepEqual(glass.toJSON(), before, 'authored material remains unchanged');
});
