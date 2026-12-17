import { describe, expect, it } from "vitest";
import { datasetSchema } from "../src/trading/causal/domain";
const asset = (mint: string, overrides: Record<string, unknown> = {}) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals: 6, issuer: null, ...overrides,
});
const stock = (overrides: Record<string, unknown> = {}) =>
  asset("mint-quote", {
    issuer: { issuer_id: "issuer-1", instrument_id: "instrument-1" },
    ...overrides,
  });
const ratio = { numerator: "10", denominator: "1" };
const dataset = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, classification: "authored_synthetic" as const,
  fixture: "fixture-1", source_version: "v1", permissions: "declared",
  assets: [asset("mint-base"), stock()],
  conditions: {
    spread_bps: 10, impact_bps: 10, trading_fee_bps: 10,
    execution_fee_quote_raw: "1", quote_lifetime_ms: 5000,
    stock_session_available: true,
  },
  records: [{
    id: "mark-1", lineage: "marks", parent: null, event_at_ms: 900,
    available_at_ms: 950, expires_at_ms: 5000, kind: "mark" as const,
    asset: asset("mint-base"), price: ratio, multiplier: ratio,
  }],
  execution_tape: [{
    decision_at_ms: 1000, event_at_ms: 1050, available_at_ms: 1100,
    expires_at_ms: 5000, quote_observed_at_ms: 1000,
    quote_expires_at_ms: 5000, stock_evidence_expires_at_ms: 5000,
    execution_available: true, base_price: ratio, quote_price: ratio,
    base_multiplier: ratio, quote_multiplier: ratio, trading_fee_bps: 10,
    execution_fee_quote_raw: "1",
  }],
  ...overrides,
});

describe("a causal dataset source version must differ from its asset issuer ids", () => {
  it("keeps the producer-shaped causal dataset", () => {
    expect(datasetSchema.safeParse(dataset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(datasetSchema.safeParse(dataset({ assets: [asset("mint-base"), stock({ issuer: { issuer_id: "v1", instrument_id: "instrument-1" } })] })).success).toBe(false);
  });
  it("keeps a dataset naming another fixture with distinct references", () => {
    expect(datasetSchema.safeParse(dataset({ fixture: "fixture-2" })).success).toBe(true);
  });
});
