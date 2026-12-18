// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// Small deterministic fixture media helpers. No browser or external service needed.
import { deflateSync, inflateSync } from 'node:zlib';

export const WIDTH = 320;
export const HEIGHT = 180;
export const PATCH = Object.freeze({ x: 136, y: 48, width: 32, height: 80 });

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const tag = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tag, data])));
  return Buffer.concat([length, tag, data, crc]);
}

export function encodePng(pixels, width = WIDTH, height = HEIGHT) {
  if (pixels.length !== width * height * 4) throw new Error('FIXTURE_PIXEL_LENGTH');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Deliberately bounded to the committed RGBA, non-interlaced, filter-zero fixtures.
// This is a fixture verifier, not a general media preview decoder.
export function decodePng(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 1_000_000 || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) throw new Error('FIXTURE_PNG_FORMAT');
  let offset = 8; let width; let height; let ended = false; const idat = [];
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('FIXTURE_PNG_TRUNCATED');
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) throw new Error('FIXTURE_PNG_TRUNCATED');
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) !== bytes.readUInt32BE(offset + 8 + length)) throw new Error('FIXTURE_PNG_CRC');
    if (type === 'IHDR') {
      if (width || length !== 13) throw new Error('FIXTURE_PNG_FORMAT');
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      if (!width || !height || width > 2048 || height > 2048 || data[8] !== 8 || data[9] !== 6 || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) throw new Error('FIXTURE_PNG_FORMAT');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') { if (length || offset + 12 !== bytes.length) throw new Error('FIXTURE_PNG_FORMAT'); ended = true; }
    else throw new Error('FIXTURE_PNG_FORMAT');
    offset += length + 12;
  }
  if (!width || !ended || idat.length === 0) throw new Error('FIXTURE_PNG_FORMAT');
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: height * (width * 4 + 1) });
  if (raw.length !== height * (width * 4 + 1)) throw new Error('FIXTURE_PNG_LENGTH');
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    if (raw[y * (width * 4 + 1)] !== 0) throw new Error('FIXTURE_PNG_FILTER');
    raw.copy(pixels, y * width * 4, y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1));
  }
  return { width, height, pixels };
}

export function plate(kind = 'corrected') {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    let color = [31, 35, 38];
    if (x >= 24 && x < 296 && y >= 24 && y < 156) {
      const grain = ((x * 13 + y * 17) % 7) - 3;
      color = [164 + grain, 162 + grain, 154 + grain];
    }
    const radius = (x - 160) ** 2 + (y - 90) ** 2;
    if (radius >= 44 ** 2 && radius <= 49 ** 2) color = [185, 121, 70];
    if (x >= 54 && x < 266 && y >= 138 && y < 142) color = [76, 255, 169];
    const within = x >= PATCH.x && x < PATCH.x + PATCH.width && y >= PATCH.y && y < PATCH.y + PATCH.height;
    if (within && (kind === 'original' || (kind === 'candidate' && y < 84)) && Math.abs(x - (151 + Math.floor((y - 48) / 13))) < 3) color = [36, 38, 41];
    if (kind === 'mask') color = within ? [255, 255, 255] : [0, 0, 0];
    const index = (y * WIDTH + x) * 4; pixels.set([...color, 255], index);
  }
  return pixels;
}

export function applyFrozenPatch(original, mask, acceptedPatch) {
  const a = decodePng(original); const b = decodePng(mask); const c = decodePng(acceptedPatch);
  if (a.width !== b.width || a.height !== b.height || a.width !== c.width || a.height !== c.height) throw new Error('FIXTURE_PATCH_DIMENSIONS');
  const pixels = Buffer.from(a.pixels);
  for (let i = 0; i < pixels.length; i += 4) {
    if (![0, 255].includes(b.pixels[i]) || b.pixels[i] !== b.pixels[i + 1] || b.pixels[i] !== b.pixels[i + 2] || b.pixels[i + 3] !== 255) throw new Error('FIXTURE_MASK_NOT_BINARY');
    if (b.pixels[i] === 255) c.pixels.copy(pixels, i, i, i + 4);
  }
  return encodePng(pixels, a.width, a.height);
}

function vint(bytes, offset, identifier = false) {
  if (offset >= bytes.length) throw new Error('FIXTURE_WEBM_TRUNCATED');
  let length = 1; let marker = 0x80;
  while (length <= 8 && !(bytes[offset] & marker)) { length++; marker >>= 1; }
  if (length > 8 || offset + length > bytes.length || (identifier && length > 4)) throw new Error('FIXTURE_WEBM_FORMAT');
  let value = BigInt(identifier ? bytes[offset] : bytes[offset] & (marker - 1));
  for (let i = 1; i < length; i++) value = value * 256n + BigInt(bytes[offset + i]);
  return { length, value, unknown: !identifier && value === (1n << BigInt(length * 7)) - 1n };
}

export function readWebmMetadata(bytes) {
  if (bytes.length < 4 || bytes.length > 1_000_000 || bytes.readUInt32BE(0) !== 0x1a45dfa3) throw new Error('FIXTURE_WEBM_FORMAT');
  const containers = new Set([0x1a45dfa3, 0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0]);
  const out = { timecodeScale: 1_000_000 };
  function visit(start, end, depth = 0) {
    if (depth > 8) throw new Error('FIXTURE_WEBM_DEPTH');
    for (let at = start; at < end;) {
      const id = vint(bytes, at, true); const size = vint(bytes, at + id.length);
      const from = at + id.length + size.length;
      const to = size.unknown ? end : from + Number(size.value);
      if (!Number.isSafeInteger(to) || to > end || to < from) throw new Error('FIXTURE_WEBM_TRUNCATED');
      const tag = Number(id.value); const data = bytes.subarray(from, to);
      if (containers.has(tag)) visit(from, to, depth + 1);
      else if ([0x2ad7b1, 0xb0, 0xba].includes(tag)) {
        if (!data.length || data.length > 6) throw new Error('FIXTURE_WEBM_INTEGER');
        const value = data.readUIntBE(0, data.length);
        out[tag === 0x2ad7b1 ? 'timecodeScale' : tag === 0xb0 ? 'width' : 'height'] = value;
      } else if (tag === 0x4489) {
        if (![4, 8].includes(data.length)) throw new Error('FIXTURE_WEBM_DURATION');
        out.durationTicks = data.length === 4 ? data.readFloatBE(0) : data.readDoubleBE(0);
      } else if (tag === 0x86) out.codec = data.toString('ascii');
      at = to;
    }
  }
  visit(0, bytes.length);
  out.duration_ms = out.durationTicks * out.timecodeScale / 1_000_000;
  if (!(out.width > 0 && out.height > 0 && Number.isFinite(out.duration_ms) && out.duration_ms > 0 && out.codec === 'V_VP9')) throw new Error('FIXTURE_WEBM_METADATA');
  return out;
}
