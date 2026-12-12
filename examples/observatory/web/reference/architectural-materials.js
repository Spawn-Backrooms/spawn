// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { ShaderChunk } from '../vendor/three.module.js';

const GLASS_NAME = 'Glass_thin_transmission_slate';
const FILTER_POLICY = 'authored-thin-glass-trilinear-existing-lod-v1';
const TRANSMISSION_INCLUDE = '#include <transmission_pars_fragment>';
const BICUBIC_SAMPLE = 'return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );';
const TRILINEAR_SAMPLE = 'return textureLod( transmissionSamplerMap, fragCoord.xy, lod );';
const IOR_ROUGHNESS = `float applyIorToRoughness( const in float roughness, const in float ior ) {
\t\treturn roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
\t}`;
const TRANSMISSION_SAMPLE = `vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
\t\tfloat lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
\t\t${BICUBIC_SAMPLE}
\t}`;
const count = (text, part) => text.split(part).length - 1;

// The key light's depth map cannot represent transmitted or alpha-blended
// shadows. Keep those panes out of that opaque pass without changing their
// authored optical properties or disabling shadows on the solid envelope.
export function architecturalMaterialPolicy(materialOrArray) {
  const materials = Array.isArray(materialOrArray) ? materialOrArray : [materialOrArray];
  const transmissive = materials.some(material => (material?.transmission ?? 0) > 0);
  const castShadow = materials.length > 0 && materials.every(material => material &&
    !(material.transmission > 0) && (!material.transparent || material.opacity >= .98));
  return { castShadow, transmissive };
}

// The pinned transmission target already uses LinearMipmapLinearFilter. For
// clear, zero-volume panes, use that filter directly instead of adding the
// bicubic convolution. Retain Three's roughness/IOR LOD, tint and reflective BRDF.
export function trilinearThinGlassTransmission(chunk) {
  if (typeof chunk !== 'string' || count(chunk, IOR_ROUGHNESS) !== 1 ||
      count(chunk, TRANSMISSION_SAMPLE) !== 1 || count(chunk, BICUBIC_SAMPLE) !== 1 ||
      (chunk.match(/\bfloat\s+applyIorToRoughness\s*\(/g) || []).length !== 1 ||
      (chunk.match(/\bvec4\s+getTransmissionSample\s*\(/g) || []).length !== 1) {
    throw new Error('Thin glass transmission requires the unchanged, unique vendored IOR/LOD sampling functions.');
  }
  return chunk.replace(BICUBIC_SAMPLE, TRILINEAR_SAMPLE);
}

export function createThinGlassTransmissionOptimizer() {
  // Check inside the scene lifecycle so a vendor change uses the existing
  // verified-image fallback, rather than changing shared vendor shader code.
  const filteredChunk = trilinearThinGlassTransmission(ShaderChunk.transmission_pars_fragment);
  const cache = new WeakMap(), compiled = new WeakSet();
  let eligibleMaterials = 0, compiledMaterials = 0, compiledShaders = 0;

  function optimize(material, assetId) {
    // Asset ownership is required even for a cached material: an original
    // master with the same material name must never receive this correction.
    if (!['grain', 'kit'].includes(assetId) || !material?.isMeshPhysicalMaterial ||
        material.name !== GLASS_NAME || !Number.isFinite(material.transmission) || material.transmission <= 0 ||
        material.thickness !== 0 || !Number.isFinite(material.roughness) ||
        material.roughness < 0 || material.roughness > .05) return material;
    if (cache.has(material)) return cache.get(material);
    const optimized = material.clone();
    const priorCompile = material.onBeforeCompile, priorCacheKey = material.customProgramCacheKey;
    optimized.onBeforeRender = material.onBeforeRender;
    optimized.onBeforeCompile = function (shader, renderer) {
      priorCompile.call(this, shader, renderer);
      if (typeof shader.fragmentShader !== 'string' || count(shader.fragmentShader, TRANSMISSION_INCLUDE) !== 1) {
        throw new Error('Thin glass transmission requires exactly one transmission include.');
      }
      shader.fragmentShader = shader.fragmentShader.replace(TRANSMISSION_INCLUDE, filteredChunk);
      if (!compiled.has(this)) { compiled.add(this); compiledMaterials++; }
      compiledShaders++;
    };
    // Preserve the prior hook's key, including the practical-light guard. The
    // original receiver keeps Three's default hook-derived key stable.
    optimized.customProgramCacheKey = function () { return `${priorCacheKey.call(material)}|${FILTER_POLICY}`; };
    cache.set(material, optimized);
    cache.set(optimized, optimized);
    eligibleMaterials++;
    return optimized;
  }

  return { optimize, getEvidence: () => ({ policy: FILTER_POLICY, eligibleMaterials, compiledMaterials, compiledShaders }) };
}
