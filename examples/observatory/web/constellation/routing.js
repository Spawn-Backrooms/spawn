// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Proposed conduit centerlines in glTF Y-up world metres.
const JACK = 0.35;
const CLEARANCE = 0.09;
const ROOF_CLEARANCE = 0.48;
const CORNER_CLEARANCE = 0.9;
const EPS = 1e-7;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const interpolate = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const forward = (p, n, t) => p.map((x, i) => x + n[i] * t);
const point3 = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const mid = (a, b) => (a + b) / 2;

function expandedBounds(room) {
  const { min, max } = room.worldBounds;
  return { id: room.id, min: min.map(x => x - CLEARANCE), max: max.map(x => x + CLEARANCE) };
}

// Clipped segment / closed-box intersection, including the segment endpoints.
function intersects(a, b, box) {
  let near = 0, far = 1;
  for (let k = 0; k < 3; k++) {
    if (Math.max(a[k], b[k]) < box.min[k] || Math.min(a[k], b[k]) > box.max[k]) return false;
    const delta = b[k] - a[k];
    if (Math.abs(delta) < EPS) continue;
    const t0 = (box.min[k] - a[k]) / delta;
    const t1 = (box.max[k] - a[k]) / delta;
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
    if (near > far) return false;
  }
  return true;
}

function pointToSegment(p, a, b) {
  const d = b.map((v, k) => v - a[k]);
  const squared = d.reduce((s, v) => s + v * v, 0);
  if (squared < EPS) return distance(p, a);
  const t = d.reduce((s, v, k) => s + (p[k] - a[k]) * v, 0) / squared;
  return distance(p, interpolate(a, b, Math.max(0, Math.min(1, t))));
}

const unobstructed = (a, b, boxes) => !boxes.some(box => intersects(a, b, box));

function makePost(room, socket, boxes) {
  if (!socket || !point3(socket.point) || !point3(socket.normal)) throw Error('Missing measured roof socket');
  const n = socket.normal, length = Math.hypot(...n);
  if (length < EPS || n[1] / length < 0.5) throw Error('Roof socket has no upward normal');
  const normal = n.map(v => v / length);
  const point = [...socket.point];
  const distanceToTop = (room.worldBounds.max[1] + ROOF_CLEARANCE - point[1]) / normal[1];
  const tip = forward(point, normal, Math.max(JACK + 0.22, distanceToTop));
  if (boxes.some(b => b.id !== room.id && intersects(point, tip, b))) {
    throw Error('Upright roof jack intersects a neighboring room envelope');
  }
  return { id: room.id, point, jack: forward(point, normal, JACK), tip, room };
}

// Gateways allow a line to leave a stacked room laterally before changing level.
function gateways(post, target, boxes) {
  const [x, y, z] = post.tip;
  const bounds = post.room.worldBounds;
  const bearing = Math.atan2(target.tip[2] - z, target.tip[0] - x);
  const points = [post.tip];
  for (const turn of [0, 30, -30, 60, -60, 90, -90, 135, -135, 180]) {
    const a = bearing + turn * Math.PI / 180;
    const dx = Math.cos(a), dz = Math.sin(a);
    function edge(component, origin, axis) {
      if (Math.abs(component) < EPS) return Infinity;
      const limit = component > 0 ? bounds.max[axis] + CORNER_CLEARANCE : bounds.min[axis] - CORNER_CLEARANCE;
      return Math.max(0, (limit - origin) / component);
    }
    const ray = Math.min(edge(dx, x, 0), edge(dz, z, 2));
    if (ray < EPS) continue;
    const point = [x + ray * dx, y, z + ray * dz];
    if (unobstructed(post.tip, point, boxes)) points.push(point);
  }
  return points;
}

// Avoid occupied boxes locally. The heuristic is a lower bound on remaining
// cable length. Every node and every candidate graph edge gets a clearance test.
function detour(start, finish, boxes, corridor) {
  const nodes = [start, finish];
  for (const box of boxes) {
    const center = box.min.map((v, i) => mid(v, box.max[i]));
    const halfDiagonal = distance(box.min, box.max) / 2;
    if (pointToSegment(center, start, finish) > corridor + halfDiagonal) continue;
    const limits = box.min.map((v, i) => [v - CORNER_CLEARANCE, box.max[i] + CORNER_CLEARANCE]);
    for (const x of limits[0]) for (const y of limits[1]) for (const z of limits[2]) {
      const p = [x, y, z];
      if (unobstructed(p, p, boxes)) nodes.push(p);
    }
  }
  const cost = new Float64Array(nodes.length).fill(Infinity);
  const parent = new Int32Array(nodes.length).fill(-1);
  const used = new Uint8Array(nodes.length);
  const remaining = nodes.map(v => distance(v, finish));
  cost[0] = 0;
  while (true) {
    let next = -1, best = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const score = cost[i] + remaining[i];
      if (!used[i] && score < best) { best = score; next = i; }
    }
    if (next < 0) return null;
    if (next === 1) {
      const route = [];
      for (let i = next; i !== -1; i = parent[i]) route.push(nodes[i]);
      return route.reverse();
    }
    used[next] = 1;
    for (let i = 1; i < nodes.length; i++) {
      if (used[i]) continue;
      const total = cost[next] + distance(nodes[next], nodes[i]);
      if (total >= cost[i] - EPS || !unobstructed(nodes[next], nodes[i], boxes)) continue;
      cost[i] = total;
      parent[i] = next;
    }
  }
}

function withSag(vertices, strength) {
  const path = [];
  for (let i = 0; i + 1 < vertices.length; i++) {
    const a = vertices[i], b = vertices[i + 1];
    path.push(a);
    const horizontal = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (horizontal < 5 || !strength) continue;
    const sag = Math.min(3.2, horizontal * 0.052) * strength;
    const steps = Math.max(5, Math.min(48, Math.ceil(horizontal / 2.8)));
    for (let j = 1; j < steps; j++) {
      const t = j / steps, p = interpolate(a, b, t);
      p[1] -= 4 * sag * t * (1 - t);
      path.push(p);
    }
  }
  path.push(vertices.at(-1));
  return path;
}

function fillet(vertices, radius) {
  const path = [vertices[0]];
  for (let i = 1; i + 1 < vertices.length; i++) {
    const a = vertices[i - 1], b = vertices[i], c = vertices[i + 1];
    // Keep the physical measured straight insertion on both ends.
    if (i === 1 || i === vertices.length - 2) { path.push(b); continue; }
    const ab = distance(a, b), bc = distance(b, c);
    const trim = Math.min(radius, ab * 0.42, bc * 0.42);
    const p = interpolate(b, a, trim / ab), q = interpolate(b, c, trim / bc);
    const cosine = a.reduce((s, value, k) => s + (b[k] - value) * (c[k] - b[k]), 0) / (ab * bc);
    if (cosine > 0.999) { path.push(b); continue; }
    path.push(p);
    const subdivisions = cosine < 0 ? 12 : 7;
    for (let j = 1; j <= subdivisions; j++) {
      const t = j / subdivisions;
      path.push(interpolate(interpolate(p, b, t), interpolate(b, q, t), t));
    }
  }
  path.push(vertices.at(-1));
  return path;
}

function centerline(start, finish, core, boxes) {
  const exempt = (point, post) => pointToSegment(point, post.point, post.tip) < 1e-5;
  const vertices = [start.point, start.jack, start.tip, ...core, finish.tip, finish.jack, finish.point]
    .filter((p, i, a) => i === 0 || distance(p, a[i - 1]) > EPS);
  for (const [slack, radius] of [[1, 0.72], [0.45, 0.5], [0.15, 0.32], [0, 0.22], [0, 0.07]]) {
    const points = fillet(withSag(vertices, slack), radius);
    const clear = points.every((p, i) => i === 0 || !boxes.some(box => {
      const last = points[i - 1];
      const post = box.id === start.id ? start : box.id === finish.id ? finish : null;
      if (post && exempt(last, post) && exempt(p, post)) return false;
      return intersects(last, p, box);
    }));
    if (clear) return points;
  }
  return null;
}

function routePair(a, b, byId, sockets, boxes) {
  const start = makePost(byId.get(a), sockets.rooms[a], boxes);
  const finish = makePost(byId.get(b), sockets.rooms[b], boxes);
  const starts = gateways(start, finish, boxes), ends = gateways(finish, start, boxes);
  const cases = starts.flatMap(s => ends.map(e => ({ s, e, length:
    distance(start.tip, s) + distance(s, e) + distance(e, finish.tip) })));
  cases.sort((a, b) => a.length - b.length);
  for (const { s, e } of cases) {
    if (!unobstructed(s, e, boxes)) continue;
    const line = centerline(start, finish, [s, e], boxes);
    if (line) return line;
  }
  // The free roof tips are graph nodes; local obstacle corners provide exits.
  for (const corridor of [9, 24]) {
    const middle = detour(start.tip, finish.tip, boxes, corridor);
    if (middle) {
      const line = centerline(start, finish, middle, boxes);
      if (line) return line;
    }
  }
  throw Error('No collision-free conduit around the registered room envelopes');
}

/** Plan directed preview polylines. Reciprocal requests share the same physical line.
 * onUnroutable receives {id,from,to,reason} for each request lacking a safe path.
 */
export function planConduits(registry, placements, sockets, onUnroutable = () => {}) {
  const byId = new Map(placements.rooms.map(room => [room.id, room]));
  const boxes = placements.rooms.map(expandedBounds);
  const cache = new Map(), routes = [];
  for (const { id, from, to } of registry.edges) {
    const [a, b] = [from, to].sort();
    const key = JSON.stringify([a, b]);
    if (!cache.has(key)) {
      try {
        if (!byId.has(a) || !byId.has(b)) throw Error('No registered original placement for endpoint');
        if (a === b) throw Error('A self-request has no separate physical endpoint');
        cache.set(key, { points: routePair(a, b, byId, sockets, boxes) });
      } catch (error) {
        cache.set(key, { reason: error.message });
      }
    }
    const entry = cache.get(key);
    if (entry.reason) onUnroutable({ id, from, to, reason: entry.reason });
    else routes.push({ id, from, to, points: from === a ? entry.points : [...entry.points].reverse() });
  }
  return routes;
}
