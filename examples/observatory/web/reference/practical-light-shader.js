// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { ShaderChunk } from '../vendor/three.module.js';

const POINT_START = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
const SPOT_START = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
const DIRECT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const INCLUDE = '#include <lights_fragment_begin>';
const CACHE_VERSION = 'spawn-practical-zero-contribution-v1';
const count = (text, part) => text.split(part).length - 1;

// Keep the vendored attenuation and BRDF exactly as authored. Outside a finite
// practical's range, Three already sets directLight.visible=false and its color
// to zero. Avoid evaluating the BRDF whose diffuse/specular additions are zero.
export function guardPointLightBRDF(chunk) {
  if (typeof chunk !== 'string' || count(chunk, POINT_START) !== 1 || count(chunk, SPOT_START) !== 1) {
    throw new Error('Practical light optimization requires one vendored point-light section.');
  }
  const start = chunk.indexOf(POINT_START), end = chunk.indexOf(SPOT_START);
  if (end <= start) throw new Error('Practical light shader sections are out of order.');
  const section = chunk.slice(start, end), statement = `\n\t\t${DIRECT_CALL}\n`;
  if ((section.match(/\bRE_Direct\s*\(/g) || []).length !== 1 || count(section, statement) !== 1) {
    throw new Error('Practical light optimization requires exactly one unchanged point-light BRDF call.');
  }
  const guarded = `\n\t\tif ( directLight.visible ) {\n\t\t\t${DIRECT_CALL}\n\t\t}\n`;
  return chunk.slice(0, start) + section.replace(statement, guarded) + chunk.slice(end);
}

export function createPracticalLightMaterialOptimizer() {
  // Construct inside the scene lifecycle so an incompatible vendor chunk can
  // use the application's existing render-error fallback instead of failing import.
  const guardedChunk = guardPointLightBRDF(ShaderChunk.lights_fragment_begin);
  const cache = new WeakMap();
  let optimizedMaterials = 0, compiledShaders = 0;

  function optimize(material) {
    if (!material?.isMeshStandardMaterial && !material?.isMeshPhysicalMaterial) return material;
    if (cache.has(material)) return cache.get(material);
    const optimized = material.clone();
    const priorCompile = material.onBeforeCompile, priorCacheKey = material.customProgramCacheKey;
    optimized.onBeforeRender = material.onBeforeRender;
    optimized.onBeforeCompile = function (shader, renderer) {
      priorCompile.call(this, shader, renderer);
      if (typeof shader.fragmentShader !== 'string' || count(shader.fragmentShader, INCLUDE) !== 1) {
        throw new Error('Practical light optimization requires exactly one lighting include.');
      }
      shader.fragmentShader = shader.fragmentShader.replace(INCLUDE, guardedChunk);
      compiledShaders++;
    };
    // Evaluate the original key on its original material so Three's default
    // onBeforeCompile.toString() key still describes the preserved prior hook.
    optimized.customProgramCacheKey = function () { return `${priorCacheKey.call(material)}|${CACHE_VERSION}`; };
    cache.set(material, optimized);
    cache.set(optimized, optimized);
    optimizedMaterials++;
    return optimized;
  }

  return { optimize, getEvidence: () => ({ optimizedMaterials, compiledShaders }) };
}
