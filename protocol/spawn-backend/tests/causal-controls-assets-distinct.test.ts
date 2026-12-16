import { describe, expect, it } from "vitest";
import {
  controlsRegistrationSchema, FIXED_REGISTER,
} from "../src/trading/causal/controls-domain";
import { digest } from "../src/trading/causal/domain";
const asset = (mint: string, chain = "fixture-chain") => ({
  chain, mint, token_program: "fixture-program", decimals: 6, issuer: null,
});
const registration = (assets: unknown) => ({
  schema_version: 1 as const,
  implementation_version: "causal-controls.v2" as const,
  dataset_hash: "dataset-hash", assets,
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
    { name: "train" as const, start_ms: 0, end_ms: 100000, decisions: [10000] },
    { name: "calibration" as const, start_ms: 104000, end_ms: 204000, decisions: [114000] },
    { name: "test" as const, start_ms: 208000, end_ms: 308000, decisions: [218000] },
  ],
  shuffle_seed: 1729 as const,
  donor_rule: "strictly-earlier-in-split-semantic-cluster-hash.v1" as const,
  fixed_register_hash: digest(FIXED_REGISTER),
});

describe("a causal controls registration asset pair must be distinct", () => {
  it("keeps the producer-shaped registration", () => {
    expect(controlsRegistrationSchema.safeParse(registration([asset("mint-base"), asset("mint-quote")])).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(controlsRegistrationSchema.safeParse(registration([asset("mint-base"), asset("mint-base")])).success).toBe(false);
  });
  it("keeps a registration pair on another shared chain", () => {
    expect(controlsRegistrationSchema.safeParse(registration([asset("mint-base", "other-chain"), asset("mint-quote", "other-chain")])).success).toBe(true);
  });
  it("refuses one mint in both legs under distinct spellings", () => {
    expect(controlsRegistrationSchema.safeParse(
      registration([asset("mint-base"), { ...asset("mint-base"), decimals: 8 }]),
    ).success).toBe(false);
    expect(controlsRegistrationSchema.safeParse(
      registration([asset("mint-base"), asset("mint-base\u200b")]),
    ).success).toBe(false);
  });
  it("keeps distinct mints one of which is padded", () => {
    expect(controlsRegistrationSchema.safeParse(
      registration([asset("mint-base\u200b"), asset("mint-quote")]),
    ).success).toBe(true);
  });
});
