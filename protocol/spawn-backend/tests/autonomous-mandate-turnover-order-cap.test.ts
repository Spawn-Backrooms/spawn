import { describe, expect, it } from "vitest";
import {
  autonomousMandateSchema, DEFAULT_AUTONOMOUS_MANDATE,
} from "../src/trading/autonomous-contracts";
const mandate = (overrides: Record<string, unknown> = {}) => ({
  ...DEFAULT_AUTONOMOUS_MANDATE, ...overrides,
});

describe("an autonomous mandate daily turnover must cover its max order", () => {
  it("keeps the producer-shaped mandate", () => {
    expect(autonomousMandateSchema.safeParse(mandate()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousMandateSchema.safeParse(mandate({ daily_turnover_bps: 2499 })).success).toBe(false);
  });
  it("keeps a daily turnover cap equal to the max order", () => {
    expect(autonomousMandateSchema.safeParse(mandate({ daily_turnover_bps: 2500 })).success).toBe(true);
  });
});
