import { describe, expect, it } from "vitest";
import { readBullCapabilities } from "../src/external-work/bull-capabilities";

function fixture(kind: unknown) {
  const responses: Record<string, unknown> = {
    "/api/v1": {
      chains: [{ name: "Ethereum", status: "planned" }],
      supportedChains: [
        {
          key: "solana",
          name: "Solana",
          id: null,
          status: "live",
          stable: "USDC",
          gas: "SOL",
          deals: true,
          unsupportedTemplates: ["after_deal"],
          contracts: { stream: "fixture" },
        },
      ],
      connectivity: {
        chains: [
          {
            key: "solana",
            agreements: true,
            rfqMarket: true,
            bridge: true,
            agentIdentity: true,
          },
        ],
        crossChain: [],
      },
    },
    "/api/v1/token-trade/plan": { kinds: ["purchase"], chains: ["solana"] },
    "/api/v1/templates?chain=solana": {
      chain: "solana",
      templates: [{ name: "arbiter_escrow", supported: true }],
    },
    "/api/x402/supported": { kinds: [kind] },
    "/api/v1/project-tokens": { blocks: [], tokens: [] },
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

const kind = (asset: string, maxWindowSeconds: number) => ({
  x402Version: 2,
  scheme: "bull-agreement",
  network: "eip155:8453",
  extra: {
    assetSymbol: "USDC",
    asset,
    assetDecimals: 6,
    maxWindowSeconds,
  },
});

describe("bull x402 kind asset and dispute window", () => {
  it("accepts a nonzero asset with a positive dispute window", async () => {
    const view = await readBullCapabilities(
      fixture(kind("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 604800)),
    );
    expect(view.x402[0]).toMatchObject({ maximum_dispute_seconds: 604800 });
  });

  it("refuses the zero address as the x402 asset", async () => {
    await expect(
      readBullCapabilities(
        fixture(kind("0x0000000000000000000000000000000000000000", 604800)),
      ),
    ).rejects.toMatchObject({ code: "BULL_CAPABILITIES_UNAVAILABLE", status: 502 });
  });

  it("refuses a zero dispute window", async () => {
    await expect(
      readBullCapabilities(
        fixture(kind("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 0)),
      ),
    ).rejects.toMatchObject({ code: "BULL_CAPABILITIES_UNAVAILABLE", status: 502 });
  });
});
