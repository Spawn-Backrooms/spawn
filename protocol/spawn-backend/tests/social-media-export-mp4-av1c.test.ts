import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the av1C payload varies.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v libsvtav1`: marker/version, profile 0, then a
// single sequence-header OBU whose LEB128 size tiles the rest of the box.
const AV1_C = Buffer.from("81000c000a0b000000043cffbc02f80040", "hex");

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

function mp4(av1C: Buffer): Uint8Array {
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
    "av01",
    u32(0),
    u16(0, 1),
    u16(0, 0),
    u32(0, 0, 0),
    u16(WIDTH, HEIGHT),
    u32(0x480000, 0x480000, 0),
    u16(1),
    Buffer.alloc(32),
    u16(0x18, 0xffff),
    box("av1C", av1C),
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
  const bytes = Buffer.from(AV1_C);
  bytes[at] = value;
  return bytes;
};

describe("MP4 av1C decoder configuration", () => {
  it("accepts the av1C ffmpeg writes, and a record with no config OBUs", () => {
    for (const av1C of [AV1_C, AV1_C.subarray(0, 4)])
      expect(inspectGeneratedMediaBytes(mp4(av1C))).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("accepts a metadata OBU tiling behind the sequence header", () => {
    // Metadata OBU (type 5) with a two-byte payload, size field present.
    const av1C = Buffer.concat([AV1_C, Buffer.from([0x2a, 2, 4, 0])]);
    expect(inspectGeneratedMediaBytes(mp4(av1C))).toMatchObject({
      mime_type: "video/mp4",
      duration_seconds: 2,
    });
  });

  it("refuses an av1C whose record or config OBUs do not read", () => {
    for (const bytes of [
      // A record truncated inside its fixed four-byte header: the marker
      // byte alone, and with only part of the profile/flags bytes. Reads
      // past the box would coerce to zero and satisfy the header masks,
      // so the length itself has to refuse these.
      mp4(AV1_C.subarray(0, 1)),
      mp4(AV1_C.subarray(0, 2)),
      mp4(AV1_C.subarray(0, 3)),
      // Marker clear, and a version other than 1.
      mp4(mutated(0, 0x01)),
      mp4(mutated(0, 0x82)),
      // A seq_profile AV1 does not define.
      mp4(mutated(1, 0xe0)),
      // twelve_bit set without high_bitdepth.
      mp4(mutated(2, 0x2c)),
      // Reserved bits of the fourth byte set, with and without a
      // presentation delay.
      mp4(mutated(3, 0x80)),
      mp4(mutated(3, 0x01)),
      // The sequence-header OBU size runs past the end of the box, and a
      // trailing byte no OBU accounts for.
      mp4(mutated(5, 0x7f)),
      mp4(Buffer.concat([AV1_C, Buffer.from([0])])),
      // An OBU without its size field, a forbidden bit set, and a second
      // sequence header behind the first.
      mp4(mutated(4, 0x08)),
      mp4(mutated(4, 0x8a)),
      mp4(Buffer.concat([AV1_C, AV1_C.subarray(4)])),
      // A sequence header naming a different profile than the record.
      mp4(mutated(6, 0x20)),
      // An OBU extension header whose reserved bits are set.
      mp4(
        Buffer.concat([
          AV1_C.subarray(0, 4),
          Buffer.from([0x0e, 0x07, 0x00]),
        ]),
      ),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
