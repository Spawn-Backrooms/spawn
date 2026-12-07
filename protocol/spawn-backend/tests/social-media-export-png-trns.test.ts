import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

function chunk(type: string, data: number[]): number[] {
  const body = [...type].map((c) => c.charCodeAt(0)).concat(data);
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const u32 = (value: number) => [
    value >>> 24,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ];
  return [...u32(data.length), ...body, ...u32(crc)];
}

function png(color: number, extra: number[][]): Uint8Array {
  const ihdr = [0, 0, 0, 1, 0, 0, 0, 1, 8, color, 0, 0, 0];
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk("IHDR", ihdr),
    ...extra.flatMap((c) => c),
    ...chunk("IDAT", [0]),
    ...chunk("IEND", []),
  ]);
}

describe("PNG tRNS validation", () => {
  it("rejects tRNS for alpha color types", () => {
    for (const color of [4, 6]) {
      expect(() =>
        inspectGeneratedMediaBytes(png(color, [chunk("tRNS", [0, 0, 0, 0, 0, 0])])),
      ).toThrow(SocialMediaError);
    }
  });

  it("accepts a well-formed tRNS for truecolor", () => {
    expect(
      inspectGeneratedMediaBytes(png(2, [chunk("tRNS", [0, 0, 0, 0, 0, 0])])),
    ).toMatchObject({ mime_type: "image/png", width: 1, height: 1 });
  });
});
