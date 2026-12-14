import { describe, expect, it } from "vitest";
import {
  HISTORICAL_FAMILY, historicalInferenceSchema,
} from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const ratio = (numerator: string, denominator: string) => ({ numerator, denominator });
const unavailable = (overrides: Record<string, unknown> = {}) => ({
  id: HISTORICAL_FAMILY[0], status: "unavailable" as const,
  reason: "HISTORICAL_X", pair_hash: HASH,
  observations: 0, blocks: 0, clusters: 0, observed_mean: null,
  block_percentile: null, block_basic: null, cluster_percentile: null,
  cluster_basic: null, conservative_union: null, block_p: null,
  cluster_p: null, conservative_p: null, holm_adjusted_p: null,
  inference_qualification: "unavailable" as const,
  economic_claim: "unavailable" as const, ...overrides,
});
const paired = (reason: string, overrides: Record<string, unknown> = {}) =>
  unavailable({ reason, observations: 20, blocks: 20, clusters: 20,
    observed_mean: ratio("1", "1000"), ...overrides });
const running = (result: unknown) => ({
  version: "spawn.historical-inference.v1" as const, registration_hash: HASH,
  cells_hash: HASH, state: "running" as const, contrast_index: 1, replicate: 0,
  rng_state: 1,
  block: { lower: [], upper: [], exceedances: 0 },
  cluster: { lower: [], upper: [], exceedances: 0 },
  results: [result], reason: null,
  qualification: "synthetic_descriptive_only" as const,
  inference_qualification: "unavailable" as const,
  economic_claim: "unavailable" as const, live_execution_available: false as const,
});

describe("historical contrast post-pairing observations", () => {
  it("keeps a dependence refusal beside its pairing", () => {
    expect(historicalInferenceSchema.safeParse(running(
      paired("HISTORICAL_DEPENDENCE_UNAVAILABLE"))).success).toBe(true);
  });
  it("refuses a dependence refusal with no observations", () => {
    expect(historicalInferenceSchema.safeParse(running(unavailable({
      reason: "HISTORICAL_DEPENDENCE_UNAVAILABLE",
    }))).success).toBe(false);
  });
});
