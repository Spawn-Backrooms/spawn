import { describe, expect, it } from "vitest";
import {
  inspectGeneratedMediaBytes,
  SocialMediaError,
} from "../src/social/media-export";

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

// A 1x2 baseline frame; the entropy byte is not decoded by the
// inspector, as in the other JPEG segment tests.
const SOF = [0xc0];
const SOS = [0xda];
const ENTROPY = [0x11];
const dnl = (lines: number) => segment(0xdc, [lines >> 8, lines & 0xff]);

function frame(parts: number[][]): Uint8Array {
  const sof = segment(0xc0, [8, 0, 2, 0, 1, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const sos = segment(0xda, [1, 1, 0, 0, 63, 0]);
  const expanded = parts.flatMap((part) =>
    part === SOF ? sof : part === SOS ? sos : part,
  );
  return Uint8Array.from([0xff, 0xd8, ...expanded, 0xff, 0xd9]);
}

describe("JPEG define-number-of-lines segments", () => {
  it("accepts a DNL confirming the SOF height after the first scan", () => {
    expect(
      inspectGeneratedMediaBytes(frame([SOF, SOS, ENTROPY, dnl(2)])),
    ).toMatchObject({ mime_type: "image/jpeg", width: 1, height: 2 });
    // A further scan may still follow the DNL segment.
    expect(
      inspectGeneratedMediaBytes(
        frame([SOF, SOS, ENTROPY, dnl(2), SOS, ENTROPY]),
      ),
    ).toMatchObject({ mime_type: "image/jpeg", width: 1, height: 2 });
  });

  it("rejects a DNL naming a different height than the frame", () => {
    // DNL redefines the number of lines (ITU-T T.81 Annex B.2.5), so a
    // count below or above the SOF height, or zero, leaves the measured
    // height different from the height a DNL-aware reader reports.
    for (const lines of [0, 1, 3])
      expect(() =>
        inspectGeneratedMediaBytes(frame([SOF, SOS, ENTROPY, dnl(lines)])),
      ).toThrow(SocialMediaError);
  });

  it("rejects a DNL segment that is not exactly one line count", () => {
    for (const payload of [[], [2], [0, 2, 0]])
      expect(() =>
        inspectGeneratedMediaBytes(
          frame([SOF, SOS, ENTROPY, segment(0xdc, payload)]),
        ),
      ).toThrow(SocialMediaError);
  });

  it("rejects a DNL anywhere but immediately after the first scan", () => {
    // Before the frame, between frame and scan, after an intervening
    // comment segment, twice in a row, and after the second scan: the
    // DNL segment shall immediately follow the first scan (Annex B.2.1).
    const comment = segment(0xfe, [0x41]);
    for (const parts of [
      [dnl(2), SOF, SOS, ENTROPY],
      [SOF, dnl(2), SOS, ENTROPY],
      [SOF, SOS, ENTROPY, comment, dnl(2)],
      [SOF, SOS, ENTROPY, dnl(2), dnl(2)],
      [SOF, SOS, ENTROPY, SOS, ENTROPY, dnl(2)],
    ])
      expect(() => inspectGeneratedMediaBytes(frame(parts))).toThrow(
        SocialMediaError,
      );
  });
});
