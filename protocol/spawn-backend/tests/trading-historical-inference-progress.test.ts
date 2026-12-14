import { describe, expect, it } from "vitest";
import { historicalInferenceSchema } from "../src/trading/historical-evaluation-contracts";
const HASH = `sha256:${"a".repeat(64)}`;
const emptyTail = { lower: [], upper: [], exceedances: 0 };
const inference = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.historical-inference.v1" as const, registration_hash: HASH,
  cells_hash: HASH, state: "pending" as const, contrast_index: 0, replicate: 0,
  rng_state: 1, block: emptyTail, cluster: emptyTail, results: [], reason: null,
  qualification: "synthetic_descriptive_only" as const,
  inference_qualification: "unavailable" as const,
  economic_claim: "unavailable" as const, live_execution_available: false as const,
  ...overrides,
});

describe("historical inference running progress", () => {
  it("keeps pending, and running after a replicate", () => {
    expect(historicalInferenceSchema.safeParse(inference()).success).toBe(true);
    const tail = {
      lower: [{ numerator: "1", denominator: "1000" }],
      upper: [{ numerator: "1", denominator: "1000" }], exceedances: 0,
    };
    expect(historicalInferenceSchema.safeParse(inference({
      state: "running", replicate: 1, block: tail, cluster: tail,
    })).success).toBe(true);
  });
  it("refuses a running inference with no result and no replicate", () => {
    expect(historicalInferenceSchema.safeParse(inference({
      state: "running",
    })).success).toBe(false);
  });
});
