import { describe, expect, it } from "vitest";
import { recordSchema } from "../src/trading/causal/domain";
const asset = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta", mint: "mint_1", token_program: "token_2022",
  decimals: 6, issuer: { issuer_id: "issuer_1", instrument_id: "instrument_1" },
  ...overrides,
});
const evidence = (overrides: Record<string, unknown> = {}) => ({
  id: "record_1", lineage: "lineage_1", parent: "parent_1",
  event_at_ms: 1, available_at_ms: 1, expires_at_ms: 2,
  kind: "evidence" as const, asset: asset(),
  claim_group: "claim_1", source: "source_1",
  text: "visible evidence", direction: 1 as const,
  origin: "origin_1", independence_group: "independent_1",
  ...overrides,
});
const policy = (overrides: Record<string, unknown> = {}) => ({
  id: "record_1", lineage: "lineage_1", parent: "parent_1",
  event_at_ms: 1, available_at_ms: 1, expires_at_ms: 2,
  kind: "policy" as const, source: "source_1", permitted: true,
  ...overrides,
});

describe("a causal record parent must differ from its evidence independence group", () => {
  it("keeps the producer-shaped causal record", () => {
    expect(recordSchema.safeParse(evidence()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(recordSchema.safeParse(evidence({ independence_group: "parent_1" })).success).toBe(false);
  });
  it("keeps negative evidence with distinct references", () => {
    expect(recordSchema.safeParse(evidence({ direction: -1 })).success).toBe(true);
  });
  it("keeps a non-evidence policy record (guard scope)", () => {
    expect(recordSchema.safeParse(policy()).success).toBe(true);
  });
  it("keeps evidence with parent null (guard scope)", () => {
    expect(recordSchema.safeParse(evidence({ parent: null })).success).toBe(true);
  });
  it("keeps evidence with independence_group null (guard scope)", () => {
    expect(recordSchema.safeParse(evidence({ independence_group: null })).success).toBe(true);
  });
});
