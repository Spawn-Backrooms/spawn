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

// The route guard refuses tab/CR/LF and lone surrogates anywhere in the
// route because the URL parser rewrites them silently. Raw space and
// other control/DEL/C1 bytes were rewritten too, but only in the query:
// in the pathname the parser's percent-encoding tripped the
// pathname-unchanged check, while "?cursor=a b" was dispatched as
// "?cursor=a%20b" and "?cursor=a\u0000b" as "?cursor=a%00b" -- a
// different query than the caller named. The lifecycle and Circle route
// guards already refuse these raw bytes whole-route. The pathname cases
// below pin the already-refused spellings.
const RAW = [
  "/v1/posts/a b",
  "/v1/posts/a\u0000b",
  "/v1/posts/a\u001fb",
  "/v1/posts/a\u007fb",
  "/v1/posts/a\u0085b",
  "/v1/posts?cursor=a b",
  "/v1/posts?cursor=a\u0000b",
];

describe("PublisherClient route raw controls", () => {
  for (const path of RAW) {
    it(`refuses ${JSON.stringify(path)} before signing or fetching`, async () => {
      const fetched: string[] = [];
      await expect(client(fetched).request(SCOPE, path)).rejects.toMatchObject({
        code: "SOCIAL_ROUTE_INVALID",
        status: 400,
      });
      expect(fetched).toEqual([]);
    });
  }

  it("still sends ordinary routes and encoded query values unchanged", async () => {
    const fetched: string[] = [];
    const publisher = client(fetched);
    for (const path of [
      "/v1/posts/abc",
      "/v1/posts/abc?cursor=2",
      "/v1/posts/abc?cursor=a%20b",
      "/v1/posts/caf%C3%A9",
    ])
      await publisher.request(SCOPE, path);
    expect(fetched).toEqual([
      ORIGIN + "/v1/posts/abc",
      ORIGIN + "/v1/posts/abc?cursor=2",
      ORIGIN + "/v1/posts/abc?cursor=a%20b",
      ORIGIN + "/v1/posts/caf%C3%A9",
    ]);
  });
});
