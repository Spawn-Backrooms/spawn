// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as T from '../web/vendor/three.module.js';
import {engrave, makeEngravings, plaqueFrame, stonePixels} from '../web/constellation/engraving.js';

const json = file => JSON.parse(readFileSync(new URL('../web/constellation/' + file, import.meta.url)));
const registryIds = json('registry.json').rooms.map(room => room.id).sort();
const data = json('engravings.json');
const survey = json('engraving-survey.json');
const facades = json('glass.json').rooms;

function near(value, expected, tolerance, label) {
  assert.ok(Math.abs(value - expected) <= tolerance, label + ' expected ' + expected + ', got ' + value);
}

test('every registered name has one surveyed facade seat in the original 480-pixel projection', () => {
  assert.equal(registryIds.length, 111);
  assert.deepEqual(Object.keys(data.rooms).sort(), registryIds);
  assert.deepEqual(Object.keys(survey).sort(), registryIds);
  for (const special of ['The Backrooms', 'AL1C3-00', 'CATGPT-00']) assert.ok(registryIds.includes(special));
  for (const id of registryIds) {
    const [left, top, right, bottom, seat] = survey[id];
    assert.ok([left, top, right, bottom].every(n => Number.isInteger(n) && n >= 0), id);
    assert.ok(left < 480 && top < 480 && bottom <= 480, id);
    // This right-return plate continues one pixel beyond the survey crop.
    assert.ok(right <= (id === 'TOPLINE-30' ? 481 : 480), id);
    assert.ok(left < right && top < bottom && ['plate', 'lintel'].includes(seat), id);
    const p = data.rooms[id], [sx, sy] = p.slope;
    assert.equal(p.seat, seat, id);
    assert.deepEqual(p.front, facades[id].front, id);
    assert.equal(p.front[1], 0, id);
    assert.equal(Math.hypot(...p.front), 1, id);
    assert.ok(p.center.length === 3 && p.center.every(Number.isFinite), id);
    near(p.center[0], (left + right) / 960 - .52, 1e-6, id);
    near(p.center[1], .99 - (top + bottom) / 960, 1e-6, id);
    near(p.width, (right - left) / 480 * Math.hypot(1, sx), 1e-6, id);
    near(p.height, (bottom - top) / 480 * Math.hypot(1, sy), 1e-6, id);
    assert.ok(p.width > p.height && p.cut > 0 && p.cut < p.thickness, id);
    near(plaqueFrame(p).determinant(), 1, 1e-6, id + ' right-handed frame');
  }
});

function signedArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i], [nextX, nextY] = ring[(i + 1) % ring.length];
    area += x * nextY - nextX * y;
  }
  return area / 2;
}

function glyphArea(glyph) {
  const points = glyph.shapes.flat(2);
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const boundsArea = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  return glyph.shapes.flatMap(shape => shape.map(signedArea)).reduce((sum, area) => sum + area, 0) / boundsArea;
}

// Follow the cut floor to its walls and then to the chamfer. Their combined
// projected area reconstructs the full outline where it opens onto the plaque.
function recessedLetters(geometry, cut) {
  const pos = geometry.getAttribute('position'), ix = geometry.index.array;
  const onFloor = i => Math.abs(pos.getZ(i) + cut) < 1e-7;
  const onFace = i => Math.abs(pos.getZ(i)) < 1e-7;
  const key = i => pos.getX(i) + '/' + pos.getY(i) + '/' + pos.getZ(i);
  const wallTops = new Set();
  for (let i = 0; i < ix.length; i += 3) {
    const tri = [ix[i], ix[i+1], ix[i+2]];
    if (tri.some(onFloor)) {
      for (const vertex of tri) {
        if (!onFloor(vertex) && !onFace(vertex)) wallTops.add(key(vertex));
      }
    }
  }

  const triangles = [];
  for (let i = 0; i < ix.length; i += 3) {
    const tri = [ix[i], ix[i+1], ix[i+2]];
    const floor = tri.every(onFloor);
    if (!floor && !(tri.some(onFace) && tri.some(v => wallTops.has(key(v))))) continue;
    const xs = tri.map(v => pos.getX(v)), ys = tri.map(v => pos.getY(v));
    const area = ((xs[1]-xs[0]) * (ys[2]-ys[0]) - (ys[1]-ys[0]) * (xs[2]-xs[0])) / 2;
    assert.ok(area > 0, 'letter floor and chamfer must face the viewer');
    const probe = floor ? null : new T.Vector3((xs[0]+xs[1]+xs[2])/3, (ys[0]+ys[1]+ys[2])/3,
      tri.reduce((sum, v) => sum + pos.getZ(v), 0)/3);
    triangles.push({left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys),
      top: Math.max(...ys), area, chamferArea: floor ? 0 : area, probe});
  }
  const groups = [];
  for (const t of triangles.sort((a, b) => a.left - b.left)) {
    const g = groups.at(-1);
    if (!g || t.left > g.right + 1e-7) groups.push({...t});
    else {
      g.right = Math.max(g.right, t.right);
      g.bottom = Math.min(g.bottom, t.bottom);
      g.top = Math.max(g.top, t.top);
      g.area += t.area;
      g.chamferArea += t.chamferArea;
      g.probe ??= t.probe;
    }
  }
  return groups;
}

test('the actual recessed triangles reproduce every name, including counters, lowercase and spacing', () => {
  for (const id of registryIds) {
    const p = data.rooms[id];
    const g = engrave(data, id).applyMatrix4(plaqueFrame(p).invert());
    assert.equal(g.name, 'Engraving | ' + id);
    const pos = g.getAttribute('position'), normal = g.getAttribute('normal');
    assert.equal(pos.count, normal.count, id);
    for (const attribute of [pos, normal, g.getAttribute('color'), g.getAttribute('uv')]) {
      assert.ok(attribute.array.every(Number.isFinite), id + ' finite ' + attribute.itemSize + '-vector attribute');
      assert.equal(attribute.count, pos.count, id);
    }
    for (let n = 0; n < normal.count; n++) {
      near(Math.hypot(normal.getX(n), normal.getY(n), normal.getZ(n)), 1, 1e-5, id + ' unit normal');
    }
    assert.ok(g.index.array.every(i => i < pos.count), id + ' valid triangle indices');
    const groups = recessedLetters(g, p.cut), letters = [...id].filter(c => c !== ' ');
    assert.equal(groups.length, letters.length, id);
    for (const [i, group] of groups.entries()) {
      assert.ok(group.chamferArea > 0 && group.chamferArea < group.area, id + ' beveled opening');
      const area = group.area / ((group.right - group.left) * (group.top - group.bottom));
      near(area, glyphArea(data.font.glyphs[letters[i]]), 1e-4, id + ' engraved ' + letters[i]);
    }
    if (id === 'The Backrooms') {
      const gaps = groups.slice(1).map((group, i) => group.left - groups[i].right);
      assert.equal(gaps.indexOf(Math.max(...gaps)), 2, 'space between The and Backrooms');
    }
    g.dispose();
  }
});

test('front-facing rays hit the cap, recessed stroke and uncut counter of an engraved zero', () => {
  for (const id of ['CATGPT-00', 'AL1C3-00']) {
    const p = data.rooms[id];
    const geometry = engrave(data, id).applyMatrix4(plaqueFrame(p).invert());
    const material = new T.MeshBasicMaterial();
    const mesh = new T.Mesh(geometry, material);
    const last = recessedLetters(geometry, p.cut).at(-1);
    const ray = (u, v, zDirection = -1) => {
      const caster = new T.Raycaster(new T.Vector3(u, v, -zDirection), new T.Vector3(0, 0, zDirection));
      const hit = caster.intersectObject(mesh)[0];
      assert.ok(hit, id + ' ray reached plaque');
      return hit.point.z;
    };
    const middleY = (last.top + last.bottom)/2;
    near(ray(last.left + .12*(last.right-last.left), middleY), -p.cut, 1e-7, id + ' cut stroke');
    assert.ok(last.probe.z < 0 && last.probe.z > -p.cut, id + ' sloped mouth');
    near(ray(last.probe.x, last.probe.y), last.probe.z, 1e-7, id + ' visible bevel');
    near(ray((last.left+last.right)/2, middleY), 0, 1e-7, id + ' enclosed zero counter');
    near(ray(0, p.height*.41), 0, 1e-7, id + ' plaque cap');
    near(ray(0, 0, 1), -p.thickness, 1e-7, id + ' solid rear');
    geometry.dispose();
    material.dispose();
  }
});

test('the cast-stone tile is deterministic, opaque and varied, and room visibility reuses one material', () => {
  const {width, height, data: pixels} = stonePixels();
  assert.ok(pixels instanceof Uint8Array && width >= 64 && height >= 64);
  assert.equal(pixels.length, width * height * 4);
  assert.deepEqual(pixels, stonePixels().data);
  const tones = new Set();
  let maxChroma = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
    assert.equal(pixels[i+3], 255);
    tones.add(g);
    maxChroma = Math.max(maxChroma, Math.max(r,g,b) - Math.min(r,g,b));
  }
  assert.ok(tones.size > 40 && maxChroma < 50, 'varied neutral stone grain');
  const update = makeEngravings(data);
  const [a, b] = registryIds.slice(0, 2).map(id => ({room: {id}, root: new T.Group()}));
  update(a, false);
  assert.equal(a.root.children.length, 0);
  update(a, true);
  update(a, false);
  assert.equal(a.root.children[0].visible, false);
  update(a, true);
  update(b, true);
  assert.equal(a.root.children.length, 1);
  assert.equal(a.root.children[0].visible, true);
  const material = a.root.children[0].material;
  assert.equal(b.root.children[0].material, material);
  assert.equal(material.vertexColors, true);
  assert.equal(material.emissive.getHex(), 0, 'nonemissive inscription');
  assert.equal(material.map.colorSpace, T.SRGBColorSpace);
  assert.ok(material.roughness > .5 && material.metalness < .3, 'matte, mineral surface');
});
