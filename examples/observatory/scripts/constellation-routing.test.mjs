// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planConduits } from '../web/constellation/routing.js';

const box = (id, min, max) => ({ id, worldBounds: { min, max } });
const socket = (point, normal = [0, 1, 0]) => ({ point, normal });
const request = (from, to) => ({ id: from + '/' + to, from, to });
const rooms = [box('A', [-2, -2, -2], [2, 0, 2]), box('B', [48, -2, -2], [52, 0, 2])];
const sockets = { rooms: { A: socket([0, 0, 0]), B: socket([50, 0, 0]) } };
const calls = { edges: [request('A', 'B'), request('B', 'A')] };
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const read = name => JSON.parse(readFileSync(new URL('../web/constellation/' + name, import.meta.url)));

// Independent dense samples catch a line slipping through a room between knots.
function visitSamples(path, visit) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const steps = Math.max(1, Math.ceil(distance(a, b) / .035));
    for (let j = 0; j <= steps; j++) {
      const p = a.map((v, k) => v + (b[k] - v) * j / steps);
      visit(p);
    }
  }
}

function inside(p, bounds) {
  return p.every((v, k) => v >= bounds.min[k] && v <= bounds.max[k]);
}

function assertOutside(path, bounds) {
  visitSamples(path, p => assert.ok(!inside(p, bounds), 'conduit entered ' + JSON.stringify(bounds)));
}

function checkSocketExit(path, socket, bounds) {
  let leftEnvelope = false;
  const length = Math.hypot(...socket.normal);
  const normal = socket.normal.map(v => v / length);
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs((path[1][i] - path[0][i]) - normal[i] * .35) < 1e-6);
  }
  visitSamples(path, p => {
    if (!inside(p, bounds)) { leftEnvelope = true; return; }
    assert.ok(!leftEnvelope, 'cable reentered its own room envelope');
    const d = p.map((v, k) => v - socket.point[k]);
    const along = d.reduce((s, v, i) => s + v * normal[i], 0);
    assert.ok(Math.hypot(...d.map((v, i) => v - along * normal[i])) < .0001,
      'on-roof cable crossed out of its measured jack axis');
  });
}

test('uses only declared requests and shares a reversible sagging span', () => {
  const result = planConduits(calls, { rooms }, sockets);
  assert.deepEqual(result.map(r => r.id), calls.edges.map(r => r.id));
  assert.deepEqual(result[1].points, [...result[0].points].reverse());
  const path = result[0].points;
  assert.deepEqual(path[0], sockets.rooms.A.point);
  assert.deepEqual(path[1], [0, .35, 0]);
  assert.deepEqual(path.at(-2), [50, .35, 0]);
  assert.deepEqual(path.at(-1), sockets.rooms.B.point);
  assert.ok(Math.min(...path.filter(p => p[0] > 12 && p[0] < 38).map(p => p[1])) < -.5);
  assert.ok(Math.max(...path.map(p => p[1])) < 1);
  assert.deepEqual(planConduits(calls, { rooms }, sockets), result);
});

test('sweeps around an intervening room without entering it', () => {
  const blocker = box('middle', [18, -3, -5], [30, 5, 5]);
  const [route] = planConduits(calls, { rooms: [...rooms, blocker] }, sockets);
  assert.ok(route.points.some(p => Math.abs(p[2]) > 5 || p[1] > 5 || p[1] < -3));
  assertOutside(route.points, blocker.worldBounds);
  assertOutside(route.points.slice(2, -2), rooms[0].worldBounds);
  assertOutside(route.points.slice(2, -2), rooms[1].worldBounds);
});

test('follows an inclined measured normal to the end of the 35 cm insertion', () => {
  const inclined = { rooms: { ...sockets.rooms, A: socket([0, -.18, 0], [0.6, 0.8, 0]) } };
  const [r] = planConduits(calls, { rooms }, inclined);
  assert.ok(distance(r.points[1], [.21, .10, 0]) < 1e-8);
  assert.ok(Math.abs(distance(r.points[0], r.points[1]) - .35) < 1e-8);
});

test('reports blocked upright insertions and absent sockets by declared request', () => {
  const reports = [];
  const blocker = box('overlap', [-1, .2, -1], [1, 1.5, 1]);
  assert.deepEqual(planConduits(calls, { rooms: [...rooms, blocker] }, sockets, r => reports.push(r)), []);
  assert.deepEqual(reports.map(r => r.id), calls.edges.map(r => r.id));
  assert.match(reports[0].reason, /neighboring room/);
  const missing = [];
  assert.deepEqual(planConduits(calls, { rooms }, { rooms: { B: sockets.rooms.B } }, r => missing.push(r)), []);
  assert.match(missing[0].reason, /Missing measured/);
});

test('registered constellation emits exact directed spans from original roof contacts', () => {
  const registry = read('registry.json'), placements = read('placements.json'), contacts = read('sockets.json');
  const blocked = [];
  const routes = planConduits(registry, placements, contacts, v => blocked.push(v));
  assert.deepEqual(blocked, []);
  assert.equal(routes.length, 101);
  assert.equal(new Set(routes.map(r => [r.from, r.to].sort().join('/'))).size, 90);
  const placed = new Map(placements.rooms.map(r => [r.id, r]));
  const span = new Map();
  for (const route of routes) {
    const points = route.points;
    assert.deepEqual(points[0], contacts.rooms[route.from].point);
    assert.deepEqual(points.at(-1), contacts.rooms[route.to].point);
    assert.ok(Math.abs(distance(points[0], points[1]) - .35) < 1e-6);
    assert.ok(Math.abs(distance(points.at(-1), points.at(-2)) - .35) < 1e-6);
    assert.ok(Math.max(...points.map(p => p[1])) - Math.max(points[0][1], points.at(-1)[1]) < 12);
    checkSocketExit(points, contacts.rooms[route.from], placed.get(route.from).worldBounds);
    checkSocketExit([...points].reverse(), contacts.rooms[route.to], placed.get(route.to).worldBounds);
    const reverse = span.get(route.to + '/' + route.from);
    if (reverse) assert.deepEqual(points, [...reverse].reverse());
    span.set(route.from + '/' + route.to, points);
    // Bounding volume broad phase keeps the independent dense checker small.
    const low = [0, 1, 2].map(i => Math.min(...points.map(p => p[i])));
    const high = [0, 1, 2].map(i => Math.max(...points.map(p => p[i])));
    for (const [id, room] of placed) {
      if (id === route.from || id === route.to) continue;
      const b = room.worldBounds;
      if (low.some((v, i) => v > b.max[i] || high[i] < b.min[i])) continue;
      assertOutside(points, b);
    }
  }
});
