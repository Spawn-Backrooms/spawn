import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const segment = (marker: number, payload: number[]) => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
];
// 1x1 baseline frame and a one-component scan, as in the APP0/APP2 suite.
const sof = segment(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]);
const sos = segment(0xda, [1, 1, 0, 0, 63, 0]);
const jpeg = (...segments: number[][]) =>
  Uint8Array.from([
    0xff, 0xd8, ...segments.flat(), ...sof, ...sos, 0, 0xff, 0xd9,
  ]);

const icc = (sequence: number, count: number, data: number[]) =>
  segment(0xe2, [...ascii("ICC_PROFILE\0"), sequence, count, ...data]);

// A readable ICC profile: a 128-byte header whose first word is the
// profile size in bytes and which carries the "acsp" signature at
// offset 36.
const profile = (size = 128) => {
  const bytes = new Array(size).fill(0);
  bytes[0] = (size >>> 24) & 0xff;
  bytes[1] = (size >>> 16) & 0xff;
  bytes[2] = (size >>> 8) & 0xff;
  bytes[3] = size & 0xff;
  bytes.splice(36, 4, ...ascii("acsp"));
  return bytes;
};

describe("JPEG ICC APP2 profile content", () => {
  it("accepts a readable profile, split or out of order", () => {
    const whole = profile();
    for (const bytes of [
      jpeg(icc(1, 1, whole)),
      // Split inside the header, so neither chunk alone holds it.
      jpeg(icc(1, 2, whole.slice(0, 40)), icc(2, 2, whole.slice(40))),
      // Sequence numbers, not arrival order, tile the profile.
      jpeg(icc(2, 2, whole.slice(40)), icc(1, 2, whole.slice(0, 40))),
      // An APP2 segment with another identifier stays generic.
      jpeg(segment(0xe2, ascii("MPF\0garbage"))),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/jpeg",
        width: 1,
        height: 1,
      });
  });

  it("rejects chunks that tile into no readable profile", () => {
    const whole = profile();
    const unsigned = profile();
    unsigned.splice(36, 4, 0, 0, 0, 0);
    const oversized = profile();
    oversized[3] = 129;
    for (const bytes of [
      // Chunks tile the sequence but carry three garbage bytes.
      jpeg(icc(1, 2, [1, 2]), icc(2, 2, [3])),
      // Shorter than the 128-byte ICC header.
      jpeg(icc(1, 1, whole.slice(0, 64))),
      // The size word disagrees with the assembled profile length.
      jpeg(icc(1, 1, oversized)),
      jpeg(icc(1, 1, [...whole, 0])),
      // No "acsp" signature at offset 36.
      jpeg(icc(1, 1, unsigned)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });
});
