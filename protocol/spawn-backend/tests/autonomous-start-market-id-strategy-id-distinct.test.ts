import { describe, expect, it } from "vitest";
import { autonomousStartSchema, DEFAULT_AUTONOMOUS_MANDATE } from "../src/trading/autonomous-contracts";
const start = (overrides: Record<string, unknown> = {}) => ({
  expected_room_revision: 1,
  expected_options_hash: `sha256:${"a".repeat(64)}`,
  mode: "paper" as const, market_id: "market-1",
  strategy_id: "sentiment-flow.v1" as const,
  mandate: DEFAULT_AUTONOMOUS_MANDATE, ...overrides,
});

describe("an autonomous start market id must differ from its strategy id", () => {
  it("keeps the producer-shaped autonomous start", () => {
    expect(autonomousStartSchema.safeParse(start()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousStartSchema.safeParse(start({ market_id: "sentiment-flow.v1" })).success).toBe(false);
  });
  it("keeps an autonomous start on another strategy with a distinct market id", () => {
    expect(autonomousStartSchema.safeParse(start({ strategy_id: "liquidity-recovery.v1" as const })).success).toBe(true);
  });
});
