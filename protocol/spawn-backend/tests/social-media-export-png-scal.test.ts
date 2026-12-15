import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// PNG chunk CRC-32 (ISO/IEC 15948), table-driven like the inspector's.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, initial) => {
  let value = initial;
  for (let bit = 0; bit < 8; bit++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function chunk(type: string, payload: number[]): number[] {
  const body = [...[...type].map((char) => char.charCodeAt(0)), ...payload];
  let crc = 0xffffffff;
  for (const byte of body)
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;
  const length = payload.length;
  return [
    length >>> 24, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff,
    ...body,
    crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff,
  ];
}

function png(middle: number[][], afterData: number[][] = []): Uint8Array {
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
    ...middle.flat(),
    ...chunk("IDAT", [0x78, 0x9c, 0x00]),
    ...afterData.flat(),
    ...chunk("IEND", []),
  ]);
}

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
// sCAL: unit byte (1 = metre, 2 = radian), width, null, height.
const scal = (width = "1.5", height = "2", unit = 1) =>
  chunk("sCAL", [unit, ...ascii(width), 0, ...ascii(height)]);

describe("PNG sCAL physical scale chunk", () => {
  it("accepts a well-formed sCAL before IDAT", () => {
    for (const bytes of [
      png([scal()]),
      // Radian unit, signed fraction and trailing-dot exponent forms.
      png([scal("+.5", "1.e2", 2)]),
      // Checked as text, not through Number: neither value underflows
      // to zero nor overflows to infinity.
      png([scal("1e-999", "1e999")]),
      png([chunk("PLTE", [0, 0, 0]), scal()]),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/png",
        width: 1,
        height: 1,
      });
  });

  it("rejects a malformed sCAL payload", () => {
    for (const bytes of [
      // The unit specifier is 1 (metre) or 2 (radian) only.
      png([scal("1", "2", 0)]),
      png([scal("1", "2", 3)]),
      // Both scales are positive numbers.
      png([scal("0")]),
      png([scal("1", "0.0e5")]),
      png([scal("-1")]),
      png([scal("1", "-2")]),
      // Missing separator, empty fields, and a third field.
      png([chunk("sCAL", [1, ...ascii("12")])]),
      png([scal("", "2")]),
      png([scal("1", "")]),
      png([chunk("sCAL", [1, ...ascii("1"), 0, ...ascii("2"), 0, ...ascii("3")])]),
      // Not ASCII floating-point text.
      png([scal("1e+")]),
      png([scal("nan", "1")]),
      png([scal(" 1", "2")]),
      png([chunk("sCAL", [1, 0xb1, 0, ...ascii("2")])]),
      png([chunk("sCAL", [])]),
      png([chunk("sCAL", [1])]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("rejects a duplicated sCAL or one placed after IDAT", () => {
    for (const bytes of [png([scal(), scal()]), png([], [scal()])])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });
});
