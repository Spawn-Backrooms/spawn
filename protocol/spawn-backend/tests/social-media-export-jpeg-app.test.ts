import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const segment = (marker: number, payload: number[]) => [
  0xff,
  marker,
  (payload.length + 2) >> 8,
  (payload.length + 2) & 0xff,
  ...payload,
];
// 1x1 baseline frame and a one-component scan, as in the SOS suite.
const sof = segment(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]);
const sos = segment(0xda, [1, 1, 0, 0, 63, 0]);
const jpeg = (...segments: number[][]) =>
  Uint8Array.from([
    0xff, 0xd8, ...segments.flat(), ...sof, ...sos, 0, 0xff, 0xd9,
  ]);

// JFIF 1.1, unitless densities 1x1, no thumbnail.
const jfif = (overrides: Record<number, number> = {}, extra: number[] = []) => {
  const payload = [
    ...ascii("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0, ...extra,
  ];
  for (const [at, value] of Object.entries(overrides))
    payload[Number(at)] = value;
  return segment(0xe0, payload);
};
const icc = (sequence: number, count: number, data: number[]) =>
  segment(0xe2, [...ascii("ICC_PROFILE\0"), sequence, count, ...data]);
// A readable 128-byte ICC profile header: size word, then "acsp" at 36.
const profile = (() => {
  const bytes = new Array(128).fill(0);
  bytes[3] = 128;
  bytes.splice(36, 4, ...ascii("acsp"));
  return bytes;
})();
// Adobe APP14: version 100, both flags zero, one transform byte.
const adobe = (transform: number, extra: number[] = []) =>
  segment(0xee, [...ascii("Adobe"), 0, 100, 0, 0, 0, 0, transform, ...extra]);

describe("JPEG JFIF APP0 and ICC APP2 segments", () => {
  it("accepts a well-formed JFIF header, JFXX extension and ICC profile", () => {
    const jfxx = segment(0xe0, [
      ...ascii("JFXX\0"), 0x13, 1, 1, 10, 20, 30,
    ]);
    expect(
      inspectGeneratedMediaBytes(
        jpeg(
          jfif(),
          jfxx,
          icc(1, 2, profile.slice(0, 64)),
          icc(2, 2, profile.slice(64)),
        ),
      ),
    ).toMatchObject({ mime_type: "image/jpeg", width: 1, height: 1 });
    // A 1x1 JFIF thumbnail is three bytes after the fixed header.
    expect(
      inspectGeneratedMediaBytes(jpeg(jfif({ 12: 1, 13: 1 }, [9, 8, 7]))),
    ).toMatchObject({ mime_type: "image/jpeg" });
  });

  it("rejects a JFIF header whose fields contradict its length", () => {
    for (const bytes of [
      jpeg(jfif({ 7: 3 })), // density unit above 2
      jpeg(jfif({ 9: 0 })), // zero X density
      jpeg(jfif({ 11: 0 })), // zero Y density
      jpeg(jfif({ 5: 2 })), // major version other than 1
      jpeg(jfif({ 12: 1, 13: 1 })), // thumbnail declared, bytes missing
      jpeg(jfif({}, [1, 2, 3])), // thumbnail bytes, none declared
      jpeg(jfif(), jfif()), // a second JFIF header
      // JFXX extension with no JFIF header before it.
      jpeg(segment(0xe0, [...ascii("JFXX\0"), 0x13, 1, 1, 0, 0, 0])),
      // Unknown JFXX extension code.
      jpeg(jfif(), segment(0xe0, [...ascii("JFXX\0"), 0x12, 1, 1])),
      // 3-byte-per-pixel JFXX thumbnail shorter than its dimensions.
      jpeg(jfif(), segment(0xe0, [...ascii("JFXX\0"), 0x13, 2, 1, 0, 0, 0])),
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("rejects an Adobe APP14 segment that does not name a usable transform", () => {
    expect(inspectGeneratedMediaBytes(jpeg(adobe(0)))).toMatchObject({
      mime_type: "image/jpeg",
    });
    for (const bytes of [
      jpeg(adobe(3)), // transform values run 0, 1, 2 only
      jpeg(adobe(1)), // YCbCr transform on a one-component frame
      jpeg(adobe(2)), // YCCK transform on a one-component frame
      jpeg(segment(0xee, ascii("Adobe"))), // identifier with no fields
      jpeg(adobe(0, [0])), // a byte past the fixed 12-byte payload
      jpeg(
        segment(0xee, [...ascii("Adobe"), 0, 99, 0, 0, 0, 0, 0]),
      ), // version other than 100
      jpeg(adobe(0), adobe(0)), // a second Adobe header
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });

  it("rejects an ICC profile whose chunks do not tile the sequence", () => {
    for (const bytes of [
      jpeg(icc(0, 1, [1])), // sequence numbers start at 1
      jpeg(icc(2, 1, [1])), // sequence past the declared count
      jpeg(icc(1, 0, [1])), // count of zero
      jpeg(icc(1, 2, [1])), // second chunk never arrives
      jpeg(icc(1, 2, [1]), icc(1, 2, [2])), // duplicated chunk
      jpeg(icc(1, 2, [1]), icc(2, 3, [2])), // counts disagree
      jpeg(icc(1, 1, [])), // a chunk carrying no profile bytes
    ])
      expect(() => inspectGeneratedMediaBytes(bytes)).toThrow(
        SocialMediaError,
      );
  });
});
