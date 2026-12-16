import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the VisualSampleEntry record (the 78 fixed bytes of the
// avc1 entry before its avcC) varies.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v libx264` (SPS/PPS only; never decoded here).
const AVC_C = Buffer.from(
  "0164000dffe100176764000dacb20283f60220000003002000000781e2854901000668ebc3cb22c0fdf8f800",
  "hex",
);
// The VisualSampleEntry ffmpeg writes for every codec it puts in MP4
// (libx264, libx265, mpeg4, libvpx-vp9 and libsvtav1 all measured): six
// reserved bytes, data_reference_index 1, pre_defined and reserved 0,
// three pre_defined words 0, the coded size, 72 dpi both ways, a reserved
// word 0, frame_count 1, a 32-byte compressorname (length byte, text, zero
// padding), depth 0x0018 and pre_defined -1.
const compressor = (name: string) => {
  const field = Buffer.alloc(32);
  field[0] = name.length;
  field.write(name, 1, "latin1");
  return field;
};
const entry = (name: Buffer = compressor("Lavc62.28.102 libx264")) =>
  Buffer.concat([
    u32(0),
    u16(0, 1),
    u16(0, 0),
    u32(0, 0, 0),
    u16(WIDTH, HEIGHT),
    u32(0x480000, 0x480000, 0),
    u16(1),
    name,
    u16(0x18, 0xffff),
  ]);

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

function mp4(record: Buffer = entry()): Uint8Array {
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
  const dinf = box("dinf", box("dref", u32(0, 1), box("url ", u32(1))));
  const trak = box(
    "trak",
    box(
      "tkhd",
      u32(1 /* enabled */, 0, 0, 1, 0, duration),
      u32(0, 0, 0, 0),
      u32(...MATRIX),
      u32(WIDTH << 16, HEIGHT << 16),
    ),
    box(
      "mdia",
      box("mdhd", u32(0, 0, 0, TIMESCALE, duration), u16(0x55c4, 0)),
      box(
        "hdlr",
        u32(0, 0),
        text("vide"),
        u32(0, 0, 0),
        text("VideoHandler"),
        Buffer.from([0]),
      ),
      box(
        "minf",
        dinf,
        box(
          "stbl",
          box("stsd", u32(0, 1), box("avc1", record, box("avcC", AVC_C))),
          box("stts", u32(0, 1, SAMPLES, SAMPLE_TICKS)),
          box("stsz", u32(0, 0, SAMPLES), u32(...sizes)),
          box("stsc", u32(0, 1, 1, CHUNK_SAMPLES, 1)),
          box("stco", u32(0, chunks.length), u32(...chunks)),
        ),
      ),
    ),
  );
  return new Uint8Array(Buffer.concat([ftyp, mdat, box("moov", mvhd, trak)]));
}

const mutated = (record: Buffer, at: number, value: number) => {
  const bytes = Buffer.from(record);
  bytes[at] = value;
  return bytes;
};

describe("MP4 visual sample entry", () => {
  it("accepts the entry records real encoders write", () => {
    for (const bytes of [
      // The compressor names ffmpeg writes, and no name at all.
      mp4(),
      mp4(entry(compressor("Lavc62.28.102 libx265"))),
      mp4(entry(compressor("Lavc62.28.102 libvpx-vp9"))),
      mp4(entry(Buffer.alloc(32))),
      // A resolution other than 72 dpi still reads; only zero does not.
      mp4(mutated(entry(), 29, 0x60)),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("refuses a visual sample entry that does not read", () => {
    const record = entry();
    for (const bytes of [
      // The six reserved bytes, pre_defined, the reserved halfword and the
      // three pre_defined words are defined as 0 (ISO/IEC 14496-12).
      mp4(mutated(record, 0, 1)),
      mp4(mutated(record, 5, 1)),
      mp4(mutated(record, 9, 1)),
      mp4(mutated(record, 11, 1)),
      mp4(mutated(record, 12, 1)),
      mp4(mutated(record, 23, 1)),
      // A zero resolution either way names no display density.
      mp4(mutated(mutated(mutated(record, 29, 0), 30, 0), 31, 0)),
      mp4(mutated(mutated(mutated(record, 33, 0), 34, 0), 35, 0)),
      // The reserved word after the resolutions is 0, frame_count is 1,
      // depth is 0x0018 and the last pre_defined is -1.
      mp4(mutated(record, 39, 1)),
      mp4(mutated(record, 41, 0)),
      mp4(mutated(record, 41, 2)),
      mp4(mutated(record, 75, 0x20)),
      mp4(mutated(record, 77, 0)),
      // compressorname is a length byte of at most 31, that many bytes of
      // text, then zero padding to 32: a longer claim and garbage in the
      // padding do not read.
      mp4(mutated(record, 42, 32)),
      mp4(mutated(record, 73, 1)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
