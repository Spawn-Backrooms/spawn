import { describe, expect, it } from "vitest";
import {
  controlsRegistrationSchema, FIXED_REGISTER,
} from "../src/trading/causal/controls-domain";
import { digest } from "../src/trading/causal/domain";
const asset = (mint: string, decimals = 6) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals, issuer: null,
});
const split = (name: string, start_ms: number, end_ms: number,
  decisions: number[]) => ({ name, start_ms, end_ms, decisions });
const registration = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const,
  implementation_version: "causal-controls.v2" as const,
  dataset_hash: "dataset-hash",
  assets: [asset("mint-base"), asset("mint-quote")],
  estimator: "fixed-trailing-arithmetic-mean.v1" as const,
  fitting: "none" as const, family: "price-residual-controls.v1" as const,
  trailing_offsets_ms: [1000, 2000],
  mark_max_age_ms: 60000, max_leg_skew_ms: 1000, horizon_ms: 2000,
  embargo_ms: 2000, signal_delay_ms: 1000, initial_quote_raw: "100000000",
  arms: ["sentiment-flow", "price-flow-only", "quote-residual",
    "delayed-residual"] as const,
  stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500",
    "fee2-delay2000"] as const,
  splits: [
    split("train", 0, 100000, [10000]),
    split("calibration", 104000, 204000, [114000]),
    split("test", 208000, 308000, [218000]),
  ],
  shuffle_seed: 1729 as const,
  donor_rule: "strictly-earlier-in-split-semantic-cluster-hash.v1" as const,
  fixed_register_hash: digest(FIXED_REGISTER),
  ...overrides,
});

describe("a causal controls registration split decisions must be in ascending order", () => {
  it("keeps the producer-shaped registration", () => {
    expect(controlsRegistrationSchema.safeParse(registration()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(controlsRegistrationSchema.safeParse(registration({ splits: [split("train", 0, 100000, [10000, 10000]), split("calibration", 104000, 204000, [114000]), split("test", 208000, 308000, [218000])] })).success).toBe(false);
  });
  it("keeps a registration with two ascending train decisions", () => {
    expect(controlsRegistrationSchema.safeParse(registration({ splits: [split("train", 0, 100000, [10000, 20000]), split("calibration", 104000, 204000, [114000]), split("test", 208000, 308000, [218000])] })).success).toBe(true);
  });
});
