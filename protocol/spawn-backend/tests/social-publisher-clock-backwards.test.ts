import { describe, expect, it } from "vitest";
import { PublisherClient } from "../src/social/publisher-client";

const HMAC_KEY = Buffer.alloc(32, 7).toString("base64");
const SCOPE = { owner_id: "owner_1", project_id: "project_1" };

function client(now: () => number, fetched: Request[] = []) {
  return new PublisherClient({
    binding: {
      fetch: async (request: Request) => {
        fetched.push(request);
        return new Response("{}");
      },
    },
    hmacKey: HMAC_KEY,
    issuer: "spawn",
    audience: "publisher",
    origin: "https://publisher.example.com",
    now,
  });
}

describe("PublisherClient guarded dispatch clock", () => {
  it("never dispatches when the clock moves backwards during the guard", async () => {
    // Mint at T; the guard is slow in wall-clock terms but the clock then
    // reads an hour earlier, so the remaining lifetime computes far beyond
    // the token's 120-second lifetime. That reading cannot prove the token
    // is still fresh, so the dispatch must be refused, not sent.
    let reading = 1_700_000_000_000;
    const fetched: Request[] = [];
    const c = client(() => reading, fetched);
    await expect(
      c.request(SCOPE, "/v1/posts", {
        guard: async () => {
          reading -= 3_600_000;
        },
      }),
    ).rejects.toMatchObject({ code: "SOCIAL_TOKEN_STALE", status: 503 });
    expect(fetched).toHaveLength(0);
  });

  it("still dispatches when the clock only advances within the lifetime", async () => {
    let reading = 1_700_000_000_000;
    const fetched: Request[] = [];
    const c = client(() => reading, fetched);
    await c.request(SCOPE, "/v1/posts", {
      guard: async () => {
        reading += 30_000;
      },
    });
    expect(fetched).toHaveLength(1);
  });
});
