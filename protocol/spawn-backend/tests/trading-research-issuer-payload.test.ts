import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";

const base = {
  kind: "issuer",
  asset_id: "stock-quote",
  active: true,
  backing_transfers_to_pair: false,
} as const;
const issuer = {
  issuer_id: "fixture-issuer",
  instrument_id: "fixture-stock",
  terms_version: "fixture-terms-v1",
};
const noIssuer = { issuer_id: null, instrument_id: null, terms_version: null };

describe("research issuer payload applicability", () => {
  it("accepts the two coherent applicability shapes", () => {
    expect(
      researchPayloadSchema.safeParse({
        ...base,
        applicability: "applicable",
        ...issuer,
      }).success,
    ).toBe(true);
    expect(
      researchPayloadSchema.safeParse({
        ...base,
        applicability: "ordinary_inapplicable",
        ...noIssuer,
      }).success,
    ).toBe(true);
  });

  it("rejects an applicable issuer record naming no issuer", () => {
    // researchAssetSchema already binds classification to these fields;
    // the payload variant must bind applicability the same way, or an
    // "applicable" record with no issuer, instrument, or terms is a
    // serialized record the resolver can never accept.
    expect(
      researchPayloadSchema.safeParse({
        ...base,
        applicability: "applicable",
        ...noIssuer,
      }).success,
    ).toBe(false);
    for (const field of Object.keys(issuer) as (keyof typeof issuer)[]) {
      expect(
        researchPayloadSchema.safeParse({
          ...base,
          applicability: "applicable",
          ...issuer,
          [field]: null,
        }).success,
      ).toBe(false);
    }
  });

  it("rejects an ordinary-inapplicable record carrying issuer identity", () => {
    expect(
      researchPayloadSchema.safeParse({
        ...base,
        applicability: "ordinary_inapplicable",
        ...issuer,
      }).success,
    ).toBe(false);
    for (const field of Object.keys(issuer) as (keyof typeof issuer)[]) {
      expect(
        researchPayloadSchema.safeParse({
          ...base,
          applicability: "ordinary_inapplicable",
          ...noIssuer,
          [field]: issuer[field],
        }).success,
      ).toBe(false);
    }
  });
});
