import { describe, expect, it } from "vitest";
import { researchClocksSchema } from "../src/trading/trusted-research-contracts";
const clocks = (overrides: Record<string, unknown> = {}) => ({
  event_at_ms: 1000, asserted_first_seen_at_ms: 1100,
  historical_first_available_at_ms: 1200, available_at_ms: 1300,
  received_at_ms: 1400, recorded_at_ms: 1500, locally_usable_at_ms: 1600,
  effective_from_ms: 1000, expires_at_ms: 9000, ...overrides,
});

describe("research clocks must assert first-seen no later than first availability", () => {
  it("keeps the producer-shaped clocks", () => {
    expect(researchClocksSchema.safeParse(clocks()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchClocksSchema.safeParse(clocks({ asserted_first_seen_at_ms: 1250 })).success).toBe(false);
  });
  it("keeps clocks with no asserted first-seen", () => {
    expect(researchClocksSchema.safeParse(clocks({ asserted_first_seen_at_ms: null })).success).toBe(true);
  });
});
