import { describe, expect, it } from "vitest";
import {
  stockCandidateSchema,
  stockPumpEvidenceSchema,
  stockRegistryEntrySchema,
  stockUnderlyingReferencePriceSchema,
} from "../src/stock-assets/contracts";

const KEY = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const OTHER_KEY = "11111111111111111111111111111112";
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

function pumpEvidence(overrides: Record<string, unknown> = {}) {
  return {
    identity: {
      chain: "solana:mainnet-beta",
      mint: KEY,
      issuer_id: "issuer-1",
      instrument_id: "instrument-1",
    },
    source: "global",
    admission_account: KEY,
    account_owner: KEY,
    quote_control: null,
    initial_virtual_quote_reserves: "1000",
    admitted: true,
    create_v2_enabled: true,
    creator_fee_enabled: false,
    commitment: "finalized",
    observed_at_ms: 1000,
    expires_at_ms: 2000,
    observed_slot: 42,
    genesis_hash: MAINNET_GENESIS,
    evidence_kind: "synthetic_fixture",
    evidence_ref: "fixture-1",
    ...overrides,
  };
}

describe("stock pump evidence contract", () => {
  it("accepts coherent global and quote-control evidence", () => {
    expect(stockPumpEvidenceSchema.parse(pumpEvidence()).source).toBe("global");
    expect(
      stockPumpEvidenceSchema.parse(
        pumpEvidence({ source: "quote_control", quote_control: KEY }),
      ).source,
    ).toBe("quote_control");
  });

  it("rejects quote_control values that contradict the admission source", () => {
    // The snapshot's pump admission schema already states this rule:
    // global admission has no quote control, and quote-control admission
    // names the admission account itself. Evidence must not accept the
    // contradictory shapes that admission would refuse.
    expect(
      stockPumpEvidenceSchema.safeParse(pumpEvidence({ quote_control: KEY }))
        .success,
    ).toBe(false);
    expect(
      stockPumpEvidenceSchema.safeParse(
        pumpEvidence({ source: "quote_control", quote_control: null }),
      ).success,
    ).toBe(false);
    expect(
      stockPumpEvidenceSchema.safeParse(
        pumpEvidence({ source: "quote_control", quote_control: OTHER_KEY }),
      ).success,
    ).toBe(false);
  });

  it("rejects genesis hashes that are not canonical nonzero 32-byte hashes", () => {
    for (const genesis_hash of [
      "1".repeat(32), // 32 zero bytes
      "z".repeat(44), // decodes to 33 bytes
      "2".repeat(32), // decodes to 23 bytes
    ]) {
      expect(
        stockPumpEvidenceSchema.safeParse(pumpEvidence({ genesis_hash }))
          .success,
      ).toBe(false);
    }
    expect(
      stockPumpEvidenceSchema.safeParse(pumpEvidence()).success,
    ).toBe(true);
  });
});

describe("stock underlying reference price contract", () => {
  const referencePrice = (coefficient: string) => ({
    kind: "underlying_reference",
    identity: {
      chain: "solana:mainnet-beta",
      mint: KEY,
      issuer_id: "issuer-1",
      instrument_id: "instrument-1",
    },
    currency: "USD",
    price: { coefficient, scale: 2 },
    observed_at_ms: 1000,
    expires_at_ms: 2000,
    evidence_ref: "fixture-1",
  });

  it("rejects a zero reference price and accepts a positive one", () => {
    expect(
      stockUnderlyingReferencePriceSchema.safeParse(referencePrice("0"))
        .success,
    ).toBe(false);
    expect(
      stockUnderlyingReferencePriceSchema.safeParse(referencePrice("1"))
        .success,
    ).toBe(true);
  });
});

describe("stock display and evidence text must contain visible text", () => {
  const candidate = (overrides: Record<string, unknown> = {}) => ({
    identity: {
      chain: "solana:mainnet-beta",
      mint: KEY,
      issuer_id: "issuer-1",
      instrument_id: "instrument-1",
    },
    symbol: "ACME",
    name: "Acme Corp",
    admission: "disabled",
    reason: "CURRENT_EVIDENCE_REQUIRED",
    ...overrides,
  });

  it("rejects blank-rendering-only symbol and name, keeps visible text", () => {
    // Whitespace, Braille blank, Hangul fillers, joiners, a control
    // character and a lone surrogate all render as nothing (or as a
    // replacement) in a listing, yet each passed min(1) before.
    for (const blank of ["   ", "\u2800", "\u115F", "\u3164", "\u200C\u200D", "\u0007", "\uD800"]) {
      expect(stockCandidateSchema.safeParse(candidate({ symbol: blank })).success).toBe(false);
      expect(stockCandidateSchema.safeParse(candidate({ name: blank })).success).toBe(false);
    }
    expect(stockCandidateSchema.safeParse(candidate()).success).toBe(true);
    // ZWNJ inside visible Persian text is script shaping, not blankness,
    // and U+11FF renders visibly in isolation.
    expect(
      stockCandidateSchema.safeParse(candidate({ name: "گزارش پژوهش‌گران" })).success,
    ).toBe(true);
    expect(
      stockCandidateSchema.safeParse(candidate({ symbol: "\u11FF" })).success,
    ).toBe(true);
  });

  it("rejects blank-rendering-only evidence references and disabled reasons", () => {
    for (const blank of ["   ", "\u2800", "\u200C\u200D"]) {
      expect(
        stockPumpEvidenceSchema.safeParse(pumpEvidence({ evidence_ref: blank })).success,
      ).toBe(false);
      expect(
        stockRegistryEntrySchema.safeParse({
          status: "disabled",
          identity: candidate().identity,
          reason: blank,
        }).success,
      ).toBe(false);
    }
    expect(stockPumpEvidenceSchema.safeParse(pumpEvidence()).success).toBe(true);
  });
});
