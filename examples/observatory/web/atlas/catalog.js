// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { freezeJson } from '../contracts/world-contract.js';
import { sha256Text } from '../contracts/sha256.js';

export const ATLAS_CATALOG_PIN = '4ce5e867a7b788e53c2ddc2fe8e635c5225e1a3f088158ba6eb04bfb4639215b';
export const ATLAS_CATALOG_BYTES = 211980;

export function validateAtlasCatalog(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== ATLAS_CATALOG_BYTES) throw new Error('CATALOG_SIZE');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (sha256Text(text) !== ATLAS_CATALOG_PIN) throw new Error('CATALOG_SOURCE');
  const catalog = JSON.parse(text);
  if (catalog.format !== 'spawn-observatory.atlas-metadata/v1' || catalog.blueprints?.length !== 100 || catalog.districts?.length !== 10 || catalog.topics?.length !== 31) throw new Error('CATALOG_ROSTER');
  return freezeJson(catalog);
}

export async function loadAtlasCatalog({ fetchImpl = fetch, signal } = {}) {
  const response = await fetchImpl(new URL('../fixtures/atlas-metadata.v1.json', import.meta.url), { signal, redirect: 'error', credentials: 'omit', cache: 'no-store' });
  if (!response.ok || response.redirected || response.headers.get('content-type')?.split(';')[0] !== 'application/json' || !response.body?.getReader) throw new Error('CATALOG_UNAVAILABLE');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) !== ATLAS_CATALOG_BYTES)) throw new Error('CATALOG_SIZE');
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    while (true) {
      if (signal?.aborted) { await reader.cancel(); throw new Error('CATALOG_ABORTED'); }
      const { value, done } = await reader.read(); if (done) break;
      if (!(value instanceof Uint8Array)) { await reader.cancel(); throw new Error('CATALOG_UNAVAILABLE'); }
      size += value.byteLength;
      if (size > ATLAS_CATALOG_BYTES) { await reader.cancel(); throw new Error('CATALOG_SIZE'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  if (signal?.aborted) throw new Error('CATALOG_ABORTED');
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return validateAtlasCatalog(bytes);
}
