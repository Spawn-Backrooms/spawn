import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the fiel boxes after the avcC vary.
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

function mp4(...fieldOrder: Buffer[]): Uint8Array {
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
    ...fieldOrder.map((payload) => box("fiel", payload)),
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

const fiel = (count: number, ordering: number) => Buffer.from([count, ordering]);

describe("MP4 fiel field order", () => {
  it("accepts the fiel boxes real encoders write, and no fiel at all", () => {
    for (const bytes of [
      mp4(),
      // Progressive: one field, ordering 0 (QuickTime TN2162; the box
      // Apple mediafilesegmenter writes in its mjpg sample entries).
      mp4(fiel(1, 0)),
      // Interlaced, ordering unknown: the original QuickTime dominance
      // values are 0 unknown, 1 top field first, 2 bottom field first.
      mp4(fiel(2, 0)),
      mp4(fiel(2, 1)),
      mp4(fiel(2, 2)),
      // TN2162's stored/temporal layouts: 6 bottom first stored
      // separately, 9 and 14 the woven spatial layouts.
      mp4(fiel(2, 6)),
      mp4(fiel(2, 9)),
      mp4(fiel(2, 14)),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("refuses a fiel box that does not read", () => {
    for (const bytes of [
      // Two field-order boxes leave readers two scan descriptions.
      mp4(fiel(1, 0), fiel(2, 9)),
      // Empty, truncated, and trailing-byte payloads: the record is
      // exactly fieldCount and fieldOrdering, one byte each.
      mp4(Buffer.alloc(0)),
      mp4(Buffer.from([1])),
      mp4(Buffer.from([1, 0, 0])),
      // A field count QuickTime does not define: only 1 (progressive)
      // and 2 (interlaced) exist.
      mp4(fiel(0, 0)),
      mp4(fiel(3, 0)),
      mp4(fiel(255, 0)),
      // Progressive video has no second field to order, so TN2162
      // requires ordering 0 beside a field count of 1.
      mp4(fiel(1, 1)),
      mp4(fiel(1, 9)),
      // An ordering no QuickTime definition assigns.
      mp4(fiel(2, 3)),
      mp4(fiel(2, 7)),
      mp4(fiel(2, 15)),
      mp4(fiel(2, 255)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
