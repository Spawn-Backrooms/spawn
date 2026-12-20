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

function png(middle: number[][], afterData: number[][] = []): Uint8Array {
  const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  // The inspector measures structure, not the zlib stream, so one opaque
  // IDAT payload stands in for the image data.
  const idat = chunk("IDAT", [0x78, 0x9c, 0x00]);
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...ihdr,
    ...middle.flat(),
    ...idat,
    ...afterData.flat(),
    ...chunk("IEND", []),
  ]);
}

const text = (payload: number[]) => chunk("tEXt", payload);
const ztext = (payload: number[]) => chunk("zTXt", payload);
const itext = (payload: number[]) => chunk("iTXt", payload);
const splt = (payload: number[]) => chunk("sPLT", payload);
// One 8-bit sPLT entry: red, green, blue, alpha, 2-byte frequency.
const splt8 = (name: string) =>
  splt([...latin1(name), 0, 8, 255, 0, 0, 255, 0, 1]);

describe("PNG text and suggested-palette chunks", () => {
  it("accepts well-formed tEXt, zTXt, iTXt, and sPLT chunks", () => {
    for (const bytes of [
      png([text([...latin1("Title"), 0, ...latin1("hello")])]),
      // Text chunks may also follow the image data.
      png([], [text([...latin1("Comment"), 0, ...latin1("after")])]),
      png([ztext([...latin1("Description"), 0, 0, 0x78, 0x9c, 0x00])]),
      png([
        itext([
          ...latin1("Title"), 0, 0, 0,
          ...latin1("en"), 0,
          ...latin1("Title"), 0,
          0xe2, 0x9c, 0x93, // UTF-8 check mark
        ]),
      ]),
      // Compressed iTXt (flag 1): text is a genuine zlib stream of
      // UTF-8 "café ✓", not UTF-8 bytes themselves.
      png([
        itext([
          ...latin1("Title"), 0, 1, 0,
          ...latin1("fr"), 0,
          ...latin1("Titre"), 0,
          120, 156, 75, 78, 76, 59, 188, 82, 225, 209, 156, 201, 0, 22, 38, 4, 200,
        ]),
      ]),
      png([splt8("web")]),
      // 16-bit sPLT entry: four 2-byte samples plus 2-byte frequency.
      png([splt([...latin1("deep"), 0, 16, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5])]),
      // Distinct suggested-palette names may coexist.
      png([splt8("web"), splt8("print")]),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/png",
        width: 1,
        height: 1,
      });
  });

  it("rejects text chunks whose keyword breaks the Latin-1 keyword rules", () => {
    for (const bytes of [
      // No null separator between keyword and text at all.
      png([text(latin1("Titlehello"))]),
      // Empty keyword.
      png([text([0, ...latin1("hello")])]),
      // Keyword longer than 79 bytes.
      png([text([...latin1("K".repeat(80)), 0, ...latin1("hello")])]),
      // Leading, trailing, and consecutive spaces are not allowed.
      png([text([...latin1(" Title"), 0, ...latin1("hello")])]),
      png([text([...latin1("Title "), 0, ...latin1("hello")])]),
      png([text([...latin1("My  Title"), 0, ...latin1("hello")])]),
      // Control bytes are not printable Latin-1.
      png([text([...latin1("Ti"), 0x01, ...latin1("tle"), 0, 0x41])]),
      png([ztext([...latin1("Bad  Key"), 0, 0, 0x78])]),
      png([itext([0, 0, 0, 0, 0])]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("rejects zTXt and iTXt chunks with invalid compression or UTF-8 fields", () => {
    for (const bytes of [
      // zTXt compression method must be 0 (deflate) and data must follow.
      png([ztext([...latin1("Title"), 0, 1, 0x78])]),
      png([ztext([...latin1("Title"), 0, 0])]),
      png([ztext([...latin1("Title"), 0])]),
      // iTXt compression flag is 0 or 1, method must be 0.
      png([itext([...latin1("Title"), 0, 2, 0, 0, 0])]),
      png([itext([...latin1("Title"), 0, 1, 1, 0, 0])]),
      // iTXt language tag and translated keyword must be null-terminated.
      png([itext([...latin1("Title"), 0, 0, 0, ...latin1("en")])]),
      png([itext([...latin1("Title"), 0, 0, 0, 0, ...latin1("Title")])]),
      // iTXt translated keyword and text must be valid UTF-8.
      png([itext([...latin1("Title"), 0, 0, 0, 0, 0xff, 0])]),
      png([itext([...latin1("Title"), 0, 0, 0, 0, 0, 0xff])]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("rejects malformed or misplaced sPLT chunks", () => {
    for (const bytes of [
      // Sample depth must be 8 or 16.
      png([splt([...latin1("web"), 0, 4, 1, 2, 3])]),
      // Entry bytes must be a whole number of 6-byte (8-bit) entries.
      png([splt([...latin1("web"), 0, 8, 255, 0, 0])]),
      png([splt([...latin1("web"), 0, 8])]),
      // Entry bytes must be a whole number of 10-byte (16-bit) entries.
      png([splt([...latin1("web"), 0, 16, 0, 1, 0, 2, 0, 3, 0, 4])]),
      // Palette names follow the keyword rules and must be unique.
      png([splt([0, 8, 255, 0, 0, 255, 0, 1])]),
      png([splt8("web"), splt8("web")]),
      // sPLT must precede IDAT.
      png([], [splt8("web")]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("validates PNG iTXt language tag subtag boundaries", () => {
    const imageWithTag = (tag: number[], compressionFlag = 0) =>
      png([itext([...latin1("Title"), 0, compressionFlag, 0, ...tag, 0, 0, 65])]);

    for (const tag of ["", "en", "EN-us", "es-419", "zh-Hant-TW"]) {
      expect(inspectGeneratedMediaBytes(imageWithTag(latin1(tag))).mime_type).toBe(
        "image/png",
      );
    }

    for (const tag of [
      latin1("-en"),
      latin1("en-"),
      latin1("en--US"),
      latin1("-"),
      latin1("en_US"),
      latin1("en US"),
      [0x66, 0x72, 0xe9],
    ]) {
      expect(() => inspectGeneratedMediaBytes(imageWithTag(tag))).toThrow(
        SocialMediaError,
      );
    }

    // Compressed iTXt (flag = 1) must enforce the same subtag boundary rules.
    expect(() =>
      inspectGeneratedMediaBytes(imageWithTag(latin1("en--US"), 1)),
    ).toThrow(SocialMediaError);
  });
});
