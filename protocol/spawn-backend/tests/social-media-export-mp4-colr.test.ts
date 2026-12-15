import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the colr boxes after the avcC vary.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v libx264` (SPS/PPS only; never decoded here),
// and the colr payloads ffmpeg writes beside it: nclx BT.709 limited range
// for yuv420p, and nclx BT.2020 PQ full range for 10-bit HEVC.
const AVC_C = Buffer.from(
  "0164000dffe100176764000dacb20283f60220000003002000000781e2854901000668ebc3cb22c0fdf8f800",
  "hex",
);
const COLR_709 = Buffer.from("6e636c7800010001000100", "hex");
const COLR_2020_PQ = Buffer.from("6e636c7800090010000980", "hex");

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

function mp4(...colour: Buffer[]): Uint8Array {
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
    box("avcC", AVC_C),
    ...colour.map((payload) => box("colr", payload)),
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
  const bytes = Buffer.from(COLR_709);
  bytes[at] = value;
  return bytes;
};
// A minimal ICC profile header: its size word covers the whole profile and
// the "acsp" signature sits at offset 36, as in the WebP/JPEG ICC checks.
const iccProfile = (type: string) => {
  const profile = Buffer.alloc(128);
  profile.writeUInt32BE(128, 0);
  profile.write("acsp", 36, "latin1");
  return Buffer.concat([text(type), profile]);
};

describe("MP4 colr colour information", () => {
  it("accepts the colr boxes real encoders write, and no colr at all", () => {
    for (const bytes of [
      mp4(),
      mp4(COLR_709),
      mp4(COLR_2020_PQ),
      // QuickTime's nclc carries the same three code points with no
      // full-range byte.
      mp4(Buffer.concat([text("nclc"), COLR_709.subarray(4, 10)])),
      mp4(iccProfile("rICC")),
      mp4(iccProfile("prof")),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("refuses a colr box that does not read", () => {
    const badProfile = iccProfile("prof");
    badProfile.writeUInt32BE(64, 0);
    const unsignedProfile = iccProfile("rICC");
    unsignedProfile.write("xxxx", 40, "latin1");
    for (const bytes of [
      // Two colour boxes leave readers two colour descriptions.
      mp4(COLR_709, COLR_2020_PQ),
      // Empty, truncated, and trailing-byte nclx payloads: the record is
      // exactly colour_type, three code points, and the range byte.
      mp4(Buffer.alloc(0)),
      mp4(COLR_709.subarray(0, 10)),
      mp4(COLR_709.subarray(0, 4)),
      mp4(Buffer.concat([COLR_709, Buffer.from([0])])),
      // The range byte's low seven bits are reserved and must be zero.
      mp4(mutated(10, 0x01)),
      mp4(mutated(10, 0xff)),
      // A colour_type ISO/IEC 14496-12 does not define.
      mp4(Buffer.concat([text("junk"), COLR_709.subarray(4)])),
      // nclc with a range byte it does not carry.
      mp4(Buffer.concat([text("nclc"), COLR_709.subarray(4)])),
      // ICC colour types whose profile is truncated, mis-sized, or
      // carries no acsp signature.
      mp4(text("prof")),
      mp4(iccProfile("prof").subarray(0, 60)),
      mp4(badProfile),
      mp4(unsignedProfile),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
