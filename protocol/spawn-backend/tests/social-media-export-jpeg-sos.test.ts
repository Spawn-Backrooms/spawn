import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

function jpeg(selectors: number[], tableSelectors: number[] = []): Uint8Array {
  const sof = [
    0xff, 0xc0, 0, 17, 8, 0, 1, 0, 1, 3,
    1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0,
  ];
  const sos = [
    0xff, 0xda, 0, 6 + 2 * selectors.length, selectors.length,
    ...selectors.flatMap((id, i) => [id, tableSelectors[i] ?? 0]),
    0, 63, 0,
  ];
  return Uint8Array.from([0xff, 0xd8, ...sof, ...sos, 0, 0xff, 0xd9]);
}

describe("JPEG scan component selectors", () => {
  it("rejects unknown or duplicated selectors", () => {
    expect(() => inspectGeneratedMediaBytes(jpeg([9, 9]))).toThrow(
      SocialMediaError,
    );
    expect(() => inspectGeneratedMediaBytes(jpeg([1, 1]))).toThrow(
      SocialMediaError,
    );
  });

  it("rejects scan table selectors naming tables that cannot exist", () => {
    // Each selector byte packs the DC table id (high nibble) and the
    // AC table id (low nibble); DHT table identifiers run 0 to 3, so
    // a nibble above 3 names a table no DHT segment could define.
    expect(() => inspectGeneratedMediaBytes(jpeg([1], [0x40]))).toThrow(
      SocialMediaError,
    );
    expect(() => inspectGeneratedMediaBytes(jpeg([1], [0x04]))).toThrow(
      SocialMediaError,
    );
    expect(() => inspectGeneratedMediaBytes(jpeg([1, 2], [0x00, 0xff]))).toThrow(
      SocialMediaError,
    );
  });

  it("accepts selectors naming frame components", () => {
    expect(inspectGeneratedMediaBytes(jpeg([1, 2], [0x33, 0x21]))).toMatchObject({
      mime_type: "image/jpeg",
      width: 1,
      height: 1,
    });
  });
});
