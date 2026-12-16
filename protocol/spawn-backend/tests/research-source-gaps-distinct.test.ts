import { describe, expect, it } from "vitest";
import { researchSourceSchema } from "../src/trading/trusted-research-contracts";
const hash = "sha256:" + "a".repeat(64);
const source = (overrides: Record<string, unknown> = {}) => ({
  provider_id: "authored_observation_fixture" as const,
  account_ref: "fixture_account" as const,
  account_authentication: "unqualified_fixture" as const,
  destination_profile_id: "fixture_local_observation_v1" as const,
  operation_id: "read_authored_observation_v1" as const,
  producer_policy_hash: hash, request_hash: hash, receipt_id: null,
  rights_hash: hash, rights_version: 1,
  source_universe: ["source-1", "source-2"], source_universe_hash: hash,
  gaps: ["missing venue"], exclusions: ["stale feed"], ...overrides,
});

describe("a research source must declare each gap once", () => {
  it("keeps the producer-shaped source", () => {
    expect(researchSourceSchema.safeParse(source()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchSourceSchema.safeParse(source({ gaps: ["missing venue", "missing venue"] })).success).toBe(false);
  });
  it("keeps a source with no declared gaps", () => {
    expect(researchSourceSchema.safeParse(source({ gaps: [] })).success).toBe(true);
  });
  it("refuses one gap declared twice under spacing variants", () => {
    expect(researchSourceSchema.safeParse(
      source({ gaps: ["missing venue", "missing  venue "] }),
    ).success).toBe(false);
  });
});
