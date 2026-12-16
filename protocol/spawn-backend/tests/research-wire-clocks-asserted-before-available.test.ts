import { describe, expect, it } from "vitest";
import { researchWireRecordSchema } from "../src/trading/trusted-research-contracts";
const record = (clocks: Record<string, unknown> = {}) => ({
  id: "record-1", lineage: "lineage-1", revision: 1, parent_id: null,
  source_event_id: "event-1", source_id: "authored-source",
  clocks: {
    event_at_ms: 1000, asserted_first_seen_at_ms: 1100,
    historical_first_available_at_ms: 1200, available_at_ms: 1300,
    effective_from_ms: 1000, expires_at_ms: 9000, ...clocks,
  },
  payload: {
    kind: "semantic" as const, asset_id: "ordinary-base", direction: 1 as const,
    cluster_id: "cluster-1", origin_id: "origin-1",
    independence_group: "independent-1", text: "Authored fixture text.",
  },
});

describe("research wire clocks must assert first-seen no later than first availability", () => {
  it("keeps the producer-shaped wire record", () => {
    expect(researchWireRecordSchema.safeParse(record()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchWireRecordSchema.safeParse(record({ asserted_first_seen_at_ms: 1250 })).success).toBe(false);
  });
  it("keeps a wire record with no asserted first-seen", () => {
    expect(researchWireRecordSchema.safeParse(record({ asserted_first_seen_at_ms: null })).success).toBe(true);
  });
});
