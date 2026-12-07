import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

function chunk(type: string, payload: number[]): number[] {
  const size = payload.length;
  const bytes = [
    ...[...type].map((c) => c.charCodeAt(0)),
    size & 255, (size >> 8) & 255, (size >> 16) & 255, (size >> 24) & 255,
    ...payload,
  ];
  if (size & 1) bytes.push(0);
  return bytes;
}
function webp(...chunks: number[][]): Uint8Array {
  const body = chunks.flat();
  const riffSize = 4 + body.length;
  return Uint8Array.from([
    ..."RIFF".split("").map((c) => c.charCodeAt(0)),
    riffSize & 255, (riffSize >> 8) & 255, (riffSize >> 16) & 255,
    (riffSize >> 24) & 255,
    ..."WEBP".split("").map((c) => c.charCodeAt(0)),
    ...body,
  ]);
}
const vp8xAlpha = chunk("VP8X", [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const alph = chunk("ALPH", [0, 0]);
const vp8 = chunk("VP8 ", [0x10, 0, 0, 0x9d, 0x01, 0x2a, 1, 0, 1, 0, 0]);
const vp8l = chunk("VP8L", [0x2f, 0, 0, 0, 0, 0]);

describe("WebP alpha chunk placement", () => {
  it("rejects ALPH without an extended alpha header", () => {
    expect(() => inspectGeneratedMediaBytes(webp(alph, vp8l))).toThrow(
      SocialMediaError,
    );
    expect(() =>
      inspectGeneratedMediaBytes(webp(vp8xAlpha, alph, alph, vp8)),
    ).toThrow(SocialMediaError);
  });

  it("rejects a lossy alpha header with no ALPH chunk", () => {
    expect(() => inspectGeneratedMediaBytes(webp(vp8xAlpha, vp8))).toThrow(
      SocialMediaError,
    );
  });

  it("accepts ALPH before a lossy frame and a plain lossless frame", () => {
    expect(
      inspectGeneratedMediaBytes(webp(vp8xAlpha, alph, vp8)),
    ).toMatchObject({ mime_type: "image/webp", width: 1, height: 1 });
    expect(inspectGeneratedMediaBytes(webp(vp8l))).toMatchObject({
      mime_type: "image/webp",
      width: 1,
      height: 1,
    });
  });
});
