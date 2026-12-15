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

const latin1 = (text: string) => [...text].map((char) => char.charCodeAt(0));

// An iTXt chunk whose only variable field is the language tag bytes.
const itextWithTag = (tag: number[]) =>
  chunk("iTXt", [
    ...latin1("Title"), 0, 0, 0,
    ...tag, 0,
    ...latin1("Title"), 0,
    ...latin1("hello"),
  ]);

function png(tag: number[]): Uint8Array {
  const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  // The inspector measures structure, not the zlib stream, so one opaque
  // IDAT payload stands in for the image data.
  const idat = chunk("IDAT", [0x78, 0x9c, 0x00]);
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...ihdr,
    ...itextWithTag(tag),
    ...idat,
    ...chunk("IEND", []),
  ]);
}

describe("PNG iTXt language tag", () => {
  it("accepts an empty or ASCII language tag", () => {
    for (const tag of [[], latin1("en"), latin1("en-US"), latin1("zh-Hant-TW")])
      expect(inspectGeneratedMediaBytes(png(tag))).toMatchObject({
        mime_type: "image/png",
        width: 1,
        height: 1,
      });
  });

  it("rejects a language tag outside the ASCII tag charset", () => {
    for (const tag of [
      // Underscore and space are not language-tag syntax.
      latin1("en_US"),
      latin1("en US"),
      // Control and DEL bytes name no language.
      [...latin1("en"), 0x01],
      [...latin1("en"), 0x7f],
      // Non-ASCII bytes are not an ASCII language tag.
      [0xff, 0xfe],
    ])
      expect(() => inspectGeneratedMediaBytes(png(tag))).toThrow(
        SocialMediaError,
      );
  });
});
