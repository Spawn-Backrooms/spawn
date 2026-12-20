import { describe, expect, it } from "vitest";
import {
  indexAllocationDefinition,
  paperStrategyDefinition,
} from "../src/trading/contracts";

const definition = () =>
  indexAllocationDefinition({
    chain: "solana:mainnet-beta",
    mint: "mint-1",
    issuer_id: "issuer-1",
    instrument_id: "instrument-1",
  });

describe("paper strategy simulation latency vs mark age", () => {
  it("accepts the default definition and latency equal to the mark age", () => {
    expect(paperStrategyDefinition.safeParse(definition()).success).toBe(true);
    expect(
      paperStrategyDefinition.safeParse({
        ...definition(),
        simulation_latency_ms: 10_000,
        mark_max_age_ms: 10_000,
      }).success,
    ).toBe(true);
  });

  it("rejects latency beyond the mark age: the fill mark is always stale", () => {
    // settle() re-checks the decision snapshot's mark for freshness at the
    // fill observation time, which is at least decision + latency, while
    // the mark was observed no later than the decision. With latency
    // greater than mark_max_age_ms that check can never pass, so every
    // accepted order ends in no_fill.
    expect(
      paperStrategyDefinition.safeParse({
        ...definition(),
        simulation_latency_ms: 10_001,
        mark_max_age_ms: 10_000,
      }).success,
    ).toBe(false);
    expect(
      paperStrategyDefinition.safeParse({
        ...definition(),
        simulation_latency_ms: 60_000,
        mark_max_age_ms: 1_000,
      }).success,
    ).toBe(false);
  });
});
