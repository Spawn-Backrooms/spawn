import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const u32le = (value: number) => [
  value & 0xff,
  (value >> 8) & 0xff,
  (value >> 16) & 0xff,
  (value >> 24) & 0xff,
];

function chunk(type: string, payload: number[]): number[] {
  const pad = payload.length % 2 ? [0] : [];
  return [...ascii(type), ...u32le(payload.length), ...payload, ...pad];
}

function webp(...chunks: number[][]): Uint8Array {
  const body = chunks.flat();
  return Uint8Array.from([
    ...ascii("RIFF"),
    ...u32le(body.length + 4),
    ...ascii("WEBP"),
    ...body,
  ]);
}

// 1x1 canvas declaring EXIF, and a 1x1 lossless frame.
const vp8xExif = chunk("VP8X", [0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const vp8l = chunk("VP8L", [0x2f, 0, 0, 0, 0, 0]);

// A TIFF header (byte order, 42, first IFD offset) and an empty IFD
// (entry count 0, next IFD 0), in either byte order.
const littleEndian = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const bigEndian = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0];
// One declared entry: count 1, a full 12-byte entry, next IFD 0 (26 bytes).
const oneEntry = [
  0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0,
];

describe("WebP EXIF chunk", () => {
  it("accepts a readable TIFF header in either byte order", () => {
    for (const bytes of [
      webp(vp8xExif, vp8l, chunk("EXIF", littleEndian)),
      webp(vp8xExif, chunk("EXIF", bigEndian), vp8l),
      webp(vp8xExif, vp8l, chunk("EXIF", oneEntry)),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/webp",
        width: 1,
        height: 1,
      });
  });

  it("rejects an EXIF chunk whose TIFF header is not readable", () => {
    for (const payload of [
      // No TIFF header at all, only bytes behind the VP8X flag.
      [3, 4],
      [0x49, 0x49, 42, 0],
      // Byte order neither II nor MM.
      [0x49, 0x4d, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      // The 42 magic written for the other byte order.
      [0x49, 0x49, 0, 42, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0x4d, 0x4d, 42, 0, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0],
      // First IFD offset inside the TIFF header itself.
      [0x49, 0x49, 42, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      // First IFD offset past the end of the chunk.
      [0x49, 0x49, 42, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0x4d, 0x4d, 0, 42, 0, 0, 0, 64, 0, 0, 0, 0, 0, 0],
      // First IFD offset leaving only one byte for its entry count.
      [0x49, 0x49, 42, 0, 13, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      // Declared entry truncated: count 1 in a 10-byte chunk leaves no
      // room for its 12-byte entry or the next-IFD offset, either order.
      [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0],
      [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1],
      // Entry present but the 4-byte next-IFD offset is cut off.
      oneEntry.slice(0, 22),
      oneEntry.slice(0, 25),
    ])
      expect(() =>
        inspectGeneratedMediaBytes(webp(vp8xExif, vp8l, chunk("EXIF", payload))),
      ).toThrow(SocialMediaError);
  });
});
