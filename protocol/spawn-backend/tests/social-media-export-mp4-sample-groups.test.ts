import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

// The smallest progressive MP4 the inspector measures, as in the main
// social-media-export suite: one enabled video track and one audio track
// whose samples sit in one mdat. Only the sample-group boxes (`sgpd` /
// `sbgp`) in each track's sample table vary. ffmpeg writes a `roll` group
// pair into every AAC and Opus audio track it muxes, so the controls below
// carry those records byte for byte.
const TIMESCALE = 1000;
const SAMPLES = 40;
const SAMPLE_TICKS = 50;
const CHUNK_SAMPLES = 4;
const AUDIO_SAMPLES = 87; // 86 AAC frames of 1024 ticks plus a 136-tick tail.
const WIDTH = 320;
const HEIGHT = 240;
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
// Recorded from `ffmpeg -c:v libx264` (SPS/PPS only; never decoded here).
const AVC_C = Buffer.from(
  "0164000dffe100176764000dacb20283f60220000003002000000781e2854901000668ebc3cb22c0fdf8f800",
  "hex",
);
// An AAC-LC, 44.1 kHz stereo `esds`, as in the main suite.
const ESDS_AAC = Buffer.from(
  "000000000319000000041440150000000001f4000001f40005021210060102",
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

// A version 1 SampleGroupDescriptionBox: grouping type, the length every
// entry shares (0 when each entry carries its own), then the entries.
function sgpd(
  groupingType: string,
  defaultLength: number,
  entries: Buffer[],
  version = 1,
  defaultIndex?: number,
): Buffer {
  return box(
    "sgpd",
    u32(version << 24),
    text(groupingType),
    u32(defaultLength),
    ...(version === 2 ? [u32(defaultIndex ?? 0)] : []),
    u32(entries.length),
    ...entries,
  );
}
// A version 0 SampleToGroupBox: grouping type, then one
// (sample_count, group_description_index) pair per run of samples.
function sbgp(
  groupingType: string,
  runs: [number, number][],
  version = 0,
): Buffer {
  return box(
    "sbgp",
    u32(version << 24),
    text(groupingType),
    ...(version === 1 ? [u32(0)] : []),
    u32(runs.length),
    ...runs.flatMap(([count, index]) => [u32(count, index)]),
  );
}
// The `roll` description ffmpeg writes for AAC: one entry, a roll distance
// of -1 sample. For Opus the distance is -4.
const ROLL_AAC = sgpd("roll", 2, [u16(0xffff)]);
const ROLL_OPUS = sgpd("roll", 2, [u16(0xfffc)]);

function mp4(audioGroups: Buffer[] = [], videoGroups: Buffer[] = []): Uint8Array {
  const duration = SAMPLES * SAMPLE_TICKS;
  const sizes = Array.from({ length: SAMPLES }, (_, i) => 60 + (i % 7) * 10);
  const chunks: number[] = [];
  let end = 8 + 20 + 8; // ftyp box, then the mdat header; samples start here.
  for (let i = 0; i < SAMPLES; i += CHUNK_SAMPLES) {
    chunks.push(end);
    for (let j = i; j < i + CHUNK_SAMPLES; j++) end += sizes[j];
  }
  const audioChunk = end;
  end += AUDIO_SAMPLES * 40;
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
          ...videoGroups,
        ),
      ),
    ),
  );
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
          box(
            "stsd",
            u32(0, 1),
            box(
              "mp4a",
              u32(0),
              u16(0, 1),
              u32(0, 0),
              u16(2, 16, 0, 0),
              u32(44100 << 16),
              box("esds", ESDS_AAC),
            ),
          ),
          box("stts", u32(0, 2, 86, 1024, 1, 136)),
          box("stsz", u32(0, 0, AUDIO_SAMPLES), u32(...Array(AUDIO_SAMPLES).fill(40))),
          box("stsc", u32(0, 1, 1, AUDIO_SAMPLES, 1)),
          box("stco", u32(0, 1, audioChunk)),
          ...audioGroups,
        ),
      ),
    ),
  );
  return new Uint8Array(
    Buffer.concat([ftyp, mdat, box("moov", box("mvhd", movieHeader), videoTrak, audioTrak)]),
  );
}

const MEASURED = { mime_type: "video/mp4", width: WIDTH, height: HEIGHT, duration_seconds: 2 };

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

describe("MP4 sample group measurement", () => {
  it("measures a track with no sample groups", () => {
    expect(inspectGeneratedMediaBytes(mp4())).toEqual(MEASURED);
  });

  it("measures the roll group pair ffmpeg writes for AAC", () => {
    expect(
      inspectGeneratedMediaBytes(mp4([ROLL_AAC, sbgp("roll", [[AUDIO_SAMPLES, 1]])])),
    ).toEqual(MEASURED);
  });

  it("measures the roll group pair ffmpeg writes for Opus", () => {
    // The first four samples sit in no group; the rest roll back four.
    expect(
      inspectGeneratedMediaBytes(
        mp4([ROLL_OPUS, sbgp("roll", [[4, 0], [AUDIO_SAMPLES - 4, 1]])]),
      ),
    ).toEqual(MEASURED);
  });

  it("measures version 2 descriptions and a version 1 sample-to-group box", () => {
    expect(
      inspectGeneratedMediaBytes(
        mp4([
          sgpd("roll", 2, [u16(0xffff)], 2, 1),
          sbgp("roll", [[AUDIO_SAMPLES, 1]], 1),
        ]),
      ),
    ).toEqual(MEASURED);
  });

  it("measures an unknown grouping type with per-entry lengths", () => {
    expect(
      inspectGeneratedMediaBytes(
        mp4([
          sgpd("zzzz", 0, [
            Buffer.concat([u32(3), Buffer.from([1, 2, 3])]),
            Buffer.concat([u32(1), Buffer.from([4])]),
          ]),
          sbgp("zzzz", [[40, 2], [AUDIO_SAMPLES - 40, 0]]),
        ]),
      ),
    ).toEqual(MEASURED);
  });

  it("measures sample groups in the video track too", () => {
    expect(
      inspectGeneratedMediaBytes(
        mp4([], [ROLL_AAC, sbgp("roll", [[SAMPLES, 1]])]),
      ),
    ).toEqual(MEASURED);
  });

  it("refuses a sample-to-group box whose runs do not cover the track", () => {
    refusal(mp4([ROLL_AAC, sbgp("roll", [[AUDIO_SAMPLES - 1, 1]])]));
    refusal(mp4([ROLL_AAC, sbgp("roll", [[AUDIO_SAMPLES + 1, 1]])]));
    refusal(mp4([ROLL_AAC, sbgp("roll", [[0, 1], [AUDIO_SAMPLES, 1]])]));
    refusal(mp4([ROLL_AAC, sbgp("roll", [])]));
  });

  it("refuses a run naming a description that does not exist", () => {
    refusal(mp4([ROLL_AAC, sbgp("roll", [[AUDIO_SAMPLES, 2]])]));
    refusal(mp4([sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    // Descriptions for one grouping type do not cover another.
    refusal(mp4([ROLL_AAC, sbgp("prol", [[AUDIO_SAMPLES, 1]])]));
  });

  it("refuses two group boxes of one grouping type in a track", () => {
    refusal(mp4([ROLL_AAC, ROLL_OPUS, sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    refusal(
      mp4([
        ROLL_AAC,
        sbgp("roll", [[AUDIO_SAMPLES, 1]]),
        sbgp("roll", [[AUDIO_SAMPLES, 1]]),
      ]),
    );
  });

  it("refuses group descriptions that do not tile their box", () => {
    // One entry claimed, two written; two claimed, one written; a trailing
    // byte; an entry cut short of the shared length.
    refusal(
      mp4([
        box("sgpd", u32(0x01000000), text("roll"), u32(2, 1), u16(0xffff), u16(0xfffe)),
        sbgp("roll", [[AUDIO_SAMPLES, 1]]),
      ]),
    );
    const twoClaimed = Buffer.from(ROLL_AAC);
    twoClaimed[twoClaimed.length - 5] = 2; // entry_count, last byte before the entry
    refusal(mp4([twoClaimed, sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    refusal(
      mp4([
        box("sgpd", u32(0x01000000), text("roll"), u32(2, 1), u16(0xffff), Buffer.from([0])),
        sbgp("roll", [[AUDIO_SAMPLES, 1]]),
      ]),
    );
    refusal(
      mp4([
        box("sgpd", u32(0x01000000), text("roll"), u32(2, 1), Buffer.from([0xff])),
        sbgp("roll", [[AUDIO_SAMPLES, 1]]),
      ]),
    );
    // A per-entry length of zero, and one running past the box.
    refusal(mp4([sgpd("zzzz", 0, [u32(0)]), sbgp("zzzz", [[AUDIO_SAMPLES, 1]])]));
    refusal(mp4([sgpd("zzzz", 0, [u32(9), Buffer.from([1])]), sbgp("zzzz", [[AUDIO_SAMPLES, 1]])]));
  });

  it("refuses a sample-to-group box that does not tile its entries", () => {
    const trailing = box(
      "sbgp",
      u32(0),
      text("roll"),
      u32(1, AUDIO_SAMPLES, 1),
      Buffer.from([0]),
    );
    refusal(mp4([ROLL_AAC, trailing]));
    const short = box("sbgp", u32(0), text("roll"), u32(2, AUDIO_SAMPLES, 1));
    refusal(mp4([ROLL_AAC, short]));
  });

  it("refuses group boxes with an undefined version or nonzero flags", () => {
    refusal(mp4([sgpd("roll", 2, [u16(0xffff)], 0), sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    refusal(mp4([sgpd("roll", 2, [u16(0xffff)], 3), sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    const flagged = Buffer.from(ROLL_AAC);
    flagged[11] = 1; // last flags byte of the full-box header
    refusal(mp4([flagged, sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    refusal(mp4([ROLL_AAC, sbgp("roll", [[AUDIO_SAMPLES, 1]], 2)]));
    const flaggedSbgp = Buffer.from(sbgp("roll", [[AUDIO_SAMPLES, 1]]));
    flaggedSbgp[11] = 1;
    refusal(mp4([ROLL_AAC, flaggedSbgp]));
  });

  it("refuses a roll description that is not a nonzero distance", () => {
    refusal(mp4([sgpd("roll", 3, [Buffer.from([0xff, 0xff, 0])]), sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    refusal(mp4([sgpd("roll", 2, [u16(0)]), sbgp("roll", [[AUDIO_SAMPLES, 1]])]));
    refusal(mp4([sgpd("prol", 2, [u16(0)]), sbgp("prol", [[AUDIO_SAMPLES, 1]])]));
  });

  it("refuses a version 2 default description past the entries", () => {
    refusal(
      mp4([
        sgpd("roll", 2, [u16(0xffff)], 2, 2),
        sbgp("roll", [[AUDIO_SAMPLES, 1]]),
      ]),
    );
  });
});
