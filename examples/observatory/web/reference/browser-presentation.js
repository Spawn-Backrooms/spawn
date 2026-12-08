// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Browser-only trial calibration. It does not rewrite the shared scene or
// establish parity with the CPU renderer's AgX Medium High Contrast look.

const VIEWS = new Set(['world', 'room', 'interior', 'neutral']);
const PROFILE_ID = 'grain-browser-presentation/v1';

function record(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`Browser presentation needs ${name} as an object.`);
  }
}

function nonnegative(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`Browser presentation needs finite nonnegative ${name}.`);
  }
}

function vector(value, name) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new TypeError(`Browser presentation needs a finite three-component ${name}.`);
  }
}

// The scene integrity boundary owns the complete lighting schema. Check only
// the containers/scalars needed here, without replacing that validation.
function validateLighting(lighting) {
  record(lighting, 'source lighting');
  for (const name of ['key', 'fill']) {
    if (lighting[name] === undefined) continue;
    record(lighting[name], `${name} light`);
    nonnegative(lighting[name].intensity, `${name} intensity`);
    if (lighting[name].position !== undefined) vector(lighting[name].position, `${name} position`);
    if (lighting[name].target !== undefined) vector(lighting[name].target, `${name} target`);
  }
  if (lighting.ambient !== undefined) {
    if (typeof lighting.ambient === 'number') nonnegative(lighting.ambient, 'ambient intensity');
    else {
      record(lighting.ambient, 'ambient light');
      nonnegative(lighting.ambient.intensity, 'ambient intensity');
    }
  }
  if (lighting.environment !== undefined) {
    record(lighting.environment, 'environment');
    nonnegative(lighting.environment.intensity, 'environment intensity');
  }
  for (const name of ['exposure', 'fogDensity']) {
    if (lighting[name] !== undefined) nonnegative(lighting[name], name);
  }
}

/**
 * Resolve an explicit browser presentation from already-merged scene lighting.
 * Each result owns its nested data. Authored colors, light positions, shadow
 * settings and reflection-panel definitions retain their source values.
 */
export function resolveBrowserPresentation(viewName, sourceLighting) {
  if (!VIEWS.has(viewName)) throw new TypeError(`Unknown comparison view: ${String(viewName)}`);
  validateLighting(sourceLighting);
  const lighting = structuredClone(sourceLighting);
  const calibrated = viewName === 'world' || viewName === 'room';

  if (!calibrated) {
    return {
      id: PROFILE_ID,
      toneMapping: 'ACESFilmic',
      lighting,
      atmosphere: null,
      workGlow: { enabled: false, widthPixels: 0, opacity: 0 },
    };
  }

  for (const name of ['key', 'fill', 'environment']) record(lighting[name], `${name} calibration source`);
  if (lighting.ambient === undefined) throw new TypeError('Browser presentation needs an ambient calibration source.');

  lighting.key.intensity = 3.4;
  lighting.fill.intensity = 0.85;
  if (typeof lighting.ambient === 'number') lighting.ambient = 0.43;
  else lighting.ambient.intensity = 0.43;
  lighting.environment.intensity = 0.46;
  lighting.exposure = 1.10;
  lighting.fogColor = '#263943';
  lighting.fogDensity = 0.0040;

  return {
    id: PROFILE_ID,
    toneMapping: 'AgX',
    lighting,
    atmosphere: {
      sky: '#1B2932',
      horizon: '#263943',
      ground: '#070E13',
      light: { direction: [0, 0.35, -1], color: '#3A4B57', intensity: 0.55 },
    },
    workGlow: { enabled: true, widthPixels: 4, opacity: 0.16 },
  };
}
