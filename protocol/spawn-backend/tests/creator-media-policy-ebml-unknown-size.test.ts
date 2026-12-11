import { describe, expect, it } from "vitest";
import { assertCreatorVideoHeader } from "../src/core/creator-media-policy";

// In EBML a data-size VINT whose data bits are all one (0xFF, 0x7FFF, ...)
// does not encode that number: it is the reserved "unknown size" marker,
// which only master elements such as Segment/Cluster may use. The EBML
// header and its leaf children (DocType, DocTypeVersion, ...) must carry a
// known size, so a literal 127-byte payload has to be encoded as 0x407F.
const docTypeWebm = [0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d];

describe("assertCreatorVideoHeader EBML unknown-size guard", () => {
  it("rejects an EBML header whose own size is the unknown-size marker", () => {
    // Header size 0xFF (unknown), DocType "webm", then a Void element
    // padding the body out to the 127 bytes the marker was misread as.
    const header = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0xff,
      ...docTypeWebm,
      0xec, 0xf6, ...new Array(118).fill(0),
    ]);
    expect(() => assertCreatorVideoHeader(header, "video/webm")).toThrow(
      expect.objectContaining({
        code: "CREATOR_CLIP_CONTAINER_INVALID",
        status: 422,
      }),
    );
  });

  it("rejects a leaf header child whose size is the unknown-size marker", () => {
    // DocType "webm", then DocTypeVersion (0x4287, a leaf) with size 0xFF
    // and 127 payload bytes. Header body is 137 bytes, encoded 0x4089.
    const body = [
      ...docTypeWebm,
      0x42, 0x87, 0xff, ...new Array(127).fill(0x04),
    ];
    const header = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x40, 0x89, ...body,
    ]);
    expect(() => assertCreatorVideoHeader(header, "video/webm")).toThrow(
      expect.objectContaining({
        code: "CREATOR_CLIP_CONTAINER_INVALID",
        status: 422,
      }),
    );
  });

  it("still accepts a literal 127-byte leaf payload encoded as 0x407F", () => {
    const body = [
      ...docTypeWebm,
      0x42, 0x87, 0x40, 0x7f, ...new Array(127).fill(0x04),
    ];
    // Body is 138 bytes, encoded as the 2-byte VINT 0x408A.
    const header = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x40, 0x8a, ...body,
    ]);
    expect(() => assertCreatorVideoHeader(header, "video/webm")).not.toThrow();
  });
});
