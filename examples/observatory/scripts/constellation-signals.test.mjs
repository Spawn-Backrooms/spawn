// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePreview, signalState, states, tour } from '../web/constellation/signal-state.js';
import { track } from '../web/constellation/beams.js';

const read = name => JSON.parse(readFileSync(new URL('../web/constellation/' + name, import.meta.url)));
const roster = read('registry.json').rooms;
const placements = new Map(read('placements.json').rooms.map(r => [r.id, r]));
const allIds = roster.map(r => r.id).sort();

function nearly(actual, expected, tolerance = 1e-6) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`);
}

test('reset restores the initial room states, preview options and reduced-motion preference', () => {
  for (const reducedMotion of [true, false]) {
    const preview = makePreview(roster, reducedMotion);
    const snapshot = () => Object.fromEntries(roster.map(r => [r.id, preview.state(r.id)]));
    const initial = snapshot();
    assert.deepEqual(new Set(Object.values(initial)), new Set(['active', 'inactive', 'error']));
    assert.ok([...tour].every(id => placements.has(id)));
    preview.set(allIds, 'inactive');
    Object.assign(preview, { enabled: false, engraving: false, glass: false, lamps: false, cables: false, beams: false,
      full: true, backbone: true, paused: !reducedMotion, speed: 3 });
    preview.reset();
    assert.deepEqual(snapshot(), initial);
    for (const key of ['enabled', 'engraving', 'glass', 'lamps', 'cables', 'beams']) assert.equal(preview[key], true, key);
    for (const key of ['full', 'backbone']) assert.equal(preview[key], false, key);
    assert.equal(preview.paused, reducedMotion);
    assert.equal(preview.speed, 1);
  }
});

test('bulk edits accept valid states, reject invalid selections atomically and stay local to one preview', () => {
  const fixture = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  const edit = makePreview(fixture), separate = makePreview(fixture);
  const stateOf = p => fixture.map(r => p.state(r.id));
  for (const state of states) {
    edit.enabled = false;
    edit.set(['A', 'C'], state);
    assert.deepEqual(stateOf(edit), [state, 'active', state]);
    assert.equal(edit.enabled, true);
  }
  const prior = stateOf(edit);
  edit.enabled = false;
  for (const [ids, value] of [[['A', 'missing'], 'inactive'], [['B'], 'unexpected']]) {
    assert.throws(() => edit.set(ids, value), /invalid/i);
    assert.deepEqual(stateOf(edit), prior);
    assert.equal(edit.enabled, false);
  }
  assert.deepEqual(stateOf(separate), ['active', 'active', 'active']);
});

test('both endpoints must be active and an error at either end takes precedence', () => {
  const edge = { from: 'A', to: 'B' };
  const preview = makePreview([{ id: 'A' }, { id: 'B' }]);
  const table = {
    active: { active: 'active', inactive: 'inactive', error: 'error' },
    inactive: { active: 'inactive', inactive: 'inactive', error: 'error' },
    error: { active: 'error', inactive: 'error', error: 'error' },
  };
  for (const [source, destinations] of Object.entries(table)) {
    preview.set(['A'], source);
    for (const [destination, expected] of Object.entries(destinations)) {
      preview.set(['B'], destination);
      assert.equal(signalState(preview, edge), expected, `${source} → ${destination}`);
    }
  }
});

test('disabling the preview or cables overrides every endpoint state independently of optical display settings', () => {
  const edge = { from: 'A', to: 'B' };
  const preview = makePreview([{ id: 'A' }, { id: 'B' }]);
  Object.assign(preview, { glass: false, lamps: false, beams: false, paused: true });
  for (const state of states) {
    preview.set(['A', 'B'], state);
    for (const [enabled, cables, expected] of [[true, true, state], [true, false, 'off'],
      [false, true, 'off'], [false, false, 'off']]) {
      Object.assign(preview, { enabled, cables });
      assert.equal(signalState(preview, edge), expected);
    }
  }
});

test('beam motion advances by travelled metres through bends and clamps at the actual endpoints', () => {
  const points = [[0, 0, 0], [0, 0, 2], [0, 0, 2], [0, 3, 6], [12, 3, 6]];
  const t = track(points);
  assert.equal(t.length, 19);
  const target = t.sample(0);
  for (const [metres, expected] of [
    [-8, [0, 0, 0]], [1, [0, 0, 1]], [2, [0, 0, 2]], [4.5, [0, 1.5, 4]],
    [7, [0, 3, 6]], [13, [6, 3, 6]], [19, [12, 3, 6]], [100, [12, 3, 6]],
  ]) {
    assert.equal(t.sample(metres, target), target);
    assert.deepEqual(target.toArray(), expected);
  }
  const reversed = track([...points].reverse());
  nearly(t.sample(4.5).distanceTo(reversed.sample(19 - 4.5)), 0);
});

function insideOriginal(id, p) {
  const bounds = placements.get(id).bounds;
  assert.ok(p.every((v, i) => Number.isFinite(v) && v >= bounds.min[i] - 1e-5 && v <= bounds.max[i] + 1e-5),
    `${id} has an insert outside its original local geometry bounds`);
}

test('each registered room has a glazing decision and all sampled pane edges stay within its original envelope', () => {
  const glass = read('glass.json');
  assert.equal(new Set(allIds).size, 111);
  assert.deepEqual(Object.keys(glass.rooms).sort(), allIds);
  assert.deepEqual(glass.profile, ['right', 'sill', 'head', 'front']);
  for (const [id, { front, panes }] of Object.entries(glass.rooms)) {
    assert.equal(front.length, 3);
    nearly(Math.hypot(...front), 1, 1e-5);
    nearly(front[1], 0);
    assert.ok(Array.isArray(panes));
    for (const pane of panes) {
      assert.ok(pane.length >= 2);
      let prevX = -Infinity;
      for (const sample of pane) {
        assert.equal(sample.length, 4);
        assert.ok(sample.every(Number.isFinite));
        const [x, sill, head, depth] = sample;
        assert.ok(x > prevX && head > sill, `${id} has a folded or zero-height pane`);
        for (const height of [sill, head]) {
          insideOriginal(id, [front[2] * x + front[0] * depth, height, -front[0] * x + front[2] * depth]);
        }
        prevX = x;
      }
    }
  }
  assert.deepEqual(glass.rooms['NIGHTJAR-48'].panes, []);
  const floors = glass.rooms['PRESSBOX-74'].panes;
  assert.equal(floors.length, 2);
  assert.ok(Math.max(...floors[0].map(row => row[2])) < Math.min(...floors[1].map(row => row[1])));
  const curved = glass.rooms['TIEBREAK-97'].panes[0];
  assert.ok(curved.length > 2 && new Set(curved.map(row => row[3])).size > 2);
});

test('light records cover the exact roster and fixtures use bounded positions and orthogonal physical axes', () => {
  const { rooms } = read('lights.json');
  assert.deepEqual(Object.keys(rooms).sort(), allIds);
  const shapes = new Set();
  for (const [id, fixtures] of Object.entries(rooms)) {
    assert.ok(Array.isArray(fixtures));
    for (const f of fixtures) {
      for (const triple of [f.center, f.axis, f.normal]) {
        assert.equal(triple.length, 3);
        assert.ok(triple.every(Number.isFinite), id);
      }
      insideOriginal(id, f.center);
      nearly(Math.hypot(...f.axis), 1, 1e-5);
      nearly(Math.hypot(...f.normal), 1, 1e-5);
      nearly(f.axis.reduce((sum, n, i) => sum + n * f.normal[i], 0), 0, 1e-5);
      assert.ok(Number.isFinite(f.length) && Number.isFinite(f.width) && f.length >= f.width && f.width > 0, id);
      assert.ok(['high', 'medium'].includes(f.confidence), id);
      assert.ok(['compact', 'strip'].includes(f.shape), id);
      shapes.add(f.shape);
    }
  }
  assert.deepEqual(shapes, new Set(['compact', 'strip']));
});
