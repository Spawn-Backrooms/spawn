import { describe, expect, it } from "vitest";
import { stockMintEvidenceSchema } from "../src/stock-assets/contracts";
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
const mintEvidence = (overrides: Record<string, unknown> = {}) => ({
  identity: identity(), token_program: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", decimals: 8,
  control_profile: profile,
  multiplier: { active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 0 }, pending: null },
  initialized: true, executable: true, is_native: false,
  transfers_paused: false, commitment: "finalized" as const,
  observed_slot: 42, genesis_hash: MAINNET_GENESIS,
  evidence_kind: "synthetic_fixture" as const,
  observed_at_ms: 1000, expires_at_ms: 2000,
  evidence_ref: "mint-evidence-1", ...overrides,
});

describe("a stock mint evidence instrument id must differ from its genesis hash", () => {
  it("keeps the producer-shaped mint evidence", () => {
    expect(stockMintEvidenceSchema.safeParse(mintEvidence()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockMintEvidenceSchema.safeParse(mintEvidence({ identity: identity({ instrument_id: MAINNET_GENESIS }) })).success).toBe(false);
  });
  it("keeps devnet mint evidence with distinct identity ids", () => {
    expect(stockMintEvidenceSchema.safeParse(mintEvidence({ identity: identity({ chain: "solana:devnet" }), genesis_hash: DEVNET_GENESIS })).success).toBe(true);
  });
});
