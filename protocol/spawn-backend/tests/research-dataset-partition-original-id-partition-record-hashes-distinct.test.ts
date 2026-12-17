import { describe, expect, it } from "vitest";
import {
  RESEARCH_FIXTURE_QUALIFICATION, researchDatasetSchema,
} from "../src/trading/trusted-research-contracts";
const allocationHash = "sha256:" + "a".repeat(64);
const producerHash = "sha256:" + "b".repeat(64);
const grantHash = "sha256:" + "c".repeat(64);
const manifestHash = "sha256:" + "d".repeat(64);
const rawHash = "sha256:" + "e".repeat(64);
const recordHash = "sha256:" + "f".repeat(64);
const asset = (asset_id: string) => ({
  asset_id, chain: "fixture-chain", genesis: "fixture-genesis",
  mint: `mint-${asset_id}`, account_owner: "fixture-owner",
  token_program: "fixture-program", decimals: 6,
  classification: "ordinary" as const,
  issuer_id: null, instrument_id: null, terms_version: null,
});
const partition = (name: "train" | "calibration" | "final",
  overrides: Record<string, unknown> = {}) => ({
  partition: name, plan_id: `plan-${name}`,
  original_id: `original-${name}`, raw_hash: rawHash,
  record_hashes: [recordHash], ...overrides,
});
const dataset = (overrides: Record<string, unknown> = {}) => ({
  version: "spawn.trusted-research-dataset.v1" as const, id: "dataset-1",
  scope: { owner_id: "owner", project_id: "project", room_id: "room" },
  qualification: RESEARCH_FIXTURE_QUALIFICATION,
  allocation_id: allocationHash, producer_policy_hash: producerHash,
  corpus_id: "authored-paired-corpus-v1" as const, grant_hash: grantHash,
  state: "sealed" as const, reason: null, seal_at_ms: 4000,
  manifest_hash: manifestHash,
  partitions: [partition("train"), partition("calibration"), partition("final")],
  assets: [asset("base"), asset("quote")],
  intervals: [
    { start_ms: 0, end_ms: 1000 }, { start_ms: 1000, end_ms: 2000 },
    { start_ms: 2000, end_ms: 3000 },
  ],
  source_event_ids: ["event-1"],
  untouched_scope: "native_sql_owner_only" as const,
  live_execution_available: false as const, ...overrides,
});

describe("a research dataset partition original id must differ from its partition record hashes", () => {
  it("keeps the producer-shaped dataset", () => {
    expect(researchDatasetSchema.safeParse(dataset()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchDatasetSchema.safeParse(dataset({ partitions: [partition("train", { original_id: recordHash }), partition("calibration"), partition("final")] })).success).toBe(false);
  });
  it("keeps a collecting dataset with distinct ids and hashes", () => {
    expect(researchDatasetSchema.safeParse(dataset({ state: "collecting", seal_at_ms: null, manifest_hash: null })).success).toBe(true);
  });
});

describe("cross-partition refusal", () => {
  it("refuses a train id equal to a calibration record hash", () => {
    const trainRecord = "sha256:" + "1".repeat(64);
    const calibrationRecord = "sha256:" + "2".repeat(64);
    const finalRecord = "sha256:" + "3".repeat(64);
    expect(researchDatasetSchema.safeParse(dataset({ partitions: [
      partition("train", { original_id: calibrationRecord, record_hashes: [trainRecord] }),
      partition("calibration", { record_hashes: [calibrationRecord] }),
      partition("final", { record_hashes: [finalRecord] }),
    ] })).success).toBe(false);
  });
});
