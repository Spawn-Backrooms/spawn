import { describe, expect, it } from "vitest";
import { datasetSchema } from "../src/trading/causal/domain";
import { digest, validate, type Dataset, type Registration } from "../src/trading/causal/domain";
const validateTape = (tape: Record<string, unknown>) => {
  const dataset = {
    assets: [{ id: "a" }, { id: "b" }], records: [],
    execution_tape: [{
      decision_at_ms: 1000, event_at_ms: 1050, available_at_ms: 1100,
      expires_at_ms: 5000, quote_observed_at_ms: 1000, quote_expires_at_ms: 5000,
      stock_evidence_expires_at_ms: 5000, execution_available: true, ...tape,
    }],
  } as unknown as Dataset;
  const registration = {
    dataset_hash: digest(dataset), assets: dataset.assets,
    trailing_offsets_ms: [1, 1],
  } as unknown as Registration;
  return () => validate(dataset, registration);
};

const asset = (mint: string) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program", decimals: 6, issuer: null,
});
const ratio = { numerator: "10", denominator: "1" };
const dataset = (tape: Record<string, unknown> = {}, record: Record<string, unknown> = {}) => ({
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
    asset: asset("mint-base"), price: ratio, multiplier: ratio, ...record,
  }],
  execution_tape: [{
    decision_at_ms: 1000, event_at_ms: 1050, available_at_ms: 1100,
    expires_at_ms: 5000, quote_observed_at_ms: 1000, quote_expires_at_ms: 5000,
    stock_evidence_expires_at_ms: 5000, execution_available: true,
    base_price: ratio, quote_price: ratio, base_multiplier: ratio, quote_multiplier: ratio,
    trading_fee_bps: 10, execution_fee_quote_raw: "1", ...tape,
  }],
});

describe("a causal execution tape quote must be live when the tape entry becomes available", () => {
  it("keeps the producer-shaped dataset", () => {
    expect(datasetSchema.safeParse(dataset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(datasetSchema.safeParse(dataset({ quote_expires_at_ms: 1100 })).success).toBe(false);
  });
  it("keeps a tape quote expiring just after availability", () => {
    expect(datasetSchema.safeParse(dataset({ quote_expires_at_ms: 1101 })).success).toBe(true);
  });
  it("refuses the same dead-at-availability quote in validate()", () => {
    expect(validateTape({ quote_expires_at_ms: 1100 })).toThrow("EXECUTION_TAPE_AMBIGUITY");
    expect(validateTape({ quote_expires_at_ms: 1101 })).toThrow("DUPLICATE_SAMPLE");
  });
});
