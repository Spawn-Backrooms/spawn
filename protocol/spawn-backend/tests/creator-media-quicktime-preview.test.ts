import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import { assertCreatorSourceHeader } from "../src/core/creator-media-policy";

const encoder = new TextEncoder();

function atom(type: string, payload: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(8 + payload.length);
  new DataView(bytes.buffer).setUint32(0, bytes.length);
  bytes.set(encoder.encode(type), 4);
  bytes.set(payload, 8);
  return bytes;
}

// QTFF preview atom: modification date, version 0, preview atom type, index.
function pnotAtom(): Uint8Array {
  const payload = new Uint8Array(12);
  const view = new DataView(payload.buffer);
  view.setUint32(0, 0);
  view.setUint16(4, 0);
  payload.set(encoder.encode("PICT"), 6);
  view.setUint16(10, 1);
  return atom("pnot", payload);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

const expectedFor = (bytes: Uint8Array) => ({
  sha256: "a".repeat(64),
  bytes: bytes.length,
  mime_type: "video/quicktime" as const,
});

// Walk the header the way the host does: 24-byte reads, following "next".
function walk(bytes: Uint8Array) {
  let offset = 0;
  for (;;) {
    const result = assertCreatorSourceHeader(
      bytes.subarray(offset, offset + 24),
      expectedFor(bytes),
      offset,
    );
    if (result.state === "verified") return result;
    offset = result.offset;
  }
}

describe("creator-media QuickTime preview atoms", () => {
  it("walks past a leading pnot preview atom to the movie data", () => {
    const bytes = concat([pnotAtom(), atom("mdat", new Uint8Array(16))]);
    expect(
      assertCreatorSourceHeader(bytes.subarray(0, 24), expectedFor(bytes), 0),
    ).toEqual({ state: "next", offset: 20 });
    expect(walk(bytes)).toEqual({ state: "verified" });
  });

  it("walks past pnot and its PICT preview data atom", () => {
    const bytes = concat([
      pnotAtom(),
      atom("PICT", new Uint8Array(24)),
      atom("moov", new Uint8Array(16)),
    ]);
    expect(walk(bytes)).toEqual({ state: "verified" });
  });

  it("still refuses a preview atom with nothing after it and unknown atoms", () => {
    const alone = pnotAtom();
    expect(() =>
      assertCreatorSourceHeader(alone, expectedFor(alone), 0),
    ).toThrow(DomainError);
    const unknown = concat([atom("zzzz", new Uint8Array(8)), atom("mdat", new Uint8Array(8))]);
    expect(() =>
      assertCreatorSourceHeader(unknown.subarray(0, 24), expectedFor(unknown), 0),
    ).toThrow(DomainError);
  });
});
