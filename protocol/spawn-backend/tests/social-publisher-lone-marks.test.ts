import { describe, expect, it } from "vitest";
import { PublisherClient } from "../src/social/publisher-client";

const HMAC_KEY = Buffer.alloc(32, 7).toString("base64");
const SCOPE = { owner_id: "owner_1", project_id: "project_1" };

function clientReturning(error: { code: string; message: string }) {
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

// A structured error code/message made only of lone combining marks
// (U+0301 Mn, U+20D0 Me) renders as nothing without a base character, so
// it names no failure a reader can see and must take the fallback.
describe("social publisher lone-combining-mark structured error", () => {
  it("falls back when code or message is only lone combining marks", async () => {
    const cases = [
      { error: { code: "\u0301", message: "boom" }, code: "PUBLISHER_UNAVAILABLE", message: "boom" },
      { error: { code: "UPSTREAM_ERROR", message: "\u20d0" }, code: "UPSTREAM_ERROR", message: "Publisher unavailable." },
      { error: { code: "\u0301\u20d0", message: " \u0301 " }, code: "PUBLISHER_UNAVAILABLE", message: "Publisher unavailable." },
    ];
    for (const { error, code, message } of cases) {
      await expect(clientReturning(error).request(SCOPE, "/v1/posts")).rejects.toMatchObject({
        code,
        status: 500,
        message,
      });
    }
  });

  it("keeps marks attached to a base character", async () => {
    await expect(
      clientReturning({ code: "UPSTREAM_ERROR", message: "cafe\u0301 failed" }).request(SCOPE, "/v1/posts"),
    ).rejects.toMatchObject({ code: "UPSTREAM_ERROR", message: "cafe\u0301 failed" });
  });
});
