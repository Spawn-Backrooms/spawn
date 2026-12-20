import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

const sof = segment(0xc0, [8, 0, 1, 0, 1, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
const sos = segment(0xda, [1, 1, 0, 0, 63, 0]);

function jpeg(extra: number[], afterScan = false): Uint8Array {
  return Uint8Array.from(
    afterScan
      ? [0xff, 0xd8, ...sof, ...sos, 0x11, ...extra, 0xff, 0xd9]
      : [0xff, 0xd8, ...extra, ...sof, ...sos, 0x11, 0xff, 0xd9],
  );
}

describe("JPEG reserved and hierarchical markers", () => {
  it("rejects RES, JPG and JPGn markers instead of skipping them by length", () => {
    // RES (0x02-0xbf), JPG (0xc8) and JPGn (0xf0-0xfd) are reserved
    // with no parameters defined (ITU-T T.81 Table B.1); the two bytes
    // after them are not a segment length a decoder would skip by.
    for (const marker of [0x02, 0x5a, 0xbf, 0xc8, 0xf0, 0xfd]) {
      expect(() => inspectGeneratedMediaBytes(jpeg(segment(marker, [1, 2, 3])))).toThrow(
        SocialMediaError,
      );
      expect(() =>
        inspectGeneratedMediaBytes(jpeg(segment(marker, [1, 2, 3]), true)),
      ).toThrow(SocialMediaError);
    }
  });

  it("rejects DHP and EXP hierarchical markers", () => {
    // DHP carries its own frame dimensions (here 99x99) for the
    // hierarchical process and EXP expands reference components; a
    // plain SOF measurement does not describe either, so both are
    // refused like the unsupported SOF markers.
    const dhp = segment(0xde, [8, 0, 99, 0, 99, 1, 1, 0x11, 0]);
    const exp = segment(0xdf, [0x11]);
    expect(() => inspectGeneratedMediaBytes(jpeg(dhp))).toThrow(SocialMediaError);
    expect(() => inspectGeneratedMediaBytes(jpeg(exp))).toThrow(SocialMediaError);
    expect(() => inspectGeneratedMediaBytes(jpeg(dhp, true))).toThrow(
      SocialMediaError,
    );
  });

  it("still accepts APPn and COM segments and a plain frame", () => {
    expect(inspectGeneratedMediaBytes(jpeg(segment(0xe1, [1, 2, 3])))).toMatchObject({
      mime_type: "image/jpeg",
      width: 1,
      height: 1,
    });
    expect(inspectGeneratedMediaBytes(jpeg(segment(0xfe, [0x68, 0x69])))).toMatchObject({
      mime_type: "image/jpeg",
      width: 1,
      height: 1,
    });
    expect(inspectGeneratedMediaBytes(jpeg([]))).toMatchObject({
      mime_type: "image/jpeg",
      width: 1,
      height: 1,
    });
  });
});
