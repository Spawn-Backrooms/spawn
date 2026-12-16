import { describe, expect, it } from "vitest";
import {
  autonomousMandateSchema, DEFAULT_AUTONOMOUS_MANDATE,
} from "../src/trading/autonomous-contracts";
const mandate = (overrides: Record<string, unknown> = {}) => ({
  ...DEFAULT_AUTONOMOUS_MANDATE, ...overrides,
});

describe("an autonomous mandate daily loss must not exceed its max position", () => {
  it("keeps the producer-shaped mandate", () => {
    expect(autonomousMandateSchema.safeParse(mandate()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(autonomousMandateSchema.safeParse(mandate({ daily_loss_bps: 1000, max_position_bps: 900, target_weight_bps: 900, max_order_bps: 900 })).success).toBe(false);
  });
  it("keeps a daily loss cap equal to the max position", () => {
    expect(autonomousMandateSchema.safeParse(mandate({ daily_loss_bps: 1000, max_position_bps: 1000, target_weight_bps: 1000, max_order_bps: 1000 })).success).toBe(true);
  });
});
