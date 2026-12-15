import { describe, expect, it } from "vitest";
import { datasetSchema, registrationSchema } from "../src/trading/causal/domain";

const asset = (mint: string, decimals = 6) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals, issuer: null,
});
const ratio = { numerator: "10", denominator: "1" };
const dataset = () => ({
  schema_version: 1 as const,
  classification: "authored_synthetic" as const,
  fixture: "fixture-1", source_version: "v1", permissions: "declared",
  assets: [asset("mint-base"), asset("mint-quote")],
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
});
const registration = () => ({
  schema_version: 1 as const,
  implementation_version: "causal-research.v1" as const,
  dataset_hash: "dataset-hash",
  assets: [asset("mint-base"), asset("mint-quote")],
  estimator: "fixed-trailing-arithmetic-mean.v1" as const,
  fitting: "none" as const,
  trailing_offsets_ms: [1000, 2000],
  mark_max_age_ms: 60000, max_leg_skew_ms: 1000, horizon_ms: 2000,
  embargo_ms: 2000, signal_delay_ms: 1000, initial_quote_raw: "100000000",
  arms: ["sentiment-flow", "quote-residual", "remove-corroboration",
    "delayed-signal"] as const,
  stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500",
    "fee2-delay2000"] as const,
  splits: [
    { name: "train" as const, start_ms: 0, end_ms: 100000,
      decisions: [10000, 30000] },
    { name: "calibration" as const, start_ms: 104000, end_ms: 204000,
      decisions: [114000] },
    { name: "test" as const, start_ms: 208000, end_ms: 308000,
      decisions: [218000] },
  ],
});

describe("causal asset ambiguity at the schema boundary", () => {
  it("keeps distinct chain:mint legs", () => {
    expect(datasetSchema.safeParse(dataset()).success).toBe(true);
    expect(registrationSchema.safeParse(registration()).success).toBe(true);
  });

  it("refuses one chain:mint pinned at two scales, as validate() does", () => {
    // validate() keys asset pins by chain:mint and fails ASSET_AMBIGUITY
    // when one key carries two pins; differing only in decimals is the
    // same token at a different unit scale, not a second leg.
    const ambiguousDataset = dataset();
    ambiguousDataset.assets = [asset("mint-same", 6), asset("mint-same", 9)];
    ambiguousDataset.records[0].asset = asset("mint-same", 6);
    expect(datasetSchema.safeParse(ambiguousDataset).success).toBe(false);
    const ambiguousRegistration = registration();
    ambiguousRegistration.assets = [asset("mint-same", 6), asset("mint-same", 9)];
    expect(registrationSchema.safeParse(ambiguousRegistration).success).toBe(false);
  });
});
