// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { nativeVisibility } from '../../web/constellation/visibility.js';

const binary = await readFile(new URL('../../web/constellation/visibility.wasm', import.meta.url));

async function load(fetcher) {
  const original = globalThis.fetch;
  globalThis.fetch = fetcher;
  try {
    return await nativeVisibility();
  } finally {
    globalThis.fetch = original;
  }
}

async function both() {
  const wasm = await load(async url => {
    assert.equal(url.pathname.split('/').at(-1), 'visibility.wasm');
    return new Response(binary);
  });
  const js = await load(async () => new Response(null, { status: 404 }));
  assert.equal(wasm.engine, 'wasm');
  assert.equal(js.engine, 'js');
  return (rows, selected) => {
    const actual = wasm.evaluate(rows, selected);
    assert.deepEqual(actual, js.evaluate(rows, selected), 'JS and Rust results diverged');
    return [...actual];
  };
}

const pack = (...roomRows) => new Float32Array(roomRows.flat());

test('the distributable Rust module has no external runtime imports', () => {
  const module = new WebAssembly.Module(binary);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  assert.ok(WebAssembly.Module.exports(module).some(x => x.kind === 'function' && x.name === 'visibility'));
});

test('frustum, radius, distance, selection and invalid data', async () => {
  const frame = await both();
  const rows = pack(
    [0.25, 1, 80], [18, 1, 180], [19, 1, 181], [35, 0, 4],
    [0.01, 1, 5000], [10, 1, -1], [NaN, 1, 1], [Infinity, 1, 1], [99, NaN, 2], [99, 1, Infinity],
  );
  assert.deepEqual(frame(rows, 4), [0, 2, 1, 0, 3, 0, 0, 0, 0, 0]);
  assert.equal(frame(rows, 3)[3], 0, 'an off-screen selection is culled');
  assert.ok(!frame(rows, 4.5).includes(3));
  assert.ok(!frame(rows, rows.length).includes(3));
  assert.ok(!frame(rows, -1).includes(3));
});

test('hysteresis at both tier boundaries and selection changes', async () => {
  const frame = await both();
  assert.deepEqual(frame(pack([0.50, 1, 5], [17.9, 1, 180])), [0, 1]);
  assert.deepEqual(frame(pack([0.65, 1, 5], [18.0, 1, 180])), [1, 2]);
  assert.deepEqual(frame(pack([0.45, 1, 5], [14.0, 1, 210])), [1, 2]);
  assert.deepEqual(frame(pack([0.35, 1, 5], [14.0, 1, 211])), [0, 1]);
  assert.deepEqual(frame(pack([0.35, 1, 5], [14.0, 1, 200]), 0), [3, 1]);
  assert.deepEqual(frame(pack([0.45, 1, 5], [14.0, 1, 200]), 1), [1, 3]);
  assert.deepEqual(frame(pack([0.45, 0, 5], [14.0, 0, 200]), 1), [0, 0]);
  assert.deepEqual(frame(pack([0.45, 1, 5], [14.0, 1, 200])), [0, 1]);
});

test('only eight campus rooms, stable ranking, bounded churn, one additional focus', async () => {
  const frame = await both();
  const rows = pack(...Array.from({ length: 11 }, () => [24, 1, 60]));
  assert.deepEqual(frame(rows, 10), [2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 3]);
  rows[8 * 3] = 26;
  assert.equal(frame(rows, 10)[8], 1, 'minor change does not evict a previous winner');
  rows[8 * 3] = 29;
  assert.deepEqual(frame(rows, 10), [2, 2, 2, 2, 2, 2, 2, 1, 2, 1, 3]);
  rows[9 * 3 + 2] = 0;
  assert.deepEqual(frame(rows, 10), [2, 2, 2, 2, 2, 2, 1, 1, 2, 2, 3]);
});

test('separate histories, caller-owned output, roster reset and rejected malformed rows', async () => {
  for (const fetcher of [async () => new Response(binary), async () => { throw Error('offline'); }]) {
    const a = await load(fetcher);
    const b = await load(fetcher);
    const high = pack([30, 1, 50]);
    const middle = pack([16, 1, 50]);
    const first = a.evaluate(high);
    first.fill(0);
    assert.deepEqual([...a.evaluate(middle)], [2]);
    assert.deepEqual([...b.evaluate(middle)], [1]);
    assert.deepEqual([...a.evaluate(new Float32Array())], []);
    assert.deepEqual([...a.evaluate(middle)], [1]);
    assert.throws(() => a.evaluate(new Float32Array(2)), TypeError);
    assert.throws(() => a.evaluate([30, 1, 50]), TypeError);
  }
});

test('WebAssembly fetch or compile failure uses JS', async () => {
  for (const fetcher of [
    async () => new Response(new Uint8Array([0, 1, 2, 3])),
    async () => new Response(null, { status: 500 }),
    async () => { throw Error('fetch unavailable'); },
  ]) {
    const result = await load(fetcher);
    assert.equal(result.engine, 'js');
    assert.deepEqual([...result.evaluate(pack([30, 1, 1]), 0)], [3]);
  }
});

test('randomized camera paths agree, including growth beyond one memory page', async () => {
  const frame = await both();
  let state = 0x927131;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  }
  for (const count of [111, 6000, 111, 1, 0]) {
    const backing = new Float32Array(3 + count * 3);
    const rows = backing.subarray(3);
    for (let step = 0; step < 25; step++) {
      for (let i = 0; i < count; i++) {
        rows.set([random() * 75, Number(random() > 0.15), random() * 300], i * 3);
      }
      const selected = Math.floor(random() * (count + 1)) - 1;
      const result = frame(rows, selected);
      assert.ok(result.filter(t => t === 2).length <= 8);
      assert.equal(result.filter(t => t === 3).length, Number(selected >= 0 && rows[3 * selected + 1] === 1));
      assert.ok(result.every((t, i) => t !== 0 || rows[3 * i + 1] === 0 || rows[3 * i] < 0.6));
    }
  }
});
