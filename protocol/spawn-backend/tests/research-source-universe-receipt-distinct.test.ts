import { describe, expect, it } from "vitest";
import { researchSourceSchema } from "../src/trading/trusted-research-contracts";
const hash = "sha256:" + "a".repeat(64);
const source = (overrides: Record<string, unknown> = {}) => ({
  provider_id: "authored_observation_fixture" as const,
  account_ref: "fixture_account" as const,
  account_authentication: "unqualified_fixture" as const,
  destination_profile_id: "fixture_local_observation_v1" as const,
  operation_id: "read_authored_observation_v1" as const,
  producer_policy_hash: hash, request_hash: hash, receipt_id: "receipt-1",
  rights_hash: hash, rights_version: 1, source_universe: ["event-1"],
  source_universe_hash: hash, gaps: [], exclusions: [], ...overrides,
});

describe("a research source universe must not list its receipt id", () => {
  it("keeps the producer-shaped research source", () => {
    expect(researchSourceSchema.safeParse(source()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchSourceSchema.safeParse(source({ source_universe: ["event-1", "receipt-1"] })).success).toBe(false);
  });
  it("keeps a source universe listing two source events", () => {
    expect(researchSourceSchema.safeParse(source({ source_universe: ["event-1", "event-2"] })).success).toBe(true);
  });
});
