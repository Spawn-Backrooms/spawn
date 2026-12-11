import { describe, expect, it } from "vitest";
import { PublisherClient } from "../src/social/publisher-client";

const HMAC_KEY = Buffer.alloc(32, 7).toString("base64");
const SCOPE = { owner_id: "owner_1", project_id: "project_1" };
const ORIGIN = "https://publisher.example.com";

function client(fetched: string[]) {
  return new PublisherClient({
    binding: {
      fetch: async (request: Request) => {
        fetched.push(request.url);
        return new Response("{}");
      },
    },
    hmacKey: HMAC_KEY,
    issuer: "spawn",
    audience: "publisher",
    origin: ORIGIN,
    now: () => 1_700_000_000_000,
  });
}

// Each of these starts with /v1/ and contains no "..", "#" or "\", and the
// URL parser keeps the empty segment intact — but a downstream router that
// cleans the path (the Go publisher's mux does) collapses it, so the signed
// request lands on a different route than the one the caller built: an
// empty id segment in /v1/posts//publish cleans to /v1/posts/publish. The
// lifecycle route guard already refuses double slashes for this reason.
const ESCAPES = [
  "/v1//posts",
  "/v1/posts//publish",
  "/v1/posts//",
  "/v1///posts",
];

describe("PublisherClient route", () => {
  for (const path of ESCAPES) {
    it(`refuses ${JSON.stringify(path)} before signing or fetching`, async () => {
      const fetched: string[] = [];
      await expect(client(fetched).request(SCOPE, path)).rejects.toMatchObject({
        code: "SOCIAL_ROUTE_INVALID",
        status: 400,
      });
      expect(fetched).toEqual([]);
    });
  }

  it("still sends ordinary /v1/ routes unchanged", async () => {
    const fetched: string[] = [];
    const publisher = client(fetched);
    for (const path of [
      "/v1/posts/abc",
      "/v1/posts/abc?cursor=2",
      "/v1/posts/abc?cursor=a//b",
      "/v1/posts/abc/",
    ])
      await publisher.request(SCOPE, path);
    expect(fetched).toEqual([
      ORIGIN + "/v1/posts/abc",
      ORIGIN + "/v1/posts/abc?cursor=2",
      ORIGIN + "/v1/posts/abc?cursor=a//b",
      ORIGIN + "/v1/posts/abc/",
    ]);
  });
});
