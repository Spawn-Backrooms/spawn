import { describe, expect, it } from "vitest";
import {
  researchPayloadSchema,
  researchSourceSchema,
} from "../src/trading/trusted-research-contracts";

const hash = `sha256:${"a".repeat(64)}`;
const semantic = {
  kind: "semantic" as const,
  asset_id: "asset_1",
  direction: 1 as const,
  cluster_id: "cluster_1",
  origin_id: "origin_1",
  independence_group: "group_1",
  text: "visible observation",
};
const source = {
  provider_id: "authored_observation_fixture" as const,
  account_ref: "fixture_account" as const,
  account_authentication: "unqualified_fixture" as const,
  destination_profile_id: "fixture_local_observation_v1" as const,
  operation_id: "read_authored_observation_v1" as const,
  producer_policy_hash: hash,
  request_hash: hash,
  receipt_id: null,
  rights_hash: hash,
  rights_version: 1,
  source_universe: [],
  source_universe_hash: hash,
  gaps: ["missing venue"],
  exclusions: ["stale feed"],
};

describe("trusted research lone combining marks", () => {
  it("refuses semantic text, gaps and exclusions of only lone marks", () => {
    for (const lone of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(
        researchPayloadSchema.safeParse({ ...semantic, text: lone }).success,
      ).toBe(false);
      expect(
        researchSourceSchema.safeParse({ ...source, gaps: [lone] }).success,
      ).toBe(false);
      expect(
        researchSourceSchema.safeParse({ ...source, exclusions: [lone] })
          .success,
      ).toBe(false);
    }
  });

  it("keeps marks attached to a base character", () => {
    expect(
      researchPayloadSchema.safeParse({ ...semantic, text: "Cafe\u0301" })
        .success,
    ).toBe(true);
    expect(
      researchSourceSchema.safeParse({ ...source, gaps: ["1\u20e3"] })
        .success,
    ).toBe(true);
  });
});
