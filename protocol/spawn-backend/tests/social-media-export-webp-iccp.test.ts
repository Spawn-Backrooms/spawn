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
const u32be = (value: number) => [
  (value >> 24) & 0xff,
  (value >> 16) & 0xff,
  (value >> 8) & 0xff,
  value & 0xff,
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

const vp8x = (flags: number) =>
  chunk("VP8X", [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const vp8l = () => chunk("VP8L", [0x2f, ...u32le(0), 0]);
const ICC = 0x20;

// A minimal readable ICC profile header: 128 bytes, the big-endian profile
// size in the first word, and the "acsp" signature at offset 36.
function iccProfile(size = 128): number[] {
  const profile = new Array<number>(size).fill(0);
  profile.splice(0, 4, ...u32be(size));
  if (size >= 40) profile.splice(36, 4, ...ascii("acsp"));
  return profile;
}

describe("WebP ICCP chunk", () => {
  it("accepts a readable ICC profile", () => {
    expect(
      inspectGeneratedMediaBytes(
        webp(vp8x(ICC), chunk("ICCP", iccProfile()), vp8l()),
      ),
    ).toMatchObject({ mime_type: "image/webp", width: 1, height: 1 });
  });

  it("rejects an ICCP chunk that is not a readable ICC profile", () => {
    const wrongSignature = iccProfile();
    wrongSignature.splice(36, 4, ...ascii("xxxx"));
    const wrongSize = iccProfile();
    wrongSize.splice(0, 4, ...u32be(256));
    for (const payload of [
      [1, 2],
      iccProfile(64),
      wrongSignature,
      wrongSize,
    ])
      expect(() =>
        inspectGeneratedMediaBytes(
          webp(vp8x(ICC), chunk("ICCP", payload), vp8l()),
        ),
      ).toThrow(SocialMediaError);
  });
});
