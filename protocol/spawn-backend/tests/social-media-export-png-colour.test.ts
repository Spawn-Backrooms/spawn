import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial;
  for (let bit = 0; bit < 8; bit++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function chunk(type: string, payload: number[]): number[] {
  const body = [...type].map((c) => c.charCodeAt(0)).concat(payload);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;
  const size = payload.length;
  return [
    size >>> 24, (size >> 16) & 255, (size >> 8) & 255, size & 255,
    ...body,
    crc >>> 24, (crc >> 16) & 255, (crc >> 8) & 255, crc & 255,
  ];
}
const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
const idat = chunk("IDAT", [0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
const iend = chunk("IEND", []);
function png(...chunks: number[][]): Uint8Array {
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10, ...chunks.flat(),
  ]);
}

describe("PNG colour ancillary chunks", () => {
  it("rejects malformed, duplicated, and misplaced gAMA/cHRM/sRGB", () => {
    expect(() =>
      inspectGeneratedMediaBytes(png(ihdr, chunk("gAMA", []), idat, iend)),
    ).toThrow(SocialMediaError);
    expect(() =>
      inspectGeneratedMediaBytes(
        png(ihdr, chunk("sRGB", [0]), chunk("sRGB", [1]), idat, iend),
      ),
    ).toThrow(SocialMediaError);
    expect(() =>
      inspectGeneratedMediaBytes(png(ihdr, chunk("sRGB", [4]), idat, iend)),
    ).toThrow(SocialMediaError);
    expect(() =>
      inspectGeneratedMediaBytes(
        png(ihdr, idat, chunk("cHRM", Array(32).fill(0)), iend),
      ),
    ).toThrow(SocialMediaError);
  });

  it("accepts well-formed colour chunks before the image data", () => {
    expect(
      inspectGeneratedMediaBytes(
        png(
          ihdr,
          chunk("gAMA", [0, 0, 0xb1, 0x8f]),
          chunk("sRGB", [0]),
          idat,
          iend,
        ),
      ),
    ).toMatchObject({ mime_type: "image/png", width: 1, height: 1 });
  });
});
