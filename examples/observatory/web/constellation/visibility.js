// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
const ROW_WIDTH = 3;
const MEDIUM_BUDGET = 8;
const WASM_PAGE_BYTES = 65536;

function javascriptKernel() {
  let tiers = new Uint8Array(0);
  const scores = new Float64Array(MEDIUM_BUDGET);
  const winners = new Int32Array(MEDIUM_BUDGET);

  return (rows, count, selected) => {
    if (tiers.length !== count) tiers = new Uint8Array(count);
    scores.fill(-Infinity);
    winners.fill(-1);
    for (let i = 0; i < count; i++) {
      const radius = rows[i * ROW_WIDTH];
      const inFrustum = rows[i * ROW_WIDTH + 1];
      const distance = rows[i * ROW_WIDTH + 2];
      const previous = tiers[i];
      tiers[i] = 0;

      if (inFrustum !== 1 || !Number.isFinite(radius) || radius <= 0 ||
          !Number.isFinite(distance) || distance < 0) continue;
      if (i === selected) {
        tiers[i] = 3;
        continue;
      }
      if (radius < (previous > 0 ? 0.4 : 0.6)) continue;
      tiers[i] = 1;

      const incumbent = previous >= 2;
      if (radius < (incumbent ? 14 : 18) || distance > (incumbent ? 210 : 180)) continue;
      const score = radius * (incumbent ? 1.125 : 1) / (1 + distance / 240);
      for (let place = 0; place < MEDIUM_BUDGET; place++) {
        if (score <= scores[place]) continue;
        scores.copyWithin(place + 1, place, MEDIUM_BUDGET - 1);
        winners.copyWithin(place + 1, place, MEDIUM_BUDGET - 1);
        scores[place] = score;
        winners[place] = i;
        break;
      }
    }
    for (const index of winners) {
      if (index >= 0) tiers[index] = 2;
    }
    return tiers.slice();
  };
}

function wasmKernel({ memory, __heap_base, visibility }) {
  const input = __heap_base.value;
  let previousCount = -1;
  return (rows, count, selected) => {
    const output = input + rows.byteLength;
    const end = output + count;
    if (end > 2 ** 32) throw new RangeError('Room data exceeds the WASM32 address space');
    const extraBytes = end - memory.buffer.byteLength;
    if (extraBytes > 0) memory.grow(Math.ceil(extraBytes / WASM_PAGE_BYTES));

    // A growth detaches old views. Remap both regions before writing this frame.
    new Float32Array(memory.buffer, input, rows.length).set(rows);
    const tiers = new Uint8Array(memory.buffer, output, count);
    if (count !== previousCount) {
      tiers.fill(0);
      previousCount = count;
    }
    visibility(input, output, count, selected);
    return tiers.slice();
  };
}

/**
 * One evaluator per viewer, with stable room order across frames. Rows contain
 * [radiusPx, inFrustum (0 or 1), distanceMetres]. A changed count resets history.
 * The returned Uint8Array belongs to the caller: 0 culled, 1 overview, 2 campus,
 * 3 selected focus. Leaving the frustum culls even the selected room.
 */
export async function nativeVisibility() {
  let engine = 'js';
  let kernel = javascriptKernel();
  try {
    const response = await fetch(new URL('./visibility.wasm', import.meta.url));
    if (response.ok) {
      const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
      const api = instance.exports;
      if (api.memory instanceof WebAssembly.Memory && api.__heap_base instanceof WebAssembly.Global &&
          typeof api.visibility === 'function') {
        kernel = wasmKernel(api);
        engine = 'wasm';
      }
    }
  } catch {
    // Offline, unavailable WebAssembly, and restrictive CSP use the same rules.
  }

  return {
    engine,
    evaluate(rows, selectedIndex = -1) {
      if (!(rows instanceof Float32Array) || rows.length % ROW_WIDTH !== 0) {
        throw new TypeError('Expected a Float32Array of [radiusPx, inFrustum, distanceMetres] triples');
      }
      const count = rows.length / ROW_WIDTH;
      const selected = Number.isInteger(selectedIndex) && selectedIndex >= 0 && selectedIndex < count
        ? selectedIndex : -1;
      return kernel(rows, count, selected);
    },
  };
}
