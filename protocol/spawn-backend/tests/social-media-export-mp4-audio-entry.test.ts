import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track and one audio track
// whose samples sit in one mdat. Only the audio sample entry varies.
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

// The audio sample entry ffmpeg writes (measured on libx264+AAC output,
// mono, stereo and 5.1): six reserved bytes, data_reference_index 1, two
// reserved words, the channel count, the sample size in bits, pre_defined
// and a reserved halfword (both 0), and the sample rate as 16.16 fixed
// point with a zero fraction.
const audioEntry = (channels = 2, bits = 16, rate = 44100) =>
  Buffer.concat([
    u32(0),
    u16(0, 1),
    u32(0, 0),
    u16(channels, bits, 0, 0),
    u32(rate << 16),
  ]);

function mp4(entry: Buffer = audioEntry()): Uint8Array {
  const duration = SAMPLES * SAMPLE_TICKS;
  const sizes = Array.from({ length: SAMPLES }, (_, i) => 60 + (i % 7) * 10);
  const chunks: number[] = [];
  let end = 8 + 20 + 8; // ftyp box, then the mdat header; samples start here.
  for (let i = 0; i < SAMPLES; i += CHUNK_SAMPLES) {
    chunks.push(end);
    for (let j = i; j < i + CHUNK_SAMPLES; j++) end += sizes[j];
  }
  const audioChunk = end;
  end += 4 * 20;
  const ftyp = box("ftyp", text("isom"), u32(0), text("iso2avc1mp41"));
  const mdat = box("mdat", Buffer.alloc(end - 8 - 20 - 8));
  const dinf = box("dinf", box("dref", u32(0, 1), box("url ", u32(1))));
  const movieHeader = Buffer.concat([
    u32(0, 0, 0, TIMESCALE, duration, 0x10000, 0x01000000, 0, 0),
    u32(...MATRIX),
    u32(0, 0, 0, 0, 0, 0, 3),
  ]);
  const trackHeader = (trackId: number, ticks: number, video: boolean) =>
    Buffer.concat([
      u32(3 /* enabled, in movie */, 0, 0, trackId, 0, ticks),
      u32(0, 0, 0, video ? 0 : 0x01000000),
      u32(...MATRIX),
      u32(video ? WIDTH << 16 : 0, video ? HEIGHT << 16 : 0),
    ]);
  const header = (type: string, name: string) =>
    box(
      "hdlr",
      u32(0, 0),
      text(type),
      u32(0, 0, 0),
      text(name),
      Buffer.from([0]),
    );
  const video = box(
    "trak",
    box("tkhd", trackHeader(1, duration, true)),
    box(
      "mdia",
      box("mdhd", u32(0, 0, 0, TIMESCALE, duration), u16(0x55c4, 0)),
      header("vide", "VideoHandler"),
      box(
        "minf",
        dinf,
        box(
          "stbl",
          box(
            "stsd",
            u32(0, 1),
            box(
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
            ),
          ),
          box("stts", u32(0, 1, SAMPLES, SAMPLE_TICKS)),
          box("stsz", u32(0, 0, SAMPLES), u32(...sizes)),
          box("stsc", u32(0, 1, 1, CHUNK_SAMPLES, 1)),
          box("stco", u32(0, chunks.length), u32(...chunks)),
        ),
      ),
    ),
  );
  const audio = box(
    "trak",
    box("tkhd", trackHeader(2, 93, false)),
    box(
      "mdia",
      box("mdhd", u32(0, 0, 0, 44100, 4096), u16(0x15c7, 0)),
      header("soun", "SoundHandler"),
      box(
        "minf",
        dinf,
        box(
          "stbl",
          box("stsd", u32(0, 1), box("mp4a", entry)),
          box("stts", u32(0, 1, 4, 1024)),
          box("stsz", u32(0, 0, 4), u32(20, 20, 20, 20)),
          box("stsc", u32(0, 1, 1, 4, 1)),
          box("stco", u32(0, 1), u32(audioChunk)),
        ),
      ),
    ),
  );
  return new Uint8Array(
    Buffer.concat([
      ftyp,
      mdat,
      box("moov", box("mvhd", movieHeader), video, audio),
    ]),
  );
}

const mutated = (entry: Buffer, at: number, value: number) => {
  const bytes = Buffer.from(entry);
  bytes[at] = value;
  return bytes;
};
const halfword = (entry: Buffer, at: number, value: number) => {
  const bytes = Buffer.from(entry);
  bytes.writeUInt16BE(value, at);
  return bytes;
};

describe("MP4 audio sample entry", () => {
  it("accepts the audio entries real encoders write", () => {
    for (const bytes of [
      mp4(),
      // Mono and 5.1 channel counts, and a 24-bit sample size.
      mp4(audioEntry(1)),
      mp4(audioEntry(6)),
      mp4(audioEntry(2, 24)),
      // The entry's rate field is the entry's own: the main suite
      // already accepts it differing from the media timescale, whose
      // rate the AudioSpecificConfig carries for AAC.
      mp4(audioEntry(2, 16, 22050)),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "video/mp4",
        width: WIDTH,
        height: HEIGHT,
        duration_seconds: 2,
      });
  });

  it("refuses an audio sample entry that does not read", () => {
    const entry = audioEntry();
    for (const bytes of [
      // The record is 28 bytes: a shorter entry names no channels,
      // sample size or rate at all.
      mp4(entry.subarray(0, 20)),
      // The six reserved bytes and the two reserved words are 0
      // (ISO/IEC 14496-12 AudioSampleEntry).
      mp4(mutated(entry, 0, 1)),
      mp4(mutated(entry, 5, 1)),
      mp4(mutated(entry, 8, 1)),
      mp4(mutated(entry, 15, 1)),
      // A track with no channels or no bits per sample has no audio
      // to measure.
      mp4(halfword(entry, 16, 0)),
      mp4(halfword(entry, 18, 0)),
      // pre_defined and the reserved halfword are 0.
      mp4(halfword(entry, 20, 1)),
      mp4(halfword(entry, 22, 1)),
      // The sample rate is 16.16 fixed point: zero, or a fraction of
      // a hertz, is no rate an encoder writes.
      mp4(audioEntry(2, 16, 0)),
      mp4(mutated(entry, 27, 1)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
