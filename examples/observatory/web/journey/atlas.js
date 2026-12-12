// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { freezeJson } from '../contracts/world-contract.js';
import { sha256Text } from '../contracts/sha256.js';

export const ATLAS_PIN = 'd082d0d3ba70e628c5e2f91ac42e6ecbf506febd22d2bb6ebd719afc0993ad0c';
const MAX_BYTES = 100_000;
export function validateAtlas(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_BYTES) throw new Error('ATLAS_SIZE');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (sha256Text(text) !== ATLAS_PIN) throw new Error('ATLAS_SOURCE');
  const atlas = JSON.parse(text);
  if (atlas.rooms?.length !== 100 || new Set(atlas.rooms.map(room => room.id)).size !== 100) throw new Error('ATLAS_ROSTER');
  if (atlas.rooms.reduce((n, room) => n + room.stages.length, 0) !== 325 || atlas.rooms.reduce((n, room) => n + room.exchanges.length, 0) !== 101) throw new Error('ATLAS_COVERAGE');
  return freezeJson(atlas);
}

export async function loadAtlas({ fetchImpl = fetch, signal } = {}) {
  const response = await fetchImpl(new URL('../fixtures/bull-atlas.v1.json', import.meta.url), { signal, redirect: 'error', credentials: 'omit', cache: 'no-store' });
  if (!response.ok || response.redirected || response.headers.get('content-type')?.split(';')[0] !== 'application/json') throw new Error('ATLAS_UNAVAILABLE');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) throw new Error('ATLAS_SIZE');
  if (!response.body?.getReader) throw new Error('ATLAS_UNAVAILABLE');
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error('ATLAS_SIZE'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return validateAtlas(bytes);
}

export function selectBlueprint(atlas, id) {
  return atlas.rooms.find(room => room.id === id) ?? null;
}
