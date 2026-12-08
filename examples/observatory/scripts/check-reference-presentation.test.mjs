// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveBrowserPresentation } from '../web/reference/browser-presentation.js';

const scene = JSON.parse(await readFile(new URL('../web/reference/scene-r3.json', import.meta.url), 'utf8'));
function sourceLighting(view) {
  const base = scene.lighting, override = scene.cameras[view].lighting || {};
  return structuredClone({ ...base, ...override, key: { ...base.key, ...override.key }, fill: { ...base.fill, ...override.fill } });
}
function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test('World and Room calibration changes only the declared browser lighting values', () => {
  for (const view of ['world', 'room']) {
    const source = sourceLighting(view), before = structuredClone(source);
    const result = resolveBrowserPresentation(view, deepFreeze(source));
    const expected = structuredClone(before);
    expected.key.intensity = 3.4;
    expected.fill.intensity = 0.85;
    expected.ambient.intensity = 0.43;
    expected.environment.intensity = 0.46;
    expected.exposure = 1.10;
    expected.fogColor = '#263943';
    expected.fogDensity = 0.0040;
    assert.deepEqual(result.lighting, expected);
    assert.deepEqual(source, before, 'the source rig remains unchanged');
    assert.deepEqual(result.lighting.key.shadow, before.key.shadow);
    assert.deepEqual(result.lighting.key.position, before.key.position);
    assert.deepEqual(result.lighting.key.target, before.key.target);
    assert.deepEqual(result.lighting.environment.panels, before.environment.panels);
    assert.equal(result.id, 'grain-browser-presentation/v1');
    assert.equal(result.toneMapping, 'AgX');
  }
  assert.deepEqual(
    resolveBrowserPresentation('world', sourceLighting('world')),
    resolveBrowserPresentation('room', sourceLighting('room')),
    'World and Room retain one shared presentation and shadow configuration',
  );
});

test('Interior and Neutral preserve every source lighting field and omit atmospheric/glow treatment', () => {
  for (const view of ['interior', 'neutral']) {
    const source = sourceLighting(view), before = structuredClone(source);
    const result = resolveBrowserPresentation(view, deepFreeze(source));
    assert.deepEqual(result.lighting, before);
    assert.deepEqual(source, before);
    assert.notEqual(result.lighting, source);
    assert.equal(result.toneMapping, 'ACESFilmic');
    assert.equal(result.atmosphere, null);
    assert.deepEqual(result.workGlow, { enabled: false, widthPixels: 0, opacity: 0 });
  }
});

test('resolved nested data is isolated from source and later resolutions', () => {
  const source = sourceLighting('world'), before = structuredClone(source);
  const first = resolveBrowserPresentation('world', source);
  const next = resolveBrowserPresentation('world', source);
  first.lighting.key.shadow.extent = 999;
  first.lighting.environment.panels[0].direction[0] = 999;
  first.atmosphere.light.direction[0] = 999;
  first.workGlow.opacity = 1;
  assert.deepEqual(source, before);
  assert.deepEqual(resolveBrowserPresentation('world', source), next);
  const neutral = resolveBrowserPresentation('neutral', sourceLighting('neutral'));
  neutral.lighting.environment.panels[0].direction[0] = 999;
  assert.notEqual(sourceLighting('neutral').environment.panels[0].direction[0], 999);
});

test('atmosphere and glow are explicit, finite and bounded in the World/Room trial', () => {
  for (const view of ['world', 'room']) {
    const { atmosphere, workGlow, lighting } = resolveBrowserPresentation(view, sourceLighting(view));
    assert.deepEqual(atmosphere, {
      sky: '#1B2932', horizon: '#263943', ground: '#070E13',
      light: { direction: [0, 0.35, -1], color: '#3A4B57', intensity: 0.55 },
    });
    assert.ok(atmosphere.light.direction.every(Number.isFinite));
    assert.ok(atmosphere.light.direction.some(value => value !== 0));
    assert.ok(atmosphere.light.intensity > 0 && atmosphere.light.intensity <= 1);
    assert.deepEqual(workGlow, { enabled: true, widthPixels: 4, opacity: 0.16 });
    assert.ok(workGlow.opacity > 0 && workGlow.opacity < 1);
    assert.ok(workGlow.widthPixels > 0 && workGlow.widthPixels <= 4);
    assert.ok(lighting.environment.intensity <= 16, 'calibration stays within the accepted environment range');
  }
});

test('numeric ambient input remains a numeric ambient after calibration', () => {
  const source = sourceLighting('world');
  source.ambient = 0.47;
  assert.equal(resolveBrowserPresentation('world', source).lighting.ambient, 0.43);
  assert.equal(source.ambient, 0.47);
});

test('unknown views and malformed consumed lighting inputs fail explicitly', () => {
  const source = sourceLighting('world');
  for (const view of [undefined, null, '', 'World', 'other', {}]) {
    assert.throws(() => resolveBrowserPresentation(view, source), /Unknown comparison view/);
  }
  for (const value of [undefined, null, [], 1]) {
    assert.throws(() => resolveBrowserPresentation('world', value), /source lighting/);
  }
  const changes = [
    value => { delete value.key; },
    value => { value.fill = []; },
    value => { delete value.environment; },
    value => { delete value.ambient; },
    value => { value.ambient = -1; },
    value => { value.ambient.intensity = Infinity; },
    value => { value.key.intensity = NaN; },
    value => { value.fill.intensity = '0.85'; },
    value => { value.environment.intensity = -1; },
    value => { value.key.position = [0, 1]; },
    value => { value.fill.target = [0, Infinity, 0]; },
    value => { value.exposure = -1; },
    value => { value.fogDensity = NaN; },
  ];
  for (const change of changes) {
    const invalid = structuredClone(source);
    change(invalid);
    assert.throws(() => resolveBrowserPresentation('world', invalid), /Browser presentation/);
  }
});
