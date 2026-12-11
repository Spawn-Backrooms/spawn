import { describe, expect, it } from "vitest";
import { boundedJSON } from "../src/social/publisher-client";

const response = (source: string) => new Response(source);
const invalid = { code: "PUBLISHER_INVALID_RESPONSE", status: 502 };

describe("publisher responses use the strict JSON grammar", () => {
  it("refuses duplicate object members instead of keeping the last value", async () => {
    await expect(
      boundedJSON(response('{"id":"post-1","status":"queued","status":"published"}')),
    ).rejects.toMatchObject(invalid);
    // The same member spelled with a unicode escape is still a duplicate.
    await expect(
      boundedJSON(response('{"status":"queued","\\u0073tatus":"published"}')),
    ).rejects.toMatchObject(invalid);
  });

  it("refuses a lone surrogate in a response string", async () => {
    await expect(
      boundedJSON(response('{"remote_id":"\\ud800"}')),
    ).rejects.toMatchObject(invalid);
  });

  it("still reads an ordinary response, including one over the commissioning body cap", async () => {
    expect(await boundedJSON(response('{"id":"post-1","status":"published"}'))).toEqual({
      id: "post-1",
      status: "published",
    });
    const large = JSON.stringify({ accounts: Array.from({ length: 4000 }, (_, i) => ({ id: `acct-${i}`, username: "x".repeat(40) })) });
    expect(large.length).toBeGreaterThan(131072);
    const parsed = (await boundedJSON(response(large))) as { accounts: unknown[] };
    expect(parsed.accounts).toHaveLength(4000);
  });
});
