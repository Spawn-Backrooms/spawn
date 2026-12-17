import { describe, expect, it } from "vitest";
import { stockIssuerEvidenceSchema } from "../src/stock-assets/contracts";
const profile = {
  extensions: [] as string[], mint_authority: null, freeze_authority: null,
  metadata_pointer_authority: null, metadata_address: null,
  token_metadata_update_authority: null, permanent_delegate: null,
  scaled_ui_amount_authority: null, pausable_authority: null,
  transfer_hook_authority: null, transfer_hook_program: null,
  confidential_transfer_authority: null,
  confidential_transfer_auto_approve_new_accounts: null,
  confidential_transfer_auditor_elgamal_pubkey: null, default_account_state: null,
};
const identity = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta" as const, mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  issuer_id: "issuer-1", instrument_id: "spyx", ...overrides,
});
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const issuerEvidence = (overrides: Record<string, unknown> = {}) => ({
  identity: identity(), token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8,
  terms_version: "terms-1", deployment_status: "active" as const,
  evidence_kind: "synthetic_fixture" as const,
  observed_at_ms: 1000, expires_at_ms: 2000,
  evidence_ref: "issuer-evidence-1", ...overrides,
});

describe("a stock issuer evidence evidence ref must differ from its mint", () => {
  it("keeps the producer-shaped issuer evidence", () => {
    expect(stockIssuerEvidenceSchema.safeParse(issuerEvidence()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockIssuerEvidenceSchema.safeParse(issuerEvidence({ evidence_ref: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" })).success).toBe(false);
  });
  it("keeps an inactive issuer evidence row with distinct identity ids", () => {
    expect(stockIssuerEvidenceSchema.safeParse(issuerEvidence({ deployment_status: "inactive" as const })).success).toBe(true);
  });
});

describe("padded and invisibly suffixed spellings of the mint", () => {
  it("refuses the space-padded mint as evidence ref", () => {
    expect(stockIssuerEvidenceSchema.safeParse(issuerEvidence({
      evidence_ref: " XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W ",
    })).success).toBe(false);
  });
  it("refuses the mint with a zero-width joiner suffix as evidence ref", () => {
    expect(stockIssuerEvidenceSchema.safeParse(issuerEvidence({
      evidence_ref: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W\u200D",
    })).success).toBe(false);
  });
  it("keeps a distinct evidence ref with internal spacing", () => {
    expect(stockIssuerEvidenceSchema.safeParse(issuerEvidence({
      evidence_ref: "issuer evidence 1",
    })).success).toBe(true);
  });
});
