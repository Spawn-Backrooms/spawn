import { describe, expect, it } from "vitest";
import { circleUserJson } from "../src/external-work/circle-user-http";

describe("circleUserJson path validation", () => {
  it("rejects paths that resolve outside the w3s prefix", async () => {
    const seen: string[] = [];
    const host = {
      fetch: async (input: string) => {
        seen.push(input);
        return new Response("{}");
      },
    };
    for (const path of [
      "/v1/w3s/../admin",
      "/v1/w3s/%2e%2e/admin",
      "/v1/w3s/user/../../admin",
      "/v1/w3s/%2f..%2fadmin",
      // Encoded control/space/DEL bytes: the URL parser keeps the segment
      // intact, but a later layer that percent-decodes before routing
      // sees a control or space inside it — the same encoded bytes the
      // publisher and lifecycle route guards refuse.
      "/v1/w3s/wallets%00",
      "/v1/w3s/wallets%09",
      "/v1/w3s/wallets%20",
      "/v1/w3s/wallets%1f",
      "/v1/w3s/wallets%7f",
    ]) {
      await expect(
        circleUserJson(host as never, { apiKey: "key" }, path, "GET", "trace", "CIRCLE_TEST"),
      ).rejects.toMatchObject({ code: "CIRCLE_TEST" });
    }
    expect(seen).toEqual([]);
    await expect(
      circleUserJson(
        host as never,
        { apiKey: "key" },
        "/v1/w3s/wallets?blockchain=BASE-SEPOLIA",
        "GET",
        "trace",
        "CIRCLE_TEST",
      ),
    ).resolves.toEqual({});
    expect(seen).toEqual(["https://api.circle.com/v1/w3s/wallets?blockchain=BASE-SEPOLIA"]);
  });

  it("refuses a provider response with duplicate JSON keys instead of keeping the last value", async () => {
    const hostFor = (body: string) => ({
      fetch: async () =>
        new Response(body, { headers: { "content-type": "application/json" } }),
    });
    for (const body of [
      '{"data":{"id":"first"},"data":{"id":"second"}}',
      '{"data":{"id":"first","\\u0069d":"second"}}',
      '{"data":{"amount":1e999}}',
    ]) {
      await expect(
        circleUserJson(hostFor(body) as never, { apiKey: "key" }, "/v1/w3s/wallets", "GET", "trace", "CIRCLE_TEST"),
      ).rejects.toMatchObject({ code: "CIRCLE_TEST" });
    }
    await expect(
      circleUserJson(hostFor('{"data":{"id":"only"}}') as never, { apiKey: "key" }, "/v1/w3s/wallets", "GET", "trace", "CIRCLE_TEST"),
    ).resolves.toEqual({ data: { id: "only" } });
  });
});
