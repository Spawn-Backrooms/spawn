import { describe, expect, it } from "vitest";
import {
  RESEARCH_FIXTURE_QUALIFICATION,
  researchDatasetSchema,
} from "../src/trading/trusted-research-contracts";

const hash = "sha256:" + "a".repeat(64);
const asset = (asset_id: string) => ({
  asset_id,
  chain: "fixture-chain",
  genesis: "fixture-genesis",
  mint: `mint-${asset_id}`,
  account_owner: "fixture-owner",
  token_program: "fixture-program",
  decimals: 6,
  classification: "ordinary" as const,
  issuer_id: null,
  instrument_id: null,
  terms_version: null,
});
const partition = (name: "train" | "calibration" | "final") => ({
  partition: name,
  plan_id: `plan-${name}`,
  original_id: `original-${name}`,
  raw_hash: hash,
  record_hashes: [hash],
});
const dataset = () => ({
  version: "spawn.trusted-research-dataset.v1" as const,
  id: "dataset-1",
  scope: { owner_id: "owner", project_id: "project", room_id: "room" },
  qualification: RESEARCH_FIXTURE_QUALIFICATION,
  allocation_id: hash,
  producer_policy_hash: hash,
  corpus_id: "authored-paired-corpus-v1" as const,
  grant_hash: hash,
  state: "sealed" as const,
  reason: null,
  seal_at_ms: 4000,
  manifest_hash: hash,
  partitions: [partition("train"), partition("calibration"), partition("final")],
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

describe("research dataset partition and asset identity", () => {
  it("accepts one train, calibration and final partition in order", () => {
    expect(researchDatasetSchema.safeParse(dataset()).success).toBe(true);
  });

  it("rejects a repeated partition that leaves another partition absent", () => {
    const value = dataset();
    value.partitions[1] = partition("train");
    value.partitions[2] = partition("train");
    expect(researchDatasetSchema.safeParse(value).success).toBe(false);
  });

  it("rejects partitions reordered against the positional intervals", () => {
    const value = dataset();
    value.partitions = [partition("final"), partition("train"), partition("calibration")];
    expect(researchDatasetSchema.safeParse(value).success).toBe(false);
  });

  it("returns a validation failure, not a throw, for a short partition list", () => {
    for (const partitions of [[], [partition("train")], [partition("train"), partition("calibration")]]) {
      const value = { ...dataset(), partitions };
      let result: ReturnType<typeof researchDatasetSchema.safeParse> | undefined;
      expect(() => { result = researchDatasetSchema.safeParse(value); }).not.toThrow();
      expect(result?.success).toBe(false);
    }
  });

  it("rejects the same asset in both tuple slots", () => {
    const value = dataset();
    value.assets = [asset("base"), asset("base")];
    expect(researchDatasetSchema.safeParse(value).success).toBe(false);
  });
});
