import { describe, expect, it } from "vitest";
import {
  digest,
  validate,
  type Dataset,
  type Registration,
} from "../src/trading/causal/domain";

const asset = (chain: string, mint: string, decimals = 6) => ({
  chain, mint, token_program: "fixture-program", decimals, issuer: null,
});
const dataset = (assets: ReturnType<typeof asset>[]) => ({
  schema_version: 1 as const,
  classification: "authored_synthetic" as const,
  fixture: "fixture-1", source_version: "v1", permissions: "declared",
  assets,
  conditions: {
    spread_bps: 10, impact_bps: 10, trading_fee_bps: 10,
    execution_fee_quote_raw: "1", quote_lifetime_ms: 5000,
    stock_session_available: true,
  },
  records: [],
  execution_tape: [],
}) as unknown as Dataset;
const registration = (d: Dataset) => ({
  schema_version: 1 as const,
  implementation_version: "causal-research.v1" as const,
  dataset_hash: digest(d),
  assets: d.assets,
  estimator: "fixed-trailing-arithmetic-mean.v1" as const,
  fitting: "none" as const,
  trailing_offsets_ms: [1000],
  mark_max_age_ms: 60000, max_leg_skew_ms: 1000, horizon_ms: 0,
  embargo_ms: 0, signal_delay_ms: 1000, initial_quote_raw: "100000000",
  arms: ["sentiment-flow", "quote-residual", "remove-corroboration",
    "delayed-signal"] as const,
  stress: ["fee1-delay500", "fee1-delay2000", "fee2-delay500",
    "fee2-delay2000"] as const,
  splits: [
    { name: "train" as const, start_ms: 0, end_ms: 10000, decisions: [1000] },
    { name: "calibration" as const, start_ms: 10000, end_ms: 20000, decisions: [11000] },
    { name: "test" as const, start_ms: 20000, end_ms: 30000, decisions: [21000] },
  ],
}) as unknown as Registration;

describe("causal asset pins", () => {
  it("treats a colon shifted between chain and mint as two assets", () => {
    const d = dataset([asset("a:b", "c"), asset("a", "b:c")]);
    expect(() => validate(d, registration(d))).not.toThrow();
  });

  it("still refuses one chain and mint pinned at two scales", () => {
    const d = dataset([asset("chain", "mint", 6), asset("chain", "mint", 9)]);
    expect(() => validate(d, registration(d))).toThrow("ASSET_AMBIGUITY");
  });
});
