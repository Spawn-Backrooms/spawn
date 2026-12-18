import { describe, expect, it } from "vitest";
import {
  RESEARCH_FIXTURE_QUALIFICATION, trustedResearchRecordSchema,
} from "../src/trading/trusted-research-contracts";
const originalHash = "sha256:" + "a".repeat(64);
const rawByteHash = "sha256:" + "b".repeat(64);
const captureHash = "sha256:" + "c".repeat(64);
const payloadHash = "sha256:" + "d".repeat(64);
const recordHash = "sha256:" + "e".repeat(64);
const record = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.trusted-research-record.v1" as const,
  scope: { owner_id: "owner", project_id: "project", room_id: "room" },
  dataset_id: "dataset-1", partition: "train" as const,
  qualification: RESEARCH_FIXTURE_QUALIFICATION,
  original: { store_id: "store-1", original_id: "original-1",
    original_hash: originalHash, raw_byte_hash: rawByteHash,
    raw_byte_count: 128, capture_fact_hash: captureHash },
  source: { provider_id: "authored_observation_fixture" as const,
    account_ref: "fixture_account" as const,
    account_authentication: "unqualified_fixture" as const,
    destination_profile_id: "fixture_local_observation_v1" as const,
    operation_id: "read_authored_observation_v1" as const,
    producer_policy_hash: "sha256:" + "f".repeat(64),
    request_hash: "sha256:" + "0".repeat(64), receipt_id: "receipt-1",
    rights_hash: "sha256:" + "1".repeat(64), rights_version: 1,
    source_universe: ["event-1"],
    source_universe_hash: "sha256:" + "2".repeat(64),
    gaps: [], exclusions: [] },
  normalizer_version: "trusted_fixture_normalizer_v1" as const,
  dataset_version: "trusted_fixture_dataset_v1" as const,
  id: "record-1", lineage: "lineage-1", revision: 1, previous_hash: null,
  source_event_id: "event-1", source_id: "authored-source",
  clocks: { event_at_ms: 1000, asserted_first_seen_at_ms: 1000,
    historical_first_available_at_ms: 1000, available_at_ms: 1000,
    received_at_ms: 1000, recorded_at_ms: 1000, locally_usable_at_ms: 1000,
    effective_from_ms: 1000, expires_at_ms: 9000 },
  payload: { kind: "venue" as const, asset_id: "base", venue_id: "fixture-venue" },
  payload_hash: payloadHash, record_hash: recordHash, ...overrides,
});

describe("a research record source receipt id must differ from its source producer policy hash", () => {
  it("keeps the producer-shaped record", () => {
    expect(trustedResearchRecordSchema.safeParse(record()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(trustedResearchRecordSchema.safeParse(record({ source: { provider_id: "authored_observation_fixture" as const, account_ref: "fixture_account" as const, account_authentication: "unqualified_fixture" as const, destination_profile_id: "fixture_local_observation_v1" as const, operation_id: "read_authored_observation_v1" as const, producer_policy_hash: "sha256:" + "f".repeat(64), request_hash: "sha256:" + "0".repeat(64), receipt_id: "sha256:" + "f".repeat(64), rights_hash: "sha256:" + "1".repeat(64), rights_version: 1, source_universe: ["event-1"], source_universe_hash: "sha256:" + "2".repeat(64), gaps: [], exclusions: [] } })).success).toBe(false);
  });
  it("keeps a later revision naming its previous hash", () => {
    expect(trustedResearchRecordSchema.safeParse(record({ revision: 2, previous_hash: "sha256:" + "9".repeat(64) })).success).toBe(true);
  });
});

describe("case-variant refusal", () => {
  it("refuses an uppercase spelling of the source producer policy hash as the record source receipt id", () => {
    expect(trustedResearchRecordSchema.safeParse(record({ source: { provider_id: "authored_observation_fixture" as const, account_ref: "fixture_account" as const, account_authentication: "unqualified_fixture" as const, destination_profile_id: "fixture_local_observation_v1" as const, operation_id: "read_authored_observation_v1" as const, producer_policy_hash: "sha256:" + "f".repeat(64), request_hash: "sha256:" + "0".repeat(64), receipt_id: ("sha256:" + "f".repeat(64)).toUpperCase(), rights_hash: "sha256:" + "1".repeat(64), rights_version: 1, source_universe: ["event-1"], source_universe_hash: "sha256:" + "2".repeat(64), gaps: [], exclusions: [] } })).success).toBe(false);
  });
});
