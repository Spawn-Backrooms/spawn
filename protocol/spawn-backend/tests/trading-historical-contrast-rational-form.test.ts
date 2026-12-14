import { describe, expect, it } from "vitest";
import {
  HISTORICAL_FAMILY, historicalInferenceSchema,
} from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const unavailable = (reason: string, overrides: Record<string, unknown> = {}) => ({
  id: HISTORICAL_FAMILY[0], status: "unavailable" as const, reason,
  pair_hash: HASH, observations: 0, blocks: 0, clusters: 0,
  observed_mean: null, block_percentile: null, block_basic: null,
  cluster_percentile: null, cluster_basic: null, conservative_union: null,
  block_p: null, cluster_p: null, conservative_p: null,
  holm_adjusted_p: null, inference_qualification: "unavailable" as const,
  economic_claim: "unavailable" as const, ...overrides,
});
const inference = (reason: string, overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-inference.v1" as const, registration_hash: HASH,
  cells_hash: HASH, state: "running" as const, contrast_index: 1, replicate: 0,
  rng_state: 1, block: { lower: [], upper: [], exceedances: 0 },
  cluster: { lower: [], upper: [], exceedances: 0 },
  results: [unavailable(reason, overrides)], reason: null,
  qualification: "synthetic_descriptive_only" as const,
  inference_qualification: "unavailable" as const,
  economic_claim: "unavailable" as const, live_execution_available: false as const,
});

describe("historical contrast rational form", () => {
  it("keeps the producer-shaped record", () => {
    expect(historicalInferenceSchema.safeParse(
      inference("HISTORICAL_RATIONAL_LIMIT")).success).toBe(true);
  });
  it("refuses the contradictory record", () => {
    expect(historicalInferenceSchema.safeParse(
      inference("HISTORICAL_RATIONAL_LIMIT", {
        observations: 20, blocks: 19, clusters: 20,
        observed_mean: { numerator: "1", denominator: "1000" },
      })).success).toBe(false);
  });
});
