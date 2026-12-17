import { describe, expect, it } from "vitest";
import {
  RESEARCH_FIXTURE_QUALIFICATION, trustedResearchRecordSchema,
} from "../src/trading/trusted-research-contracts";
const hash = "sha256:" + "a".repeat(64);
const original = (overrides: Record<string, unknown> = {}) => ({
  store_id: "store-1", original_id: "original-1", original_hash: hash,
  raw_byte_hash: hash, raw_byte_count: 128, capture_fact_hash: hash,
  ...overrides,
});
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
const scope = (overrides: Record<string, unknown> = {}) => ({
  owner_id: "owner", project_id: "project", room_id: "room", ...overrides,
});
const record = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.trusted-research-record.v1" as const,
  scope: scope(), dataset_id: "dataset-1", partition: "train" as const,
  qualification: RESEARCH_FIXTURE_QUALIFICATION,
  original: original(), source: source(),
  normalizer_version: "trusted_fixture_normalizer_v1" as const,
  dataset_version: "trusted_fixture_dataset_v1" as const,
  id: "record-1", lineage: "lineage-1", revision: 1, previous_hash: null,
  source_event_id: "event-1", source_id: "authored-source",
  clocks: {
    event_at_ms: 1000, asserted_first_seen_at_ms: 1000,
    historical_first_available_at_ms: 1000, available_at_ms: 1000,
    received_at_ms: 1100, recorded_at_ms: 1200, locally_usable_at_ms: 1300,
    effective_from_ms: 1000, expires_at_ms: 9000,
  },
  payload: { kind: "gap" as const,
    interval: { start_ms: 0, end_ms: 1000 }, reason: "gap-1" },
  payload_hash: hash, record_hash: hash, ...overrides,
});

describe("a research record source event id must differ from its scope project id", () => {
  it("keeps the producer-shaped trusted research record", () => {
    expect(trustedResearchRecordSchema.safeParse(record()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(trustedResearchRecordSchema.safeParse(record({ scope: scope({ project_id: "source-event-x" }), source_event_id: "source-event-x" })).success).toBe(false);
  });
  it("keeps a final-partition record with distinct references", () => {
    expect(trustedResearchRecordSchema.safeParse(record({ partition: "final" })).success).toBe(true);
  });
});
