import { describe, expect, it } from "vitest";
import { readBullCapabilities } from "../src/external-work/bull-capabilities";

// registered_project_tokens publishes only project.tokens.length, so an
// upstream list containing junk or the same token twice must not be
// qualified as that many registered tokens. The registry-conformance
// checker already refuses those entries for the same count.
function fixture(tokens: unknown[]) {
  const responses: Record<string, unknown> = {
    "/api/v1": {
      chains: [],
      supportedChains: [],
      connectivity: { chains: [], crossChain: [] },
    },
    "/api/v1/token-trade/plan": { kinds: [], chains: [] },
    "/api/x402/supported": { kinds: [] },
    "/api/v1/project-tokens": {
      blocks: ["usd_invoice_token_paid"],
      tokens,
    },
  };
  const read: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    return path in responses
      ? Response.json(responses[path])
      : new Response(null, { status: 404 });
  };
  return read;
}

describe("Bull registered project token count", () => {
  it("counts distinct token entries carrying an identity", async () => {
    const view = await readBullCapabilities(
      fixture([
        { symbol: "ABC", address: "0x0000000000000000000000000000000000000001" },
        { mint: "FixtureMint111111111111111111111111111111" },
      ]),
    );
    expect(view.registered_project_tokens).toBe(2);
  });

  it("refuses junk entries instead of counting them as registered tokens", async () => {
    for (const tokens of [
      [null],
      ["ABC"],
      [{}],
      [{ symbol: "\u200b" }],
      [{ symbol: "ABC" }, null],
    ]) {
      await expect(readBullCapabilities(fixture(tokens))).rejects.toMatchObject(
        { code: "BULL_CAPABILITIES_UNAVAILABLE", status: 502 },
      );
    }
  });

  it("refuses the same token listed twice, including EVM checksum case", async () => {
    await expect(
      readBullCapabilities(
        fixture([
          {
            symbol: "ABC",
            address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
          },
          {
            address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
            symbol: "ABC",
          },
        ]),
      ),
    ).rejects.toMatchObject({
      code: "BULL_CAPABILITIES_UNAVAILABLE",
      status: 502,
    });
  });
});
