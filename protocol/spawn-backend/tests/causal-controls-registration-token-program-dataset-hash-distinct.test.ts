import { describe, expect, it } from "vitest";
import {
  controlsRegistrationSchema, FIXED_REGISTER,
} from "../src/trading/causal/controls-domain";
import { digest } from "../src/trading/causal/domain";
const asset = (mint: string, overrides: Record<string, unknown> = {}) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals: 6, issuer: null, ...overrides,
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

describe("a causal controls registration asset token program must differ from its dataset hash", () => {
  it("keeps the producer-shaped registration", () => {
    expect(controlsRegistrationSchema.safeParse(registration()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(controlsRegistrationSchema.safeParse(registration({ assets: [asset("mint-base", { token_program: "dataset-hash" }), asset("mint-quote", { token_program: "dataset-hash" })] })).success).toBe(false);
  });
  it("keeps a registration with one trailing offset and distinct asset fields", () => {
    expect(controlsRegistrationSchema.safeParse(registration({ trailing_offsets_ms: [1000] })).success).toBe(true);
  });
});

describe("a causal controls registration asset token program must differ from its dataset hash (case/label variants)", () => {
  it("refuses the uppercase and bare-digest forms", () => {
    expect(controlsRegistrationSchema.safeParse(registration({ dataset_hash: "sha256:" + "a".repeat(64), assets: [asset("mint-base", { token_program: "SHA256:" + "A".repeat(64) }), asset("mint-quote", { token_program: "SHA256:" + "A".repeat(64) })] })).success).toBe(false);
    expect(controlsRegistrationSchema.safeParse(registration({ dataset_hash: "sha256:" + "a".repeat(64), assets: [asset("mint-base", { token_program: "A".repeat(64) }), asset("mint-quote", { token_program: "A".repeat(64) })] })).success).toBe(false);
  });
});
