import { describe, expect, it } from "vitest";
import {
  RESEARCH_FIXTURE_QUALIFICATION, researchDatasetSchema,
} from "../src/trading/trusted-research-contracts";
const hash = "sha256:" + "a".repeat(64);
const hash2 = "sha256:" + "b".repeat(64);
const asset = (asset_id: string) => ({
  asset_id, chain: "fixture-chain", genesis: "fixture-genesis",
  mint: `mint-${asset_id}`, account_owner: "fixture-owner",
  token_program: "fixture-program", decimals: 6,
  classification: "ordinary" as const,
  issuer_id: null, instrument_id: null, terms_version: null,
});
const partition = (name: "train" | "calibration" | "final",
  overrides: Record<string, unknown> = {}) => ({
  partition: name, plan_id: `plan-${name}`, original_id: `original-${name}`,
  raw_hash: hash, record_hashes: [hash], ...overrides,
});
const dataset = (partitions: unknown) => ({
  version: "spawn.trusted-research-dataset.v1" as const, id: "dataset-1",
  scope: { owner_id: "owner", project_id: "project", room_id: "room" },
  qualification: RESEARCH_FIXTURE_QUALIFICATION,
  allocation_id: hash, producer_policy_hash: hash,
  corpus_id: "authored-paired-corpus-v1" as const, grant_hash: hash,
  state: "sealed" as const, reason: null, seal_at_ms: 4000, manifest_hash: hash,
  partitions,
  assets: [asset("base"), asset("quote")],
  intervals: [
    { start_ms: 0, end_ms: 1000 },
    { start_ms: 1000, end_ms: 2000 },
    { start_ms: 2000, end_ms: 3000 },
  ],
  source_event_ids: ["event-1"],
  untouched_scope: "native_sql_owner_only" as const,
  live_execution_available: false as const,
});
const parts = () => [partition("train"), partition("calibration"), partition("final")];

describe("a research dataset partition original ids must be distinct", () => {
  it("keeps the producer-shaped dataset", () => {
    expect(researchDatasetSchema.safeParse(dataset(parts())).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchDatasetSchema.safeParse(dataset([partition("train"), partition("calibration", { original_id: "original-train" }), partition("final")])).success).toBe(false);
  });
  it("keeps a dataset with renamed distinct original ids", () => {
    expect(researchDatasetSchema.safeParse(dataset([partition("train", { original_id: "original-a" }), partition("calibration", { original_id: "original-b" }), partition("final", { original_id: "original-c" })])).success).toBe(true);
  });
});
