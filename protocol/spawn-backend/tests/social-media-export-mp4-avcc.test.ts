import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the avcC payload varies between cases.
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

function mp4(avcC: Buffer): Uint8Array {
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
  const avc1 = box(
    "avc1",
    u32(0),
    u16(0, 1),
    u16(0, 0),
    u32(0, 0, 0),
    u16(WIDTH, HEIGHT),
    u32(0x480000, 0x480000, 0),
    u16(1),
    Buffer.alloc(32),
    u16(0x18, 0xffff),
    box("avcC", avcC),
  );
  const stbl = box(
    "stbl",
    box("stsd", u32(0, 1), avc1),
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
  const bytes = Buffer.from(AVC_C);
  bytes[at] = value;
  return bytes;
};

describe("MP4 avcC decoder configuration", () => {
  it("accepts the avcC ffmpeg writes", () => {
    expect(inspectGeneratedMediaBytes(mp4(AVC_C))).toMatchObject({
      mime_type: "video/mp4",
      width: WIDTH,
      height: HEIGHT,
      duration_seconds: 2,
    });
  });

  it("refuses an avcC whose parameter sets do not tile the box", () => {
    for (const bytes of [
      // Version byte alone, with no parameter sets behind it.
      mp4(Buffer.from([1, 0x64, 0, 0x0d, 0xff, 0xe1, 0])),
      // The SPS count names a second SPS the box does not carry.
      mp4(mutated(5, 0xe2)),
      // The SPS length runs past the end of the box.
      mp4(mutated(7, 0xff)),
      // An SPS of length zero.
      mp4(Buffer.concat([AVC_C.subarray(0, 6), u16(0), AVC_C.subarray(8)])),
      // No PPS after the SPS.
      mp4(AVC_C.subarray(0, 31)),
      // A PPS count of zero.
      mp4(mutated(31, 0)),
      // The PPS length runs past the end of the box.
      mp4(mutated(33, 0xff)),
      // Reserved bits of the length-size and SPS-count bytes cleared.
      mp4(mutated(4, 0x03)),
      mp4(mutated(5, 0x01)),
      // lengthSizeMinusOne of 2, the reserved 3-byte NAL length prefix.
      mp4(mutated(4, 0xfe)),
      // The SPS is not an SPS NAL unit (type 7), the PPS not type 8.
      mp4(mutated(8, 0x68)),
      mp4(mutated(34, 0x67)),
      // The profile bytes disagree with the SPS they summarize.
      mp4(mutated(1, 0x42)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
