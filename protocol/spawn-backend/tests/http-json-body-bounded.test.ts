import { describe, expect, it } from "vitest";
import { jsonBody } from "../src/http";

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("https://example.test/", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });

describe("jsonBody size bound", () => {
  it("parses a body within the cap, including one exactly at it", async () => {
    await expect(jsonBody(post(JSON.stringify({ ok: true })))).resolves.toEqual({ ok: true });
    const exact = JSON.stringify({ pad: "x".repeat(131072 - 10) });
    expect(exact.length).toBe(131072);
    await expect(jsonBody(post(exact))).resolves.toEqual({ pad: "x".repeat(131072 - 10) });
  });

  it("refuses an oversize body without buffering it whole first", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        if (pulled > 1000) {
          controller.close();
          return;
        }
        controller.enqueue(new TextEncoder().encode("x".repeat(16384)));
      },
    });
    const init = {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as unknown as RequestInit;
    await expect(jsonBody(new Request("https://example.test/", init))).rejects.toMatchObject({
      code: "BODY_TOO_LARGE",
      status: 413,
    });
    // The 128 KiB cap is crossed by the ninth 16 KiB chunk; the reader
    // cancels there instead of draining all 1000 chunks into memory.
    expect(pulled).toBeLessThan(100);
  });

  it("keeps the existing refusals for empty, malformed and encoded bodies", async () => {
    await expect(jsonBody(post(""))).rejects.toMatchObject({ code: "INVALID_JSON", status: 400 });
    await expect(jsonBody(post("{"))).rejects.toMatchObject({ code: "INVALID_JSON", status: 400 });
    await expect(
      jsonBody(post(new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]))),
    ).rejects.toMatchObject({ code: "INVALID_JSON", status: 400 });
    await expect(
      jsonBody(post(JSON.stringify({ ok: true }), { "content-encoding": "gzip" })),
    ).rejects.toMatchObject({ code: "ENCODED_BODY_REJECTED", status: 415 });
  });
});
