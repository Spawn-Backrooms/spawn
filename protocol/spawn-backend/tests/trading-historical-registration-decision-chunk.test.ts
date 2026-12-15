import { describe, expect, it } from "vitest";
import {
  HISTORICAL_ARMS, HISTORICAL_FAMILY, HISTORICAL_FIXED_RISK,
  HISTORICAL_FIXED_SUCCESS, HISTORICAL_IMPLEMENTATION, HISTORICAL_STRESSES,
  historicalRegistrationSchema,
} from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const asset = (asset_id: string) => ({
  asset_id, chain: "fixture", genesis: "genesis", mint: `mint-${asset_id}`,
  account_owner: "owner", token_program: "program", decimals: 6,
  classification: "ordinary" as const, issuer_id: null,
  instrument_id: null, terms_version: null,
});
const splits = (counts: number[]) => {
  let start = 0;
  return ["train", "calibration", "final"].map((partition, index) => {
    const decisions = Array.from({ length: counts[index] },
      (_, decision) => start + decision * 10000);
    const split = { partition, start_ms: start,
      end_ms: start + counts[index] * 10000 + 100000, decisions };
    start = split.end_ms + 2000;
    return split;
  });
};
const registration = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-registration.v1" as const,
  implementation_version: HISTORICAL_IMPLEMENTATION,
  dataset_id: "dataset-1", dataset_hash: HASH, allocation_id: HASH,
  dataset_version: "trusted_fixture_dataset_v1" as const,
  normalizer_version: "trusted_fixture_normalizer_v1" as const,
  assets: [asset("base"), asset("quote")], source_manifest_hash: HASH,
  partition_record_counts: [10, 10, 10], fixed_register_hash: HASH,
  arms: HISTORICAL_ARMS, stresses: HISTORICAL_STRESSES,
  splits: splits([2, 1, 1]),
  estimator: "fixed-trailing-arithmetic-mean.v1" as const,
  trailing_offsets_ms: [1000, 2000], mark_max_age_ms: 60000,
  max_leg_skew_ms: 1000, label_horizon_ms: 2000, purge_ms: 2000,
  embargo_ms: 2000, semantic_delay_ms: 1000, initial_quote_raw: "100000000",
  valuation_currency: "fixture-usd" as const,
  execution_rule: "explicit-depth-price-fees-and-fill-time.v1" as const,
  cost_rule: "all-attempt-data-model-operating;failed-on-refusal-no-fill;native-on-fill.v1" as const,
  fit_rule: "training-post-attempt-mean-base-weight.v1" as const,
  donor_rule: "strictly-earlier-in-split-semantic-cluster-hash.v1" as const,
  risk_day_rule: "UTC-day-first-scheduled-decision-pre-cost-equity.v1" as const,
  shuffle_seed: 1729 as const, risk: HISTORICAL_FIXED_RISK,
  success: HISTORICAL_FIXED_SUCCESS,
  inference: {
    method: "paired-block-and-whole-cluster.v1" as const, seed: 271828,
    replicates: 1999 as const, minimum_blocks: 20 as const,
    minimum_clusters: 20 as const, chronological_block_decisions: 2,
    dependence: "declared-fixture-stationary-blocks-exchangeable-clusters" as const,
    qualification: "unqualified_fixture" as const, alpha: "0.05" as const,
    quantile: "floor-p-times-n-minus-one" as const,
    centering: "resampled-mean-minus-observed-mean" as const,
    intervals: "union-of-percentile-and-basic-over-both-methods" as const,
    p_value: "one-plus-null-centered-exceedances-over-2000" as const,
    correction: "Holm-complete-family" as const, family: HISTORICAL_FAMILY,
  },
  ...overrides,
});

describe("historical registration decision chunk", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalRegistrationSchema.safeParse(
      registration()).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalRegistrationSchema.safeParse(registration({
      partition_record_counts: [20, 20, 20],
      trailing_offsets_ms: Array.from({ length: 32 },
        (_, index) => 1000 * (index + 1)),
    })).success).toBe(false);
  });
  it("keeps the exact chunk-work boundary and refuses one offset over", () => {
    expect(historicalRegistrationSchema.safeParse(registration({
      partition_record_counts: [48, 48, 48],
      splits: splits([16, 16, 16]),
      trailing_offsets_ms: [1000],
    })).success).toBe(true);
    expect(historicalRegistrationSchema.safeParse(registration({
      partition_record_counts: [48, 48, 48],
      splits: splits([16, 16, 16]),
      trailing_offsets_ms: [1000, 2000],
    })).success).toBe(false);
  });
});
