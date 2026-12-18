// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
import { JourneyError, requireJourney, previewDescriptor, readPinnedFixtureFile } from './fixture.js';

const MAX_BYTES = 256 * 1024;
const MAX_TEXT = 64 * 1024;
const MAX_SIDE = 512;
const MAX_DURATION_MS = 10000;
const ascii = bytes => String.fromCharCode(...bytes);
const dataView = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
}

function pngMetadata(bytes) {
  requireJourney(bytes.length >= 45 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte), 'JOURNEY_PNG');
  const view = dataView(bytes); let at = 8; let width; let height; let idat = 0; let ended = false; let chunks = 0;
  while (at < bytes.length) {
    requireJourney(++chunks <= 64 && at + 12 <= bytes.length, 'JOURNEY_PNG');
    const size = view.getUint32(at); const end = at + size + 12;
    requireJourney(end <= bytes.length, 'JOURNEY_PNG');
    const type = ascii(bytes.subarray(at + 4, at + 8));
    requireJourney(crc32(bytes.subarray(at + 4, end - 4)) === view.getUint32(end - 4), 'JOURNEY_PNG');
    if (type === 'IHDR') {
      requireJourney(at === 8 && size === 13, 'JOURNEY_PNG');
      width = view.getUint32(at + 8); height = view.getUint32(at + 12);
      requireJourney(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE, 'JOURNEY_DIMENSIONS');
      requireJourney(bytes[at + 16] === 8 && bytes[at + 17] === 6 && bytes[at + 18] === 0 && bytes[at + 19] === 0 && bytes[at + 20] === 0, 'JOURNEY_PNG');
    } else if (type === 'IDAT') { requireJourney(width && !ended && size > 0, 'JOURNEY_PNG'); idat++; }
    else if (type === 'IEND') { requireJourney(size === 0 && idat > 0 && end === bytes.length, 'JOURNEY_PNG'); ended = true; }
    else throw new JourneyError('JOURNEY_PNG');
    at = end;
  }
  requireJourney(ended, 'JOURNEY_PNG');
  return { width, height };
}

function vint(bytes, at, identifier = false) {
  requireJourney(at < bytes.length, 'JOURNEY_WEBM');
  let length = 1; let marker = 0x80;
  while (length <= 8 && !(bytes[at] & marker)) { length++; marker >>= 1; }
  requireJourney(length <= 8 && at + length <= bytes.length && (!identifier || length <= 4), 'JOURNEY_WEBM');
  let value = BigInt(identifier ? bytes[at] : bytes[at] & (marker - 1));
  for (let index = 1; index < length; index++) value = value * 256n + BigInt(bytes[at + index]);
  return { value, length, unknown: !identifier && value === (1n << BigInt(length * 7)) - 1n };
}

// A bounded metadata reader for this pinned VP9 corpus, not a general video decoder.
function webmMetadata(bytes) {
  requireJourney(bytes.length > 32 && dataView(bytes).getUint32(0) === 0x1a45dfa3, 'JOURNEY_WEBM');
  const containers = new Set([0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0]);
  const values = new Map(); let elements = 0; let tracks = 0;
  function set(tag, value) { requireJourney(!values.has(tag), 'JOURNEY_WEBM'); values.set(tag, value); }
  function visit(start, end, depth) {
    requireJourney(depth <= 8, 'JOURNEY_WEBM');
    for (let at = start; at < end;) {
      requireJourney(++elements <= 4096, 'JOURNEY_WEBM');
      const id = vint(bytes, at, true); const size = vint(bytes, at + id.length); const tag = Number(id.value);
      const from = at + id.length + size.length;
      requireJourney(!size.unknown || tag === 0x18538067, 'JOURNEY_WEBM');
      const to = size.unknown ? end : from + Number(size.value);
      requireJourney(Number.isSafeInteger(to) && from <= to && to <= end, 'JOURNEY_WEBM');
      const data = bytes.subarray(from, to);
      if (tag === 0xae) tracks++;
      requireJourney(tracks <= 1 && tag !== 0x1941a469, 'JOURNEY_WEBM');
      if (containers.has(tag)) visit(from, to, depth + 1);
      else if ([0x2ad7b1, 0xb0, 0xba, 0x83].includes(tag)) {
        requireJourney(data.length > 0 && data.length <= 6, 'JOURNEY_WEBM');
        let value = 0; for (const byte of data) value = value * 256 + byte;
        set(tag, value);
      } else if (tag === 0x4489) {
        requireJourney(data.length === 4 || data.length === 8, 'JOURNEY_WEBM');
        set(tag, data.length === 4 ? dataView(data).getFloat32(0) : dataView(data).getFloat64(0));
      } else if (tag === 0x86 || tag === 0x4282) {
        requireJourney(data.length > 0 && data.length <= 32, 'JOURNEY_WEBM'); set(tag, ascii(data));
      }
      at = to;
    }
  }
  visit(0, bytes.length, 0);
  const width = values.get(0xb0); const height = values.get(0xba);
  const durationMs = values.get(0x4489) * (values.get(0x2ad7b1) ?? 1000000) / 1000000;
  requireJourney(values.get(0x4282) === 'webm' && values.get(0x86) === 'V_VP9' && values.get(0x83) === 1 && tracks === 1, 'JOURNEY_WEBM');
  requireJourney(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE, 'JOURNEY_DIMENSIONS');
  requireJourney(Number.isFinite(durationMs) && durationMs > 0 && durationMs <= MAX_DURATION_MS, 'JOURNEY_DURATION');
  return { width, height, durationMs, codec: 'V_VP9' };
}

function textContent(bytes, mediaType, record) {
  requireJourney(bytes.length <= MAX_TEXT, 'JOURNEY_SIZE');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new JourneyError('JOURNEY_UTF8'); }
  requireJourney(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text), 'JOURNEY_TEXT');
  // Text is returned for textContent only. Active document formats are never previews.
  requireJourney(!/<\s*(?:!doctype|html|svg|script|iframe|object|embed)|<\?xml/i.test(text), 'JOURNEY_ACTIVE_FORMAT');
  if (mediaType === 'application/json') {
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new JourneyError('JOURNEY_JSON'); }
    requireJourney(parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.mode === 'fixture', 'JOURNEY_JSON');
  } else {
    requireJourney(text.startsWith('WEBVTT\n') && !/[<>]/.test(text.replaceAll('-->', '')) && !/^(?:STYLE|REGION)\b/m.test(text), 'JOURNEY_VTT');
    const cues = [...text.matchAll(/^((?:\d{2}:)?\d{2}:\d{2}\.\d{3}) --> ((?:\d{2}:)?\d{2}:\d{2}\.\d{3})$/gm)];
    requireJourney(cues.length > 0 && cues.length <= 64 && cues.length === (text.match(/-->/g) ?? []).length, 'JOURNEY_VTT');
    const clock = value => {
      const parts = value.split(':').map(Number);
      const seconds = parts.pop(); const minutes = parts.pop(); const hours = parts.pop() ?? 0;
      requireJourney(seconds < 60 && minutes < 60, 'JOURNEY_VTT');
      return ((hours * 60 + minutes) * 60 + seconds) * 1000;
    };
    let lastEnd = 0;
    for (const match of cues) {
      const start = clock(match[1]); const end = clock(match[2]);
      requireJourney(start >= lastEnd && end > start && end <= record.duration_ms && end <= MAX_DURATION_MS, 'JOURNEY_DURATION');
      lastEnd = end;
    }
  }
  return text;
}

/** Format inspection is separate from, and grants none of, the preview read policy. */
export function inspectArtifactBytes(bytes, record) {
  requireJourney(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= MAX_BYTES && bytes.length === record.bytes, 'JOURNEY_SIZE');
  const metadata = { artifactId: record.artifact_id, revision: record.revision, sha256: record.sha256 };
  if (record.media_type === 'image/png') {
    Object.assign(metadata, pngMetadata(bytes));
    requireJourney(metadata.width === record.width && metadata.height === record.height, 'JOURNEY_DIMENSIONS');
    return { kind: 'image', bytes, mediaType: record.media_type, metadata };
  }
  if (record.media_type === 'video/webm') {
    Object.assign(metadata, webmMetadata(bytes));
    requireJourney(metadata.width === record.width && metadata.height === record.height, 'JOURNEY_DIMENSIONS');
    requireJourney(Number.isFinite(record.duration_ms) && Math.abs(metadata.durationMs - record.duration_ms) < 0.001 && record.codec === metadata.codec, 'JOURNEY_DURATION');
    return { kind: 'video', bytes, mediaType: record.media_type, metadata };
  }
  requireJourney(record.media_type === 'application/json' || record.media_type === 'text/vtt', 'JOURNEY_ACTIVE_FORMAT');
  const text = textContent(bytes, record.media_type, record);
  if (record.duration_ms !== undefined) metadata.durationMs = record.duration_ms;
  return { kind: 'text', bytes, mediaType: record.media_type, text, metadata };
}

/** Exact public fixture bytes only. The caller owns Blob URLs and their lifetime. */
export async function loadArtifactPreview(session, artifactId, { fetchImpl = globalThis.fetch, signal } = {}) {
  requireJourney(!signal?.aborted, 'JOURNEY_ABORTED');
  const { entity, record, pin } = previewDescriptor(session, artifactId);
  const bytes = await readPinnedFixtureFile(pin, { fetchImpl, signal, maxBytes: MAX_BYTES });
  requireJourney(!signal?.aborted, 'JOURNEY_ABORTED');
  const preview = inspectArtifactBytes(bytes, record);
  // Allows the caller to discard stale results without trusting an artifact label.
  Object.assign(preview.metadata, { ref: entity.ref, entityRevision: entity.revision,
    visibilityScope: session.view.visibility_scope_ref, snapshotId: session.view.snapshot_id,
    variant: session.scenario.variant, cursor: session.cursor });
  return preview;
}
