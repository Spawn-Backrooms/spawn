import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track whose samples sit in
// one mdat. Only the esds payload of the mp4v entry varies.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v mpeg4` and `ffmpeg -c:v libxvid` at
// 320x240: the whole esds payload, full-box header included. Both carry
// an ES_Descriptor holding a DecoderConfigDescriptor (object type 0x20,
// MPEG-4 Visual) whose DecoderSpecificInfo opens with the visual object
// sequence start code, then an SLConfigDescriptor.
const ESDS_MPEG4 = Buffer.from(
  "00000000038080804f0001000480808041201100000000030d40000244e00" +
    "58080802f000001b001000001b58913000001000000012000c48d8800550a041e1443" +
    "000001b24c61766336322e32382e313032068080800102",
  "hex",
);
const ESDS_XVID = Buffer.from(
  "00000000038080804b000100048080803d201100000000030d400001a7900" +
    "58080802b000001b003000001b509000001000000012000bc0406c4002b185020f0a31f" +
    "000001b25876694430303639068080800102",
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

function mp4(esds: Buffer): Uint8Array {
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
    "mp4v",
    u32(0),
    u16(0, 1),
    u16(0, 0),
    u32(0, 0, 0),
    u16(WIDTH, HEIGHT),
    u32(0x480000, 0x480000, 0),
    u16(1),
    Buffer.alloc(32),
    u16(0x18, 0xffff),
    box("esds", esds),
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
  const bytes = Buffer.from(ESDS_MPEG4);
  bytes[at] = value;
  return bytes;
};

describe("MP4 mp4v esds decoder configuration", () => {
  it("accepts the esds ffmpeg and libxvid write", () => {
    for (const esds of [ESDS_MPEG4, ESDS_XVID])
      expect(inspectGeneratedMediaBytes(mp4(esds))).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("refuses an esds that does not describe an MPEG-4 Visual stream", () => {
    for (const bytes of [
      // Four garbage bytes: presence alone used to be enough.
      mp4(Buffer.from([1, 2, 3, 4])),
      // A full-box version/flags word that is not zero.
      mp4(mutated(0, 1)),
      // Not an ES_Descriptor, and an ES_Descriptor size that overruns
      // the box, and trailing bytes after it.
      mp4(mutated(4, 0x04)),
      mp4(mutated(8, 0x7f)),
      mp4(Buffer.concat([ESDS_MPEG4, Buffer.from([0])])),
      // The URL flag, whose string has no set length.
      mp4(mutated(11, 0x40)),
      // Not a DecoderConfigDescriptor, and one whose size overruns the
      // ES_Descriptor.
      mp4(mutated(12, 0x05)),
      mp4(mutated(16, 0x7f)),
      // Object type 0x40 is MPEG-4 Audio, not Visual; stream type 5 is
      // audio, not the visual stream type 4.
      mp4(mutated(17, 0x40)),
      mp4(mutated(18, 0x15)),
      // Not a DecoderSpecificInfo, and one whose size overruns the
      // DecoderConfigDescriptor.
      mp4(mutated(30, 0x06)),
      mp4(mutated(34, 0x7f)),
      // DecoderSpecificInfo that does not open with the visual object
      // sequence start code 00 00 01 b0.
      mp4(mutated(35, 0xff)),
      mp4(mutated(38, 0xb1)),
      // Trailing bytes where only an SLConfigDescriptor may follow the
      // DecoderConfigDescriptor.
      mp4(mutated(82, 0x07)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
