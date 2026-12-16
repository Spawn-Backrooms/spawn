import { describe, expect, it } from "vitest";
import { registrationSchema } from "../src/trading/causal/domain";
const asset = (mint: string, decimals = 6) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals, issuer: null,
});
const registration = (assets: unknown) => ({
  schema_version: 1 as const, implementation_version: "causal-research.v1" as const,
  dataset_hash: "dataset-hash", assets,
  estimator: "fixed-trailing-arithmetic-mean.v1" as const, fitting: "none" as const,
  trailing_offsets_ms: [1000, 2000],
  mark_max_age_ms: 60000, max_leg_skew_ms: 1000, horizon_ms: 2000,
  embargo_ms: 2000, signal_delay_ms: 1000, initial_quote_raw: "100000000",
  arms: ["sentiment-flow", "quote-residual", "remove-corroboration", "delayed-signal"] as const,
  stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500", "fee2-delay2000"] as const,
  splits: [
    { name: "train" as const, start_ms: 0, end_ms: 100000, decisions: [10000, 30000] },
    { name: "calibration" as const, start_ms: 104000, end_ms: 204000, decisions: [114000] },
    { name: "test" as const, start_ms: 208000, end_ms: 308000, decisions: [218000] },
  ],
});

describe("a causal registration asset pair must name distinct mints", () => {
  it("keeps the producer-shaped registration", () => {
    expect(registrationSchema.safeParse(registration([asset("mint-base"), asset("mint-quote")])).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(registrationSchema.safeParse(registration([asset("mint-base"), asset("mint-base", 8)])).success).toBe(false);
  });
  it("keeps a registration pair with different decimals and distinct mints", () => {
    expect(registrationSchema.safeParse(registration([asset("mint-base", 8), asset("mint-quote")])).success).toBe(true);
  });
  it("refuses one mint padded with blank rendering in both legs", () => {
    expect(registrationSchema.safeParse(
      registration([asset("mint-base"), asset("mint-base\u200b", 8)]),
    ).success).toBe(false);
    expect(registrationSchema.safeParse(
      registration([asset("mint-base"), asset("mint-base ", 8)]),
    ).success).toBe(false);
  });
  it("keeps distinct mints one of which is padded", () => {
    expect(registrationSchema.safeParse(
      registration([asset("mint-base\u200b"), asset("mint-quote")]),
    ).success).toBe(true);
  });
});
