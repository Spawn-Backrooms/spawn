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
const int32 = (value: number) => [
  (value >> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff,
];
// pCAL: calibration name, null, sample min/max int32, equation type,
// parameter count, unit name, null, null-separated ASCII parameters.
const pcal = (
  name = "cal",
  params = ["0", "1"],
  min = 0,
  max = 255,
  equation = 0,
  count = params.length,
  unit = "m",
) =>
  chunk("pCAL", [
    ...ascii(name), 0, ...int32(min), ...int32(max), equation, count,
    ...ascii(unit), 0, ...ascii(params.join("\0")),
  ]);

describe("PNG pCAL calibration chunk", () => {
  it("accepts a well-formed pCAL before IDAT", () => {
    for (const bytes of [
      png([pcal()]),
      // Checked as text, not through Number: neither parameter
      // overflows to infinity nor underflows to zero.
      png([pcal("Temperature", ["1e999", "-2e-999"])]),
      // Empty unit name, signed fraction and trailing-dot exponent.
      png([pcal("cal", ["+.5", "-1.e2"], 0, 255, 0, 2, "")]),
      // Equation types 1 and 3 fix three and four parameters.
      png([pcal("cal", ["0", "1", "2"], 0, 255, 1)]),
      png([pcal("cal", ["0", "1", "2", "3"], 0, 255, 3)]),
      png([chunk("PLTE", [0, 0, 0]), pcal()]),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/png",
        width: 1,
        height: 1,
      });
  });

  it("rejects a malformed pCAL payload", () => {
    for (const bytes of [
      // Calibration name follows the PNG keyword rule.
      png([pcal("bad  name")]),
      png([pcal(" cal")]),
      png([pcal("")]),
      // Original sample minimum and maximum must differ.
      png([pcal("cal", ["0", "1"], 0, 0)]),
      // Equation type is 0-3 and fixes the parameter count.
      png([pcal("cal", ["0", "1"], 0, 255, 4, 2)]),
      png([pcal("cal", ["0", "1"], 0, 255, 0, 3)]),
      // Missing and extra parameters.
      png([pcal("cal", ["0"], 0, 255, 0, 2)]),
      png([pcal("cal", ["0", "1", "2"], 0, 255, 0, 2)]),
      // Parameters are ASCII floating-point text.
      png([pcal("cal", ["nan", "1"])]),
      png([pcal("cal", ["", "1"])]),
      // Unit name is Latin-1 text.
      png([pcal("cal", ["0", "1"], 0, 255, 0, 2, "m\u0001")]),
      // Truncated header and unterminated unit name.
      png([chunk("pCAL", [...ascii("cal"), 0, 0, 0])]),
      png([
        chunk("pCAL", [
          ...ascii("cal"), 0, ...int32(0), ...int32(255), 0, 2, ...ascii("m"),
        ]),
      ]),
      png([chunk("pCAL", [])]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("rejects a duplicated pCAL or one placed after IDAT", () => {
    for (const bytes of [png([pcal(), pcal()]), png([], [pcal()])])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });
});
