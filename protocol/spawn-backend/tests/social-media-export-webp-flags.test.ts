import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const u32le = (value: number) => [
  value & 0xff,
  (value >> 8) & 0xff,
  (value >> 16) & 0xff,
  (value >> 24) & 0xff,
];

function chunk(type: string, payload: number[]): number[] {
  const pad = payload.length % 2 ? [0] : [];
  return [...ascii(type), ...u32le(payload.length), ...payload, ...pad];
}

function webp(...chunks: number[][]): Uint8Array {
  const body = chunks.flat();
  return Uint8Array.from([
    ...ascii("RIFF"),
    ...u32le(body.length + 4),
    ...ascii("WEBP"),
    ...body,
  ]);
}

// 1x1 canvas; the flag byte is the only variable.
const vp8x = (flags: number) =>
  chunk("VP8X", [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
// 1x1 lossless frame; the alpha_used bit is the only variable.
const vp8l = (alpha: boolean) =>
  chunk("VP8L", [0x2f, ...u32le(alpha ? 1 << 28 : 0), 0]);
// 1x1 lossy key frame with a one-byte first partition.
const vp8 = () =>
  chunk("VP8 ", [0x30, 0, 0, 0x9d, 0x01, 0x2a, 1, 0, 1, 0, 0]);

// A minimal readable ICC profile header: 128 bytes, big-endian size first,
// "acsp" signature at offset 36.
const iccp = () => {
  const profile = new Array<number>(128).fill(0);
  profile[3] = 128;
  profile.splice(36, 4, ...ascii("acsp"));
  return chunk("ICCP", profile);
};

const ICC = 0x20;
const ALPHA = 0x10;
const EXIF = 0x08;
const XMP = 0x04;

describe("WebP extended feature flags", () => {
  it("accepts simple and consistently declared extended files", () => {
    for (const bytes of [
      webp(vp8l(false)),
      webp(vp8l(true)),
      webp(vp8x(0), vp8l(false)),
      webp(vp8x(ALPHA), chunk("ALPH", [0, 0]), vp8()),
      webp(vp8x(ALPHA), vp8l(true)),
      webp(
        vp8x(ICC | EXIF | XMP),
        iccp(),
        vp8l(false),
        chunk("EXIF", [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
        chunk("XMP ", ascii(
          '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
            '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>' +
            "</x:xmpmeta>",
        )),
      ),
      // Metadata may precede the frame (RFC 9649 section 2.7): only the
      // reconstruction and colour chunks have a mandatory order.
      webp(
        vp8x(EXIF | XMP),
        chunk("EXIF", [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
        chunk("XMP ", ascii(
          '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
            '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>' +
            "</x:xmpmeta>",
        )),
        vp8l(false),
      ),
    ])
      expect(inspectGeneratedMediaBytes(bytes)).toMatchObject({
        mime_type: "image/webp",
        width: 1,
        height: 1,
      });
  });

  it("rejects an alpha flag that no alpha data backs, and the reverse", () => {
    for (const bytes of [
      // Lossy frame, alpha declared, no ALPH chunk to decode it from.
      webp(vp8x(ALPHA), vp8()),
      // ALPH chunk the flags never declare.
      webp(vp8x(0), chunk("ALPH", [0, 0]), vp8()),
      // A lossless frame carries alpha in its bitstream, not an ALPH chunk.
      webp(vp8x(ALPHA), chunk("ALPH", [0, 0]), vp8l(true)),
      // The flag and the lossless alpha_used bit disagree, either way.
      webp(vp8x(ALPHA), vp8l(false)),
      webp(vp8x(0), vp8l(true)),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });

  it("rejects metadata flags and chunks that do not match", () => {
    for (const bytes of [
      webp(vp8x(ICC), vp8l(false)),
      webp(vp8x(0), iccp(), vp8l(false)),
      webp(vp8x(EXIF), vp8l(false)),
      webp(vp8x(0), vp8l(false), chunk("EXIF", [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
      webp(vp8x(XMP), vp8l(false)),
      webp(vp8x(0), vp8l(false), chunk("XMP ", ascii(
          '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
            '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>' +
            "</x:xmpmeta>",
        ))),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });

  it("rejects extended chunks out of order, duplicated, or undeclared", () => {
    for (const bytes of [
      // The profile and the alpha bitstream belong before the frame;
      // metadata on either side of it is accepted above.
      webp(vp8x(ICC), vp8l(false), iccp()),
      webp(vp8x(ALPHA), vp8(), chunk("ALPH", [0, 0])),
      webp(vp8x(EXIF), vp8l(false), chunk("EXIF", [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0]), chunk("EXIF", [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
      // The simple format holds the frame chunk alone.
      webp(iccp(), vp8l(false)),
      webp(vp8l(false), chunk("EXIF", [0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(SocialMediaError);
  });
});
