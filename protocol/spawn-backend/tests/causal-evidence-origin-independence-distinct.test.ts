import { describe, expect, it } from "vitest";
import { recordSchema } from "../src/trading/causal/domain";
const asset = {
  chain: "solana:mainnet-beta", mint: "mint_1", token_program: "token_2022",
  decimals: 6, issuer: { issuer_id: "issuer_1", instrument_id: "instrument_1" },
};
const evidence = (overrides: Record<string, unknown> = {}) => ({
  id: "record_1", lineage: "lineage_1", parent: null,
  event_at_ms: 1, available_at_ms: 1, expires_at_ms: 2,
  kind: "evidence" as const, asset,
  claim_group: "claim_1", source: "source_1",
  text: "visible evidence", direction: 1 as const,
  origin: "origin_1", independence_group: "independent_1",
  ...overrides,
});

describe("a causal evidence origin must differ from its independence group", () => {
  it("keeps the producer-shaped causal evidence record", () => {
    expect(recordSchema.safeParse(evidence()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(recordSchema.safeParse(evidence({ independence_group: "origin_1" })).success).toBe(false);
  });
  it("keeps negative evidence with distinct origin and independence group", () => {
    expect(recordSchema.safeParse(evidence({ direction: -1 })).success).toBe(true);
  });
});
