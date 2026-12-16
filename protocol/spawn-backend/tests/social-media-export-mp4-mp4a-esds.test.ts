import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track and one audio track
// whose samples sit in one mdat. The audio edit starts at media time 0, so
// it is not an AAC priming trim and nothing else reads the sample entry's
// configuration. Only that entry varies.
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
// An AAC-LC, 44.1 kHz stereo `esds` in one-byte descriptor sizes, as in the
// main suite and as Android's muxer writes it, SLConfigDescriptor nested
// inside the DecoderConfigDescriptor: byte 11 is the objectTypeIndication,
// byte 12 the stream type, bytes 26-27 the AudioSpecificConfig.
const ESDS_AAC = Buffer.from(
  "000000000319000000041440150000000001f4000001f40005021210060102",
  "hex",
);
// The `esds` ffmpeg writes for the same stream, four-group descriptor sizes
// and the SLConfigDescriptor beside the DecoderConfigDescriptor.
const ESDS_AAC_FFMPEG = Buffer.from(
  "000000000380808025000100048080801740150000000001f400000008c30580808005121056e500068080800102",
  "hex",
);
// The whole `esds` payload ffmpeg writes for MP3 audio in MP4 (measured on
// `ffmpeg -c:a libmp3lame` output): object type 0x6b, audio stream type, no
// DecoderSpecificInfo, then an SLConfigDescriptor.
const ESDS_MP3 = Buffer.from(
  "00000000038080801b000100048080800d6b150000000000fed50000fed5068080800102",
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

function mp4(entryType: string, description?: Buffer): Uint8Array {
  const duration = SAMPLES * SAMPLE_TICKS;
  const sizes = Array.from({ length: SAMPLES }, (_, i) => 60 + (i % 7) * 10);
  const chunks: number[] = [];
  let end = 8 + 20 + 8; // ftyp box, then the mdat header; samples start here.
  for (let i = 0; i < SAMPLES; i += CHUNK_SAMPLES) {
    chunks.push(end);
    for (let j = i; j < i + CHUNK_SAMPLES; j++) end += sizes[j];
  }
  const audioChunk = end;
  const audioSamples = 87; // 86 AAC frames of 1024 ticks plus a 136-tick tail.
  end += audioSamples * 40;
  const ftyp = box("ftyp", text("isom"), u32(0), text("iso2avc1mp41"));
  const mdat = box("mdat", Buffer.alloc(end - 8 - 20 - 8));
  const dinf = box("dinf", box("dref", u32(0, 1), box("url ", u32(1))));
  const movieHeader = Buffer.concat([
    u32(0, 0, 0, TIMESCALE, duration, 0x10000, 0x01000000, 0, 0),
    u32(...MATRIX),
    u32(0, 0, 0, 0, 0, 0, 3),
  ]);
  const trackHeader = (trackId: number, video: boolean) =>
    Buffer.concat([
      u32(3 /* enabled, in movie */, 0, 0, trackId, 0, duration),
      u32(0, 0, 0, video ? 0 : 0x01000000),
      u32(...MATRIX),
      u32(video ? WIDTH << 16 : 0, video ? HEIGHT << 16 : 0),
    ]);
  const header = (type: string, name: string) =>
    box(type, u32(0, 0), text(name), u32(0, 0, 0), Buffer.from([0]));
  const videoTrak = box(
    "trak",
    box("tkhd", trackHeader(1, true)),
    box(
      "mdia",
      box("mdhd", u32(0, 0, 0, TIMESCALE, duration), u16(0x55c4, 0)),
      header("hdlr", "vide"),
      box(
        "minf",
        box("vmhd", u32(1), u16(0, 0, 0, 0)),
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
  const audioEntry = Buffer.concat([
    u32(0),
    u16(0, 1),
    u32(0, 0),
    u16(2, 16, 0, 0),
    u32(44100 << 16),
    ...(description ? [description] : []),
  ]);
  const audioTrak = box(
    "trak",
    box("tkhd", trackHeader(2, false)),
    box("edts", box("elst", u32(0, 1, duration, 0, 0x10000))),
    box(
      "mdia",
      box("mdhd", u32(0, 0, 0, 44100, 88200), u16(0x55c4, 0)),
      header("hdlr", "soun"),
      box(
        "minf",
        box("smhd", u32(0), u16(0, 0)),
        dinf,
        box(
          "stbl",
          box("stsd", u32(0, 1), box(entryType, audioEntry)),
          box("stts", u32(0, 2, 86, 1024, 1, 136)),
          box("stsz", u32(0, 0, audioSamples), u32(...Array(audioSamples).fill(40))),
          box("stsc", u32(0, 1, 1, audioSamples, 1)),
          box("stco", u32(0, 1, audioChunk)),
        ),
      ),
    ),
  );
  return new Uint8Array(
    Buffer.concat([ftyp, mdat, box("moov", box("mvhd", movieHeader), videoTrak, audioTrak)]),
  );
}

const MEASURED = { mime_type: "video/mp4", width: WIDTH, height: HEIGHT, duration_seconds: 2 };

function mutated(at: number, value: number): Buffer {
  const copy = Buffer.from(ESDS_AAC);
  copy[at] = value;
  return box("esds", copy);
}

function refusal(bytes: Uint8Array): void {
  try {
    inspectGeneratedMediaBytes(bytes);
    expect.unreachable("Expected SocialMediaError(SOCIAL_MEDIA_INVALID, 422)");
  } catch (error) {
    expect(error).toBeInstanceOf(SocialMediaError);
    expect((error as SocialMediaError).code).toBe("SOCIAL_MEDIA_INVALID");
    expect((error as SocialMediaError).status).toBe(422);
  }
}

describe("MP4 mp4a esds measurement", () => {
  it("measures an mp4a entry whose esds describes AAC-LC", () => {
    expect(inspectGeneratedMediaBytes(mp4("mp4a", box("esds", ESDS_AAC)))).toEqual(MEASURED);
  });

  it("measures an mp4a entry whose esds ffmpeg wrote for AAC-LC", () => {
    expect(
      inspectGeneratedMediaBytes(mp4("mp4a", box("esds", ESDS_AAC_FFMPEG))),
    ).toEqual(MEASURED);
  });

  it("measures an mp4a entry whose esds describes MP3", () => {
    expect(inspectGeneratedMediaBytes(mp4("mp4a", box("esds", ESDS_MP3)))).toEqual(MEASURED);
  });

  it("measures an mp4a entry carrying other boxes beside its esds", () => {
    const description = Buffer.concat([
      box("btrt", u32(0, 128000, 128000)),
      box("esds", ESDS_AAC),
    ]);
    expect(inspectGeneratedMediaBytes(mp4("mp4a", description))).toEqual(MEASURED);
  });

  it("still measures a non-mp4a audio entry by its own configuration", () => {
    expect(
      inspectGeneratedMediaBytes(mp4("Opus", box("dOps", Buffer.alloc(11)))),
    ).toEqual(MEASURED);
  });

  it("refuses an mp4a entry with no esds at all", () => {
    refusal(mp4("mp4a"));
  });

  it("refuses an mp4a entry with two esds boxes", () => {
    refusal(
      mp4("mp4a", Buffer.concat([box("esds", ESDS_AAC), box("esds", ESDS_AAC)])),
    );
  });

  it("refuses an esds that is only a full-box header", () => {
    refusal(mp4("mp4a", box("esds", u32(0))));
  });

  it("refuses an esds with a nonzero version or flags", () => {
    refusal(mp4("mp4a", mutated(0, 1)));
    refusal(mp4("mp4a", mutated(3, 1)));
  });

  it("refuses an esds whose ES_Descriptor does not tile the box", () => {
    refusal(mp4("mp4a", box("esds", Buffer.concat([ESDS_AAC, Buffer.from([0])]))));
    refusal(mp4("mp4a", box("esds", ESDS_AAC.subarray(0, ESDS_AAC.length - 1))));
  });

  it("refuses an esds whose stream is reached by URL", () => {
    refusal(mp4("mp4a", mutated(8, 0x40)));
  });

  it("refuses an esds describing a visual stream", () => {
    refusal(mp4("mp4a", mutated(11, 0x20)));
    refusal(mp4("mp4a", mutated(12, (4 << 2) | 1)));
  });

  it("refuses an MPEG-4 Audio esds with no AudioSpecificConfig", () => {
    // Drop the DecoderSpecificInfo and shrink both enclosing descriptors.
    const copy = Buffer.from(ESDS_AAC);
    copy[5] -= 4;
    copy[10] -= 4;
    refusal(
      mp4(
        "mp4a",
        box("esds", Buffer.concat([copy.subarray(0, 24), copy.subarray(28)])),
      ),
    );
  });

  it("refuses an AudioSpecificConfig with a reserved sampling index", () => {
    // Audio object type 2 with sampling index 13, then channel config 2.
    const copy = Buffer.from(ESDS_AAC);
    copy[26] = (2 << 3) | (13 >> 1);
    copy[27] = ((13 & 1) << 7) | (2 << 3);
    refusal(mp4("mp4a", box("esds", copy)));
  });

  it("refuses trailing bytes after the decoder and sync descriptors", () => {
    const copy = Buffer.from(ESDS_AAC);
    copy[5] += 2;
    refusal(
      mp4("mp4a", box("esds", Buffer.concat([copy, Buffer.from([0x06, 0])]))),
    );
  });
});
