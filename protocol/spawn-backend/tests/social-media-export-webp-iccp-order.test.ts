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

// 1x1 canvas declaring an ICC profile and alpha.
const vp8x = () =>
  chunk("VP8X", [0x20 | 0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
// 1x1 lossy key frame with a one-byte first partition.
const vp8 = () =>
  chunk("VP8 ", [0x30, 0, 0, 0x9d, 0x01, 0x2a, 1, 0, 1, 0, 0]);

describe("WebP ICC profile chunk order", () => {
  it("accepts the profile before the alpha bitstream", () => {
    expect(
      inspectGeneratedMediaBytes(
        webp(vp8x(), chunk("ICCP", [1, 2]), chunk("ALPH", [0, 0]), vp8()),
      ),
    ).toMatchObject({ mime_type: "image/webp", width: 1, height: 1 });
  });

  it("rejects a profile that arrives after the alpha bitstream", () => {
    // RFC 9649 section 2.7: 'VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH' and
    // the bitstream chunk MUST appear in that order, and readers SHOULD
    // fail when reconstruction/colour chunks are out of order. Both
    // chunks precede the frame here, so only their relative order is
    // wrong.
    expect(() =>
      inspectGeneratedMediaBytes(
        webp(vp8x(), chunk("ALPH", [0, 0]), chunk("ICCP", [1, 2]), vp8()),
      ),
    ).toThrow(SocialMediaError);
  });
});
