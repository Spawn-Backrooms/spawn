import { describe, expect, it } from "vitest";
import {
  autonomousStartSchema, DEFAULT_AUTONOMOUS_MANDATE,
} from "../src/trading/autonomous-contracts";
const hash = "sha256:" + "b".repeat(64);
const start = (overrides: Record<string, unknown> = {}) => ({
  expected_room_revision: 1, expected_options_hash: hash,
  mode: "paper" as const, market_id: "market-1",
  strategy_id: "sentiment-flow.v1" as const,
  mandate: DEFAULT_AUTONOMOUS_MANDATE, ...overrides,
});

describe("an autonomous start market id must differ from its expected options hash", () => {
  it("keeps the producer-shaped start", () => {
    expect(autonomousStartSchema.safeParse(start()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousStartSchema.safeParse(start({ market_id: hash })).success).toBe(false);
  });
  it("keeps a start for another strategy with distinct market id and options hash", () => {
    expect(autonomousStartSchema.safeParse(start({ strategy_id: "liquidity-recovery.v1" })).success).toBe(true);
  });
});

describe("an autonomous start market id must differ from its expected options hash (case/label variants)", () => {
  it("refuses the uppercase and bare-digest forms", () => {
    expect(autonomousStartSchema.safeParse(start({ market_id: "SHA256:" + "B".repeat(64) })).success).toBe(false);
    expect(autonomousStartSchema.safeParse(start({ market_id: "B".repeat(64) })).success).toBe(false);
  });
});
