import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the vpcC payload varies.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v libvpx-vp9` (yuv420p): FullBox version 1,
// profile 0, level 10, 8-bit 4:2:0, unspecified colour, and the
// codecInitializationDataSize VP9 requires to be 0.
const VPC_C = Buffer.from("01000000000a820202020000", "hex");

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

function mp4(vpcC: Buffer): Uint8Array {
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
    "vp09",
    u32(0),
    u16(0, 1),
    u16(0, 0),
    u32(0, 0, 0),
    u16(WIDTH, HEIGHT),
    u32(0x480000, 0x480000, 0),
    u16(1),
    Buffer.alloc(32),
    u16(0x18, 0xffff),
    box("vpcC", vpcC),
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
  const bytes = Buffer.from(VPC_C);
  bytes[at] = value;
  return bytes;
};
// The same record with several bytes replaced at once.
const patched = (patch: Record<number, number>) => {
  const bytes = Buffer.from(VPC_C);
  for (const [at, value] of Object.entries(patch)) bytes[Number(at)] = value;
  return bytes;
};

describe("MP4 vpcC decoder configuration", () => {
  it("accepts the vpcC records ffmpeg writes for each VP9 profile", () => {
    for (const vpcC of [
      VPC_C,
      // Profile 1, 8-bit 4:4:4 full-range RGB (gbrp): matrix 0.
      Buffer.from("01000000010a870202000000", "hex"),
      // Profile 2, 10-bit 4:2:0 (yuv420p10le).
      Buffer.from("01000000020aa20202020000", "hex"),
      // Profile 3, 10-bit 4:2:2 (yuv422p10le).
      Buffer.from("01000000030aa40202020000", "hex"),
      // Level 0 is the spec's undefined level, not a corrupt one.
      mutated(5, 0),
    ])
      expect(inspectGeneratedMediaBytes(mp4(vpcC))).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("refuses a vpcC whose record does not read", () => {
    for (const bytes of [
      // Shorter than the twelve-byte record, and a trailing byte the
      // zero initialization-data size does not account for.
      mp4(VPC_C.subarray(0, 11)),
      mp4(VPC_C.subarray(0, 4)),
      mp4(Buffer.concat([VPC_C, Buffer.from([0])])),
      // Deprecated version 0, and nonzero FullBox flags.
      mp4(mutated(0, 0)),
      mp4(mutated(3, 1)),
      // A profile VP9 does not define, and levels outside the table.
      mp4(mutated(4, 4)),
      mp4(mutated(5, 12)),
      mp4(mutated(5, 63)),
      // A bit depth VP9 does not define, and depths the profile forbids:
      // profile 0 is 8-bit only, profile 2 is 10/12-bit only.
      mp4(mutated(6, 0x92)),
      mp4(mutated(6, 0xa2)),
      mp4(patched({ 4: 2, 6: 0x82 })),
      // Reserved chroma subsampling, and subsampling the profile forbids:
      // profile 0 is 4:2:0 only, profile 1 has no 4:2:0.
      mp4(mutated(6, 0x88)),
      mp4(mutated(6, 0x84)),
      mp4(mutated(4, 1)),
      // RGB matrix coefficients require 4:4:4.
      mp4(patched({ 4: 1, 6: 0x84, 9: 0 })),
      // codecInitializationDataSize must be 0 for VP9.
      mp4(mutated(11, 1)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
