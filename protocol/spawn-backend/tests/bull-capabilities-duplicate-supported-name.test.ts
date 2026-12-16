import { describe, expect, it } from "vitest";
import { readBullCapabilities } from "../src/external-work/bull-capabilities";

// Two supportedChains entries under different keys/ids but one display
// name would both publish as that name with conflicting stable/gas facts,
// while registry.chains names are already refused when duplicated.
function fixture(supportedChains: unknown[]) {
  const responses: Record<string, unknown> = {
    "/api/v1": {
      chains: [{ name: "Ethereum", status: "planned" }],
      supportedChains,
      connectivity: {
        chains: supportedChains.map((chain) => ({
          key: (chain as { key: string }).key,
          agreements: false,
          rfqMarket: false,
          bridge: false,
          agentIdentity: false,
        })),
        crossChain: [],
      },
    },
    "/api/v1/token-trade/plan": { kinds: ["purchase"], chains: [] },
    "/api/x402/supported": { kinds: [] },
    "/api/v1/project-tokens": { blocks: [], tokens: [] },
  };
  const read: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    if (!(path in responses)) return new Response(null, { status: 404 });
    return Response.json(responses[path]);
  };
  return read;
}

const chain = (key: string, name: string, id: number | null) => ({
  key,
  name,
  id,
  status: "live",
  stable: "USDC",
  gas: "ETH",
  deals: false,
  unsupportedTemplates: [],
  contracts: {},
});

describe("readBullCapabilities supported chain names", () => {
  it("rejects two supported chains publishing under one name", async () => {
    await expect(
      readBullCapabilities(
        fixture([chain("base", "Base", 8453), chain("base_alt", "Base", 84532)]),
      ),
    ).rejects.toMatchObject({
      code: "BULL_CAPABILITIES_UNAVAILABLE",
      status: 502,
    });
  });

  it("still accepts distinct supported chain names", async () => {
    const result = await readBullCapabilities(
      fixture([chain("base", "Base", 8453), chain("solana", "Solana", null)]),
    );
    expect(result.chains.map((entry) => entry.name)).toEqual([
      "Base",
      "Solana",
    ]);
  });
});
