import { describe, expect, it } from "vitest";
import { readBullCapabilities } from "../src/external-work/bull-capabilities";

// A cross-chain assets description of only lone combining marks (Mn/Me)
// renders as nothing and names no asset a bridge pair carries, exactly
// like the blank-rendering fillers the visible-text rule already refuses.
const LONE_MARKS = ["\u0301", "\u20d0", "\u0301\u20d0", " \u0301 "];

function reader(assets: string): typeof fetch {
  const responses: Record<string, unknown> = {
    "/api/v1": {
      chains: [],
      supportedChains: [],
      connectivity: {
        chains: [],
        crossChain: [{ a: "near", b: "solana", status: "live", assets }],
      },
    },
    "/api/v1/project-tokens": { blocks: [], tokens: [] },
    "/api/x402/supported": { kinds: [] },
    "/api/v1/token-trade/plan": { kinds: [], chains: [] },
  };
  return async (input) => {
    const url = new URL(String(input));
    const path = url.pathname + url.search;
    return path in responses
      ? Response.json(responses[path])
      : new Response(null, { status: 404 });
  };
}

describe("bull capabilities cross-chain assets lone marks", () => {
  it("accepts a visible assets description with marks on a base", async () => {
    const view = await readBullCapabilities(reader("cafe\u0301 stable only"));
    expect(view.bridge_pairs).toEqual([]);
  });

  it("refuses an assets description of only lone combining marks", async () => {
    for (const blank of LONE_MARKS) {
      await expect(readBullCapabilities(reader(blank))).rejects.toMatchObject({
        code: "BULL_CAPABILITIES_UNAVAILABLE",
        status: 502,
      });
    }
  });
});
