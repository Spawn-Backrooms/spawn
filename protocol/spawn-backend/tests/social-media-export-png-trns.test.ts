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

function png(color: number, depth: number, middle: number[][]): Uint8Array {
  const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, depth, color, 0, 0, 0]);
  // The inspector measures structure, not the zlib stream, so one opaque
  // IDAT payload stands in for the image data.
  const idat = chunk("IDAT", [0x78, 0x9c, 0x00]);
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10,
    ...ihdr,
    ...middle.flat(),
    ...idat,
    ...chunk("IEND", []),
  ]);
}

const palette = (entries: number) =>
  chunk("PLTE", Array.from({ length: entries * 3 }, (_, i) => i & 0xff));
const trns = (payload: number[]) => chunk("tRNS", payload);

describe("PNG tRNS transparency chunk", () => {
  it("accepts a well-placed tRNS for each colour type that allows one", () => {
    for (const bytes of [
      // Colour type 3: one alpha byte per palette entry at most, after PLTE.
      png(3, 8, [palette(2), trns([0, 128])]),
      png(3, 8, [palette(2), trns([255])]),
      // Colour type 0: a single 2-byte transparent grey sample.
      png(0, 8, [trns([0, 7])]),
      // Colour type 2: three 2-byte transparent RGB samples.
      png(2, 8, [trns([0, 1, 0, 2, 0, 3])]),
      // A suggested palette may precede tRNS for truecolour too.
      png(2, 8, [palette(1), trns([0, 1, 0, 2, 0, 3])]),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/png",
        width: 1,
        height: 1,
      });
  });

  it("rejects tRNS for colour types that already carry alpha", () => {
    // Colour types 4 (grey+alpha) and 6 (RGBA) must not contain tRNS:
    // their alpha channel already says what tRNS would contradict.
    expect(() => inspectGeneratedMediaBytes(png(4, 8, [trns([0, 7])]))).toThrow(
      SocialMediaError,
    );
    expect(
      () => inspectGeneratedMediaBytes(png(6, 8, [trns([0, 1, 0, 2, 0, 3])])),
    ).toThrow(SocialMediaError);
  });

  it("rejects a tRNS whose length does not match the colour type", () => {
    for (const bytes of [
      png(0, 8, [trns([7])]),
      png(0, 8, [trns([0, 7, 0])]),
      png(2, 8, [trns([0, 1, 0, 2])]),
      png(2, 8, [trns([])]),
      // More alpha bytes than the palette has entries names entries that
      // do not exist; an empty tRNS declares no transparency at all.
      png(3, 8, [palette(2), trns([0, 128, 255])]),
      png(3, 8, [palette(2), trns([])]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });

  it("rejects tRNS out of order or duplicated", () => {
    for (const bytes of [
      // Palette alpha needs the palette first.
      png(3, 8, [trns([0]), palette(2)]),
      // Truecolour suggested palette: tRNS before PLTE is still misplaced.
      png(2, 8, [trns([0, 1, 0, 2, 0, 3]), palette(1)]),
      // At most one tRNS chunk.
      png(0, 8, [trns([0, 7]), trns([0, 8])]),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
    // tRNS after IDAT: build by hand, since png() puts IDAT last.
    const ihdr = chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
    const afterData = Uint8Array.from([
      137, 80, 78, 71, 13, 10, 26, 10,
      ...ihdr,
      ...chunk("IDAT", [0x78, 0x9c, 0x00]),
      ...trns([0, 7]),
      ...chunk("IEND", []),
    ]);
    expect(() => inspectGeneratedMediaBytes(afterData)).toThrow(SocialMediaError);
  });
});
