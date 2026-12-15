import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the sample entry type and its hvcC payload vary.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v libx265 -x265-params info=0 -tag:v hvc1`:
// a VPS, an SPS and a PPS array, each holding one NAL unit.
const HVC_C = Buffer.from(
  "0101600000009000000000003cf000fcfdf8f800000f03" +
    "a00001001840010c01ffff01600000030090000003000003003c959809" +
    "a10001002a42010101600000030090000003000003003ca00a080f165959a4932bc05a020000030002000003002810" +
    "a2000100074401c172b46240",
  "hex",
);

function u32(...values: number[]): Buffer {
  const bytes: number[] = [];
  for (const value of values)
    bytes.push(value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
  return Buffer.from(bytes);
}
function u16(...values: number[]): Buffer {
  return Buffer.from(values.flatMap((value) => [(value >>> 8) & 255, value & 255]));
}
function text(value: string): Buffer {
  return Buffer.from(value, "latin1");
}
function box(type: string, ...payload: Buffer[]): Buffer {
  const body = Buffer.concat(payload);
  return Buffer.concat([u32(body.length + 8), text(type), body]);
}

function mp4(entryType: string, hvcC: Buffer): Uint8Array {
  const duration = SAMPLES * SAMPLE_TICKS;
  const sizes = Array.from({ length: SAMPLES }, (_, i) => 60 + (i % 7) * 10);
  const chunks: number[] = [];
  let end = 8 + 20 + 8; // ftyp box, then the mdat header; samples start here.
  for (let i = 0; i < SAMPLES; i += CHUNK_SAMPLES) {
    chunks.push(end);
    for (let j = i; j < i + CHUNK_SAMPLES; j++) end += sizes[j];
  }
  const ftyp = box("ftyp", text("isom"), u32(0), text("iso2avc1mp41"));
  const mdat = box("mdat", Buffer.alloc(end - 8 - 20 - 8));
  const mvhd = box(
    "mvhd",
    u32(0, 0, 0, TIMESCALE, duration, 0x10000, 0x01000000, 0, 0),
    u32(...MATRIX),
    u32(0, 0, 0, 0, 0, 0, 2),
  );
  const tkhd = box(
    "tkhd",
    u32(1 /* enabled */, 0, 0, 1, 0, duration),
    u32(0, 0, 0, 0),
    u32(...MATRIX),
    u32(WIDTH << 16, HEIGHT << 16),
  );
  const entry = box(
    entryType,
    u32(0),
    u16(0, 1),
    u16(0, 0),
    u32(0, 0, 0),
    u16(WIDTH, HEIGHT),
    u32(0x480000, 0x480000, 0),
    u16(1),
    Buffer.alloc(32),
    u16(0x18, 0xffff),
    box("hvcC", hvcC),
  );
  const stbl = box(
    "stbl",
    box("stsd", u32(0, 1), entry),
    box("stts", u32(0, 1, SAMPLES, SAMPLE_TICKS)),
    box("stsz", u32(0, 0, SAMPLES), u32(...sizes)),
    box("stsc", u32(0, 1, 1, CHUNK_SAMPLES, 1)),
    box("stco", u32(0, chunks.length), u32(...chunks)),
  );
  const trak = box(
    "trak",
    tkhd,
    box(
      "mdia",
      box("mdhd", u32(0, 0, 0, TIMESCALE, duration), u16(0x55c4, 0)),
      box("hdlr", u32(0, 0), text("vide"), u32(0, 0, 0)),
      box("minf", box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))), stbl),
    ),
  );
  return new Uint8Array(Buffer.concat([ftyp, mdat, box("moov", mvhd, trak)]));
}

const mutated = (at: number, value: number) => {
  const bytes = Buffer.from(HVC_C);
  bytes[at] = value;
  return bytes;
};

describe("MP4 hvcC decoder configuration", () => {
  it("accepts the hvcC ffmpeg writes, for hvc1 and hev1 alike", () => {
    for (const entryType of ["hvc1", "hev1"])
      expect(inspectGeneratedMediaBytes(mp4(entryType, HVC_C))).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("accepts a further array beside the parameter sets", () => {
    // ffmpeg also writes a prefix-SEI array (type 39, completeness clear)
    // when the encoder embeds its settings; it tiles like any other.
    const sei = Buffer.concat([
      mutated(22, 4),
      Buffer.from([0x27, 0, 1, 0, 4, 0x4e, 0x01, 0x04, 0x03]),
    ]);
    expect(inspectGeneratedMediaBytes(mp4("hvc1", sei))).toMatchObject({
      mime_type: "video/mp4",
      duration_seconds: 2,
    });
  });

  it("refuses an hvcC whose NAL arrays do not tile the box", () => {
    for (const bytes of [
      // The fixed header alone, naming no arrays: an hvc1 stream keeps its
      // parameter sets in the record, so there is nothing to decode with.
      mp4("hvc1", mutated(22, 0).subarray(0, 23)),
      // The array count names a fourth array the box does not carry.
      mp4("hvc1", mutated(22, 4)),
      // Trailing bytes after the last array.
      mp4("hvc1", Buffer.concat([HVC_C, Buffer.from([0])])),
      // An array holding no NAL units.
      mp4("hvc1", mutated(25, 0)),
      // The VPS length runs past the end of the box.
      mp4("hvc1", mutated(27, 0xff)),
      // A VPS of length zero, and one too short for its two-byte header.
      mp4("hvc1", Buffer.concat([HVC_C.subarray(0, 26), u16(0), HVC_C.subarray(28)])),
      mp4("hvc1", Buffer.concat([HVC_C.subarray(0, 26), u16(1), HVC_C.subarray(28)])),
      // No PPS array behind the SPS.
      mp4("hvc1", mutated(22, 2).subarray(0, 99)),
      // Reserved bits of the segmentation, parallelism, chroma and
      // bit-depth bytes cleared, and the reserved bit of an array header set.
      mp4("hvc1", mutated(13, 0x0f)),
      mp4("hvc1", mutated(15, 0x00)),
      mp4("hvc1", mutated(16, 0x01)),
      mp4("hvc1", mutated(17, 0x00)),
      mp4("hvc1", mutated(18, 0x00)),
      mp4("hvc1", mutated(23, 0xe0)),
      // lengthSizeMinusOne of 2 (a reserved 3-byte NAL length prefix) in
      // byte 21, for hvc1 and hev1 alike.
      mp4("hvc1", mutated(21, 0x0e)),
      mp4("hev1", mutated(21, 0x0e)),
      // The VPS array carries an SPS NAL unit, the SPS array a PPS.
      mp4("hvc1", mutated(28, 0x42)),
      mp4("hvc1", mutated(57, 0x44)),
      // A forbidden_zero_bit set in the VPS header, and a
      // nuh_temporal_id_plus1 of zero in the SPS header.
      mp4("hvc1", mutated(28, 0xc0)),
      mp4("hvc1", mutated(58, 0x00)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
