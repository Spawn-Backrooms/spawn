import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LIMITS, parse } from "../src/trading/causal/domain";

type ResizableArrayBuffer = ArrayBuffer & { resize(newByteLength: number): void };
const ResizableArrayBufferCtor = ArrayBuffer as unknown as new (
  byteLength: number,
  options?: { maxByteLength: number },
) => ResizableArrayBuffer;

const sampleSchema = z.object({ ok: z.boolean() }).strict();

describe("trading/causal/domain parse Uint8Array snapshot guards", () => {
  it("rejects detached ArrayBuffer, out-of-bounds resized ArrayBuffer, revoked Proxy, and forged oversized subclass with INPUT_BYTES_LIMIT", () => {
    const ab = new ArrayBuffer(16) as ArrayBuffer & { transfer(): ArrayBuffer };
    const detached = new Uint8Array(ab);
    ab.transfer();
    expect(() => parse(detached, sampleSchema)).toThrow("INPUT_BYTES_LIMIT");

    const rab = new ResizableArrayBufferCtor(16, { maxByteLength: 32 });
    const oobResized = new Uint8Array(rab, 0, 8);
    rab.resize(4);
    expect(() => parse(oobResized, sampleSchema)).toThrow("INPUT_BYTES_LIMIT");

    const { proxy: revoked, revoke } = Proxy.revocable(
      new TextEncoder().encode('{"ok":true}'),
      {},
    );
    revoke();
    expect(() => parse(revoked, sampleSchema)).toThrow("INPUT_BYTES_LIMIT");

    class ForgedOversized extends Uint8Array {
      override get length() {
        return 0;
      }
    }
    const oversized = new ForgedOversized(LIMITS.bytes + 1);
    expect(() => parse(oversized, sampleSchema)).toThrow("INPUT_BYTES_LIMIT");

    expect(() =>
      parse(new Uint16Array([1, 2]) as unknown as Uint8Array, sampleSchema),
    ).toThrow("INPUT_BYTES_LIMIT");
  });

  it("accepts plain and cross-realm Uint8Array inputs and reports INVALID_JSON for valid empty Uint8Array", () => {
    const encoded = [...new TextEncoder().encode('{"ok":true}')];
    const crossRealm = vm.runInNewContext(
      `new Uint8Array(${JSON.stringify(encoded)})`,
    );
    expect(parse(crossRealm, sampleSchema)).toEqual({ ok: true });

    for (const validEmpty of [
      new Uint8Array(0),
      new Uint8Array(new ResizableArrayBufferCtor(0, { maxByteLength: 16 })),
    ]) {
      expect(() => parse(validEmpty, sampleSchema)).toThrow("INVALID_JSON");
    }
  });

  it("rejects duplicate object members instead of collapsing last-wins", () => {
    const enc = new TextEncoder();
    // A first false hides behind the pinned true spelled last (escaped);
    // the parsed value is identical to the sound document.
    expect(() =>
      parse(enc.encode('{"ok":false,"o\\u006b":true}'), sampleSchema),
    ).toThrow("INVALID_JSON");
    expect(() =>
      parse(enc.encode('{"ok":true,"nested":{"ok":false,"ok":true}}'), z.object({ ok: z.boolean(), nested: z.object({ ok: z.boolean() }).strict() }).strict()),
    ).toThrow("INVALID_JSON");
    expect(() =>
      parse(
        enc.encode('{"note":"a \\"quoted\\" word","ok":false,"o\\u006b":true}'),
        z.object({ ok: z.boolean(), note: z.string() }).strict(),
      ),
    ).toThrow("INVALID_JSON");
    expect(parse(enc.encode('{"ok":true}'), sampleSchema)).toEqual({ ok: true });
  });

  it("reports INVALID_JSON for a truncated array instead of spinning the scanner", () => {
    const enc = new TextEncoder();
    expect(() => parse(enc.encode("[1,"), z.array(z.number()))).toThrow(
      "INVALID_JSON",
    );
    expect(parse(enc.encode("[1,2]"), z.array(z.number()))).toEqual([1, 2]);
  });
});
