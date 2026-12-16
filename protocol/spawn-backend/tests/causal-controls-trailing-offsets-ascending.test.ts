import { describe, expect, it } from "vitest";
import {
  controlsRegistrationSchema, FIXED_REGISTER,
} from "../src/trading/causal/controls-domain";
import { digest } from "../src/trading/causal/domain";
const asset = (mint: string) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals: 6, issuer: null,
});
const registration = (trailing_offsets_ms: number[]) => ({
  schema_version: 1 as const,
  implementation_version: "causal-controls.v2" as const,
  dataset_hash: "dataset-hash",
  assets: [asset("mint-base"), asset("mint-quote")],
  estimator: "fixed-trailing-arithmetic-mean.v1" as const,
  fitting: "none" as const,
  family: "price-residual-controls.v1" as const,
  trailing_offsets_ms,
  mark_max_age_ms: 60000, max_leg_skew_ms: 1000, horizon_ms: 2000,
  embargo_ms: 2000, signal_delay_ms: 1000, initial_quote_raw: "100000000",
  arms: ["sentiment-flow", "price-flow-only", "quote-residual",
    "delayed-residual"] as const,
  stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500",
    "fee2-delay2000"] as const,
  splits: [
    { name: "train" as const, start_ms: 0, end_ms: 100000, decisions: [10000] },
    { name: "calibration" as const, start_ms: 104000, end_ms: 204000, decisions: [114000] },
    { name: "test" as const, start_ms: 208000, end_ms: 308000, decisions: [218000] },
  ],
  shuffle_seed: 1729 as const,
  donor_rule: "strictly-earlier-in-split-semantic-cluster-hash.v1" as const,
  fixed_register_hash: digest(FIXED_REGISTER),
});

describe("a causal controls registration trailing offsets must be in ascending order", () => {
  it("keeps the producer-shaped registration", () => {
    expect(controlsRegistrationSchema.safeParse(registration([1000, 2000])).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(controlsRegistrationSchema.safeParse(registration([2000, 1000])).success).toBe(false);
  });
  it("keeps a registration with a single trailing offset", () => {
    expect(controlsRegistrationSchema.safeParse(registration([1000])).success).toBe(true);
  });
});
