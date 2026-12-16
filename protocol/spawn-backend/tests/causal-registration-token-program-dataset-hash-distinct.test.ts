import { describe, expect, it } from "vitest";
import { registrationSchema } from "../src/trading/causal/domain";
const asset = (mint: string, overrides: Record<string, unknown> = {}) => ({
  chain: "fixture-chain", mint, token_program: "fixture-program",
  decimals: 6, issuer: null, ...overrides,
});
const registration = (overrides: Record<string, unknown> = {}) => ({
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
  ...overrides,
});

describe("a causal registration asset token program must differ from its dataset hash", () => {
  it("keeps the producer-shaped registration", () => {
    expect(registrationSchema.safeParse(registration()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(registrationSchema.safeParse(registration({ assets: [asset("mint-base", { token_program: "dataset-hash" }), asset("mint-quote", { token_program: "dataset-hash" })] })).success).toBe(false);
  });
  it("keeps a registration with one trailing offset and distinct asset fields", () => {
    expect(registrationSchema.safeParse(registration({ trailing_offsets_ms: [1000] })).success).toBe(true);
  });
});

describe("a causal registration asset token program must differ from its dataset hash (case/label variants)", () => {
  it("refuses the uppercase and bare-digest forms", () => {
    expect(registrationSchema.safeParse(registration({ dataset_hash: "sha256:" + "a".repeat(64), assets: [asset("mint-base", { token_program: "SHA256:" + "A".repeat(64) }), asset("mint-quote", { token_program: "SHA256:" + "A".repeat(64) })] })).success).toBe(false);
    expect(registrationSchema.safeParse(registration({ dataset_hash: "sha256:" + "a".repeat(64), assets: [asset("mint-base", { token_program: "A".repeat(64) }), asset("mint-quote", { token_program: "A".repeat(64) })] })).success).toBe(false);
  });
});
