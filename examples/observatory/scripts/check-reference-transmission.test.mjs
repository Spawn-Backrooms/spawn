// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../web/vendor/three.module.js';
import { architecturalMaterialPolicy, trilinearThinGlassTransmission, createThinGlassTransmissionOptimizer } from '../web/reference/architectural-materials.js';
import { createPracticalLightMaterialOptimizer } from '../web/reference/practical-light-shader.js';

const filterPolicy = 'authored-thin-glass-trilinear-existing-lod-v1';
const bicubicSample = 'return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );';
const trilinearSample = 'return textureLod( transmissionSamplerMap, fragCoord.xy, lod );';
const transmissionSource = THREE.ShaderChunk.transmission_pars_fragment;
const authoredGlass = values => new THREE.MeshPhysicalMaterial({
  name: 'Glass_thin_transmission_slate', transmission: 1, thickness: 0,
  roughness: .035, ior: 1.46, clearcoat: .22, clearcoatRoughness: .08, ...values,
});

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

test('thin glass changes only the transmission texture filter and retains the vendored IOR/roughness LOD', () => {
  const filtered = trilinearThinGlassTransmission(transmissionSource);
  assert.ok(filtered.includes(trilinearSample));
  assert.equal(filtered.includes(bicubicSample), false);
  assert.equal(filtered.replace(trilinearSample, bicubicSample), transmissionSource,
    'refraction, attenuation, tint, Fresnel and all other transmission shader bytes remain unchanged');
  assert.ok(filtered.includes('float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );'));
  assert.ok(filtered.includes('return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );'));
  assert.equal(THREE.ShaderChunk.transmission_pars_fragment, transmissionSource, 'shared vendor shader is untouched');
});

test('changed or ambiguous transmission and IOR sampling anchors fail closed', () => {
  for (const malformed of [
    null, '', `${transmissionSource}\n${transmissionSource}`,
    transmissionSource.replace('vec4 getTransmissionSample(', 'vec4 getOtherSample('),
    transmissionSource.replace('float applyIorToRoughness(', 'float applyOtherRoughness('),
    transmissionSource.replace('log2( transmissionSamplerSize.x )', 'log2( transmissionSamplerSize.y )'),
    transmissionSource.replace('ior * 2.0 - 2.0', 'ior * 3.0 - 2.0'),
    transmissionSource.replace(bicubicSample, `${bicubicSample}\n\t\t${bicubicSample}`),
    transmissionSource.replace(bicubicSample, 'return textureBicubic( transmissionSamplerMap, fragCoord.xy, 0.0 );'),
    `${transmissionSource}\nvec4 getTransmissionSample( vec2 coord ) { return vec4( 0.0 ); }`,
    `${transmissionSource}\nfloat applyIorToRoughness( float value ) { return value; }`,
    trilinearThinGlassTransmission(transmissionSource),
  ]) assert.throws(() => trilinearThinGlassTransmission(malformed), /Thin glass transmission/);
});

test('thin glass filtering requires owned low-roughness zero-volume glass and preserves source properties', () => {
  const texture = new THREE.Texture(), normal = new THREE.Texture();
  const original = authoredGlass({
    color: '#f6f8fa', specularColor: '#e4ebed', specularIntensity: .8,
    map: texture, roughnessMap: texture, transmissionMap: texture, normalMap: normal,
    thicknessMap: texture, attenuationColor: '#c7d8e2', attenuationDistance: 20,
    transparent: false, opacity: 1, side: THREE.FrontSide,
  });
  original.normalScale.set(.8, .7); original.userData = { source: 'authored' };
  const before = original.toJSON(), version = original.version;
  const optimizer = createThinGlassTransmissionOptimizer(), filtered = optimizer.optimize(original, 'grain');
  assert.notEqual(filtered, original);
  for (const property of ['name', 'transmission', 'thickness', 'roughness', 'ior', 'clearcoat', 'clearcoatRoughness',
    'metalness', 'specularIntensity', 'map', 'roughnessMap', 'transmissionMap', 'normalMap', 'thicknessMap',
    'attenuationDistance', 'transparent', 'opacity', 'side', 'depthWrite', 'depthTest']) {
    assert.equal(filtered[property], original[property], property);
  }
  for (const property of ['color', 'specularColor', 'attenuationColor', 'normalScale', 'userData']) {
    assert.deepEqual(filtered[property], original[property], property);
  }
  assert.deepEqual(original.toJSON(), before); assert.equal(original.version, version);
  for (const assetId of ['masters', 'other', 'GRAIN', undefined, null]) {
    assert.equal(optimizer.optimize(original, assetId), original, 'asset scope is checked before the populated cache');
  }
  assert.equal(optimizer.optimize(null, 'grain'), null);
  const standard = new THREE.MeshStandardMaterial({ name: original.name, roughness: 0 });
  assert.equal(optimizer.optimize(standard, 'grain'), standard);
  for (const values of [
    { name: 'Glass_original_master' }, { name: `${original.name}_copy` },
    { thickness: .001 }, { thickness: NaN },
    { transmission: 0 }, { transmission: -1 }, { transmission: NaN }, { transmission: Infinity },
    { roughness: -.001 }, { roughness: .050001 }, { roughness: NaN }, { roughness: Infinity },
  ]) {
    const material = authoredGlass(values);
    assert.equal(optimizer.optimize(material, 'kit'), material, JSON.stringify(values));
  }
  for (const roughness of [0, .05]) {
    const material = authoredGlass({ roughness });
    assert.notEqual(optimizer.optimize(material, 'kit'), material, 'inclusive low-roughness boundaries remain eligible');
  }
  assert.deepEqual(optimizer.getEvidence(), { policy: filterPolicy, eligibleMaterials: 3, compiledMaterials: 0, compiledShaders: 0 });
});

test('thin glass composes prior practical hooks and stable cache keys without counting shader variants as materials', () => {
  const original = authoredGlass();
  let calls = 0, hookThis, hookRenderer;
  const compile = original.onBeforeCompile = function (shader, renderer) {
    calls++; hookThis = this; hookRenderer = renderer;
    shader.uniforms.authoredRoughness = { value: this.roughness };
    shader.fragmentShader += '\n// prior authored hook';
  };
  const key = original.customProgramCacheKey = function () { return `authored:${this.name}`; };
  const beforeRender = original.onBeforeRender = function () {};
  const practical = createPracticalLightMaterialOptimizer(), optimizer = createThinGlassTransmissionOptimizer();
  const practicalClone = practical.optimize(original), filtered = optimizer.optimize(practicalClone, 'grain');
  const expectedKey = `authored:${original.name}|spawn-practical-zero-contribution-v1|${filterPolicy}`;
  assert.equal(optimizer.optimize(practicalClone, 'grain'), filtered);
  assert.equal(optimizer.optimize(practicalClone, 'kit'), filtered);
  assert.equal(optimizer.optimize(filtered, 'grain'), filtered);
  assert.equal(filtered.onBeforeRender, beforeRender);
  assert.equal(filtered.customProgramCacheKey(), expectedKey);
  const renderer = {};
  for (let variant = 0; variant < 2; variant++) {
    const shader = { fragmentShader: THREE.ShaderLib.physical.fragmentShader, uniforms: {} };
    filtered.onBeforeCompile(shader, renderer);
    assert.equal(hookThis, filtered); assert.equal(hookRenderer, renderer);
    assert.equal(shader.uniforms.authoredRoughness.value, original.roughness);
    assert.ok(shader.fragmentShader.includes('if ( directLight.visible )'));
    assert.ok(shader.fragmentShader.includes(trilinearSample));
    assert.equal(shader.fragmentShader.includes('#include <transmission_pars_fragment>'), false);
    assert.equal(shader.fragmentShader.includes('#include <lights_fragment_begin>'), false);
    assert.ok(shader.fragmentShader.endsWith('// prior authored hook'));
    assert.equal(filtered.customProgramCacheKey(), expectedKey);
  }
  assert.equal(calls, 2);
  assert.deepEqual(optimizer.getEvidence(), { policy: filterPolicy, eligibleMaterials: 1, compiledMaterials: 1, compiledShaders: 2 });
  assert.deepEqual(practical.getEvidence(), { optimizedMaterials: 1, compiledShaders: 2 });
  const second = optimizer.optimize(practical.optimize(authoredGlass()), 'kit');
  second.onBeforeCompile({ fragmentShader: THREE.ShaderLib.physical.fragmentShader, uniforms: {} }, renderer);
  assert.deepEqual(optimizer.getEvidence(), { policy: filterPolicy, eligibleMaterials: 2, compiledMaterials: 2, compiledShaders: 3 });
  assert.equal(original.onBeforeCompile, compile); assert.equal(original.customProgramCacheKey, key);
  assert.equal(original.onBeforeRender, beforeRender); assert.equal(original.customProgramCacheKey(), `authored:${original.name}`);
  assert.equal(practicalClone.customProgramCacheKey(), `authored:${original.name}|spawn-practical-zero-contribution-v1`);
  const evidence = optimizer.getEvidence(); evidence.compiledMaterials = 99;
  assert.equal(optimizer.getEvidence().compiledMaterials, 2, 'returned evidence is isolated');
  assert.notEqual(createThinGlassTransmissionOptimizer().optimize(original, 'grain'), filtered, 'scene lifecycles do not share clones');
  const defaultMaterial = authoredGlass(), defaultKey = defaultMaterial.customProgramCacheKey();
  assert.equal(optimizer.optimize(defaultMaterial, 'grain').customProgramCacheKey(), `${defaultKey}|${filterPolicy}`);
  assert.equal(defaultMaterial.customProgramCacheKey(), defaultKey, 'default hook-derived source key remains unchanged');
});

test('missing, duplicated or prior-replaced transmission includes fail before recording compiled evidence', () => {
  const optimizer = createThinGlassTransmissionOptimizer(), material = optimizer.optimize(authoredGlass(), 'grain');
  for (const fragmentShader of ['', null, '#include <transmission_pars_fragment>\n#include <transmission_pars_fragment>']) {
    assert.throws(() => material.onBeforeCompile({ fragmentShader }, {}), /exactly one transmission include/);
  }
  const priorReplaced = authoredGlass();
  priorReplaced.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <transmission_pars_fragment>', transmissionSource); };
  assert.throws(() => optimizer.optimize(priorReplaced, 'kit').onBeforeCompile({ fragmentShader: THREE.ShaderLib.physical.fragmentShader }, {}), /exactly one transmission include/);
  assert.deepEqual(optimizer.getEvidence(), { policy: filterPolicy, eligibleMaterials: 2, compiledMaterials: 0, compiledShaders: 0 });
});
