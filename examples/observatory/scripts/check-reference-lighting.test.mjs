// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../web/vendor/three.module.js';
import { guardPointLightBRDF, createPracticalLightMaterialOptimizer } from '../web/reference/practical-light-shader.js';

const pointStart = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
const spotStart = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
const directCall = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const source = THREE.ShaderChunk.lights_fragment_begin;

test('real vendored lighting changes only the zero-contribution point-light BRDF call', () => {
  const guarded = guardPointLightBRDF(source);
  const before = source.slice(0, source.indexOf(pointStart));
  const after = source.slice(source.indexOf(spotStart));
  assert.equal(guarded.slice(0, guarded.indexOf(pointStart)), before);
  assert.equal(guarded.slice(guarded.indexOf(spotStart)), after);
  const section = guarded.slice(guarded.indexOf(pointStart), guarded.indexOf(spotStart));
  assert.match(section, /getPointLightInfo\( pointLight, geometryPosition, directLight \);/);
  assert.ok(section.indexOf('getPointLightInfo(') < section.indexOf('if ( directLight.visible )'));
  assert.equal((section.match(/\bRE_Direct\s*\(/g) || []).length, 1);
  const guard = `\t\tif ( directLight.visible ) {\n\t\t\t${directCall}\n\t\t}`;
  assert.ok(guarded.includes(guard));
  assert.equal(guarded.replace(guard, `\t\t${directCall}`), source,
    'attenuation, shadow handling, spot/directional lights and indirect lighting remain byte-identical');
  assert.equal(THREE.ShaderChunk.lights_fragment_begin, source, 'the shared vendor shader is untouched');
});

test('changed or ambiguous vendored point-light structure fails closed', () => {
  const point = source.slice(source.indexOf(pointStart), source.indexOf(spotStart));
  for (const malformed of [
    null, '', source.replace(pointStart, '#if 0'), source.replace(spotStart, '#if 0'),
    `${source}\n${pointStart}`, source.replace(point, point.replace(directCall, '')),
    source.replace(point, point.replace(directCall, `${directCall}\n\t\t${directCall}`)),
    source.replace(point, point.replace('geometryViewDir, geometryClearcoatNormal', 'geometryNormal, geometryClearcoatNormal')),
    source.replace(pointStart, 'POINT_TEMP').replace(spotStart, pointStart).replace('POINT_TEMP', spotStart),
    guardPointLightBRDF(source),
  ]) assert.throws(() => guardPointLightBRDF(malformed), /Practical light/);
});

test('per-scene cached physical clones preserve authored properties, texture identities and hooks', () => {
  const texture = new THREE.Texture(), normal = new THREE.Texture();
  const original = new THREE.MeshPhysicalMaterial({
    name: 'authored-glazing', color: '#617487', emissive: '#120804', roughness: .23, metalness: .17,
    clearcoat: .1, clearcoatRoughness: .08, ior: 1.45, specularIntensity: .8,
    transparent: true, opacity: .08, side: THREE.DoubleSide, depthWrite: false,
    map: texture, roughnessMap: texture, normalMap: normal, clearcoatMap: texture,
  });
  original.normalScale.set(.7, .9); original.userData = { provenance: 'unchanged' };
  let hookCalls = 0, hookThis, hookRenderer;
  const hook = original.onBeforeCompile = function (shader, renderer) {
    hookCalls++; hookThis = this; hookRenderer = renderer;
    shader.uniforms.authoredRoughness = { value: this.roughness };
    shader.fragmentShader += '\n// preserved authored hook';
  };
  const key = original.customProgramCacheKey = function () { return `authored-key:${this.name}`; };
  const beforeRender = original.onBeforeRender = function () {};
  const originalVersion = original.version, originalUUID = original.uuid;
  const optimizer = createPracticalLightMaterialOptimizer(), optimized = optimizer.optimize(original);
  assert.notEqual(optimized, original); assert.equal(optimized.isMeshPhysicalMaterial, true);
  assert.equal(optimizer.optimize(original), optimized); assert.equal(optimizer.optimize(optimized), optimized);
  assert.deepEqual(optimizer.getEvidence(), { optimizedMaterials: 1, compiledShaders: 0 });
  for (const property of ['name', 'roughness', 'metalness', 'clearcoat', 'clearcoatRoughness', 'ior', 'specularIntensity', 'transparent', 'opacity', 'side', 'depthWrite', 'depthTest', 'map', 'roughnessMap', 'normalMap', 'clearcoatMap']) {
    assert.equal(optimized[property], original[property], property);
  }
  for (const property of ['color', 'emissive', 'normalScale', 'specularColor', 'attenuationColor', 'userData']) assert.deepEqual(optimized[property], original[property], property);
  assert.equal(optimized.onBeforeRender, beforeRender);
  assert.equal(optimized.customProgramCacheKey(), 'authored-key:authored-glazing|spawn-practical-zero-contribution-v1');
  const shader = { fragmentShader: THREE.ShaderLib.physical.fragmentShader, uniforms: {} }, renderer = {};
  optimized.onBeforeCompile(shader, renderer);
  assert.equal(hookCalls, 1); assert.equal(hookThis, optimized); assert.equal(hookRenderer, renderer);
  assert.equal(shader.uniforms.authoredRoughness.value, original.roughness);
  assert.match(shader.fragmentShader, /if \( directLight.visible \)/);
  assert.ok(shader.fragmentShader.endsWith('// preserved authored hook'));
  assert.equal(shader.fragmentShader.includes('#include <lights_fragment_begin>'), false);
  assert.deepEqual(optimizer.getEvidence(), { optimizedMaterials: 1, compiledShaders: 1 });
  assert.equal(original.onBeforeCompile, hook); assert.equal(original.customProgramCacheKey, key);
  assert.equal(original.onBeforeRender, beforeRender); assert.equal(original.customProgramCacheKey(), 'authored-key:authored-glazing');
  assert.equal(original.version, originalVersion); assert.equal(original.uuid, originalUUID);
  assert.equal(original.map, texture); assert.equal(original.normalMap, normal);
  assert.deepEqual(original.userData, { provenance: 'unchanged' });
  const evidence = optimizer.getEvidence(); evidence.optimizedMaterials = 999;
  assert.equal(optimizer.getEvidence().optimizedMaterials, 1);
  assert.notEqual(createPracticalLightMaterialOptimizer().optimize(original), optimized, 'scene lifecycles do not share material clones');
});

test('standard materials retain their prior default hook key and other materials pass through', () => {
  const optimizer = createPracticalLightMaterialOptimizer();
  const basic = new THREE.MeshBasicMaterial({ color: '#4cffa9' });
  assert.equal(optimizer.optimize(basic), basic); assert.equal(optimizer.optimize(null), null);
  assert.deepEqual(optimizer.getEvidence(), { optimizedMaterials: 0, compiledShaders: 0 });
  const standard = new THREE.MeshStandardMaterial({ roughness: .91 }), before = standard.customProgramCacheKey();
  const optimized = optimizer.optimize(standard);
  assert.notEqual(optimized, standard); assert.equal(optimized.roughness, standard.roughness);
  assert.equal(optimized.customProgramCacheKey(), `${before}|spawn-practical-zero-contribution-v1`);
  assert.equal(standard.customProgramCacheKey(), before);
});

test('missing or duplicated lighting includes fail before counting a compiled shader', () => {
  const optimizer = createPracticalLightMaterialOptimizer(), material = optimizer.optimize(new THREE.MeshStandardMaterial());
  for (const fragmentShader of ['', '#include <lights_fragment_begin>\n#include <lights_fragment_begin>', null]) {
    assert.throws(() => material.onBeforeCompile({ fragmentShader }, {}), /exactly one lighting include/);
  }
  assert.deepEqual(optimizer.getEvidence(), { optimizedMaterials: 1, compiledShaders: 0 });
});
