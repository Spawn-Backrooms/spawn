import { describe, expect, it } from "vitest";
import { datasetSchema } from "../src/trading/causal/domain";
const asset = (mint: string, chain = "fixture-chain") => ({
  chain, mint, token_program: "fixture-program", decimals: 6, issuer: null,
});
const ratio = { numerator: "10", denominator: "1" };
const dataset = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, classification: "authored_synthetic" as const,
  fixture: "fixture-1", source_version: "v1", permissions: "declared",
  assets: [asset("mint-base"), asset("mint-quote")],
  conditions: {
    spread_bps: 10, impact_bps: 10, trading_fee_bps: 10,
    execution_fee_quote_raw: "1", quote_lifetime_ms: 5000, stock_session_available: true,
  },
  records: [{
    id: "mark-1", lineage: "marks", parent: null, event_at_ms: 900,
    available_at_ms: 950, expires_at_ms: 5000, kind: "mark" as const,
    asset: asset("mint-base"), price: ratio, multiplier: ratio,
  }],
  execution_tape: [{
    decision_at_ms: 1000, event_at_ms: 1050, available_at_ms: 1100,
    expires_at_ms: 5000, quote_observed_at_ms: 1000, quote_expires_at_ms: 5000,
    stock_evidence_expires_at_ms: 5000, execution_available: true,
    base_price: ratio, quote_price: ratio, base_multiplier: ratio, quote_multiplier: ratio,
    trading_fee_bps: 10, execution_fee_quote_raw: "1",
  }],
  ...overrides,
});

describe("causal amount fields must use canonical spelling", () => {
  it("keeps the producer-shaped dataset", () => {
    expect(datasetSchema.safeParse(dataset()).success).toBe(true);
  });
  it("refuses a leading-zero execution fee in conditions and tape", () => {
    const conditions = dataset();
    conditions.conditions.execution_fee_quote_raw = "01";
    expect(datasetSchema.safeParse(conditions).success).toBe(false);
    const tape = dataset();
    tape.execution_tape[0].execution_fee_quote_raw = "01";
    expect(datasetSchema.safeParse(tape).success).toBe(false);
  });
  it("keeps a zero execution fee", () => {
    const zero = dataset();
    zero.conditions.execution_fee_quote_raw = "0";
    zero.execution_tape[0].execution_fee_quote_raw = "0";
    expect(datasetSchema.safeParse(zero).success).toBe(true);
  });
});
