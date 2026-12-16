import { describe, expect, it } from "vitest";
import { PublisherClient } from "../src/social/publisher-client";

const HMAC_KEY = Buffer.alloc(32, 7).toString("base64");
const SCOPE = { owner_id: "owner_1", project_id: "project_1" };

const clientFor = (error: { code: string; message: string }) =>
  new PublisherClient({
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

// Private-use and noncharacter code points have no assigned glyph: an
// error code/message made only of them renders as nothing and must fall
// back like the other blank-rendering spellings.
describe("social publisher private-use/noncharacter structured error", () => {
  it("falls back when code or message is only such code points", async () => {
    for (const blank of ["\uE000", "\uF8FF", "\uFDD0", "\uFFFE", "\u{1FFFE}"]) {
      await expect(
        clientFor({ code: blank, message: "boom" }).request(SCOPE, "/v1/posts"),
      ).rejects.toMatchObject({
        code: "PUBLISHER_UNAVAILABLE",
        status: 500,
        message: "boom",
      });
      await expect(
        clientFor({ code: "UPSTREAM_ERROR", message: blank }).request(
          SCOPE,
          "/v1/posts",
        ),
      ).rejects.toMatchObject({
        code: "UPSTREAM_ERROR",
        status: 500,
        message: "Publisher unavailable.",
      });
    }
  });

  it("keeps a visible code carrying an embedded private-use character", async () => {
    await expect(
      clientFor({ code: "UPSTREAM\uE003_ERROR", message: "boom" }).request(
        SCOPE,
        "/v1/posts",
      ),
    ).rejects.toMatchObject({ code: "UPSTREAM\uE003_ERROR", message: "boom" });
  });
});
