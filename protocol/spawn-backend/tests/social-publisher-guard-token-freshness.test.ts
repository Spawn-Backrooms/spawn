import { describe, expect, it } from "vitest";
import { PublisherClient } from "../src/social/publisher-client";

const HMAC_KEY = Buffer.alloc(32, 7).toString("base64");
const SCOPE = { owner_id: "owner_1", project_id: "project_1" };

describe("social publisher guard and token freshness", () => {
  it("mints the request token after the guard, so a slow guard cannot expire it", async () => {
    let now = 1_700_000_000_000;
    let authorization = "";
    const client = new PublisherClient({
      binding: {
        fetch: async (request: Request) => {
          authorization = request.headers.get("authorization") ?? "";
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
      hmacKey: HMAC_KEY,
      issuer: "spawn",
      audience: "publisher",
      origin: "https://publisher.example.com",
      now: () => now,
    });

    await client.request(SCOPE, "/v1/posts", {
      method: "POST",
      body: { kind: "fixture" },
      guard: async () => {
        now += 121_000;
      },
    });

    const token = authorization.replace(/^Bearer /, "");
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"),
    ) as { iat: number; exp: number };
    expect(payload.iat).toBe(Math.floor(now / 1000));
    expect(payload.exp).toBe(payload.iat + 120);
    expect(payload.exp).toBeGreaterThan(Math.floor(now / 1000));
  });

  it("does not dispatch when the guard refuses", async () => {
    let dispatched = false;
    const client = new PublisherClient({
      binding: {
        fetch: async () => {
          dispatched = true;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
      hmacKey: HMAC_KEY,
      issuer: "spawn",
      audience: "publisher",
      origin: "https://publisher.example.com",
      now: () => 1_700_000_000_000,
    });

    await expect(
      client.request(SCOPE, "/v1/posts", {
        method: "POST",
        body: { kind: "fixture" },
        guard: async () => {
          throw new Error("HELD");
        },
      }),
    ).rejects.toThrow("HELD");
    expect(dispatched).toBe(false);
  });
});
