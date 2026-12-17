import { describe, expect, it } from "vitest";
import { PublisherClient } from "../src/social/publisher-client";

const HMAC_KEY = Buffer.alloc(32, 7).toString("base64");
const SCOPE = { owner_id: "owner_1", project_id: "project_1" };

function clientReturning(error: { code?: string; message?: string }) {
  return new PublisherClient({
    binding: {
      fetch: async () =>
        new Response(JSON.stringify({ error }), { status: 500 }),
    },
    hmacKey: HMAC_KEY,
    issuer: "spawn",
    audience: "publisher",
    origin: "https://publisher.example.com",
    now: () => 1_700_000_000_000,
  });
}

// A structured publisher error is copied into PublisherFailure after only a
// visible-text check, so a downstream reply could carry a code/message of
// up to the 2 MiB response cap, or control characters (newlines, escape
// sequences) that forge log lines wherever the failure is recorded.
describe("social publisher structured error bounds", () => {
  it("falls back on an oversized or control-bearing code", async () => {
    const cases = [
      { code: "E".repeat(200), message: "boom" },
      { code: "UPSTREAM\nERROR", message: "boom" },
      { code: "UPSTREAM\u0000ERROR", message: "boom" },
      { code: "UPSTREAM\u2028ERROR", message: "boom" },
    ];
    for (const error of cases) {
      await expect(
        clientReturning(error).request(SCOPE, "/v1/posts"),
      ).rejects.toMatchObject({
        code: "PUBLISHER_UNAVAILABLE",
        status: 500,
        message: "boom",
      });
    }
  });

  it("falls back on an oversized or control-bearing message", async () => {
    const cases = [
      { code: "UPSTREAM_ERROR", message: "x".repeat(2000) },
      { code: "UPSTREAM_ERROR", message: "boom\nfake log line" },
      { code: "UPSTREAM_ERROR", message: "boom\u001b[31mred" },
      { code: "UPSTREAM_ERROR", message: "boom\u2028fake log line" },
      { code: "UPSTREAM_ERROR", message: "boom\u2029fake log line" },
      { code: "UPSTREAM_ERROR", message: "boom \u202Egnikrow ton\u202C" },
    ];
    for (const error of cases) {
      await expect(
        clientReturning(error).request(SCOPE, "/v1/posts"),
      ).rejects.toMatchObject({
        code: "UPSTREAM_ERROR",
        status: 500,
        message: "Publisher unavailable.",
      });
    }
  });

  it("keeps an ordinary visible code and message", async () => {
    await expect(
      clientReturning({
        code: "UPSTREAM_ERROR",
        message: "The publisher refused this post.",
      }).request(SCOPE, "/v1/posts"),
    ).rejects.toMatchObject({
      code: "UPSTREAM_ERROR",
      status: 500,
      message: "The publisher refused this post.",
    });
  });
});
