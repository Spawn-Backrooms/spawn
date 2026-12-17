import { describe, expect, it } from "vitest";
import { reviewedStockRegistryEntrySchema } from "../src/stock-assets/contracts";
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
const registryEntry = (overrides: Record<string, unknown> = {}) => ({
  status: "reviewed" as const, identity: identity({ instrument_id: "inst-1" }),
  version: "v1", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", decimals: 8,
  control_profile: profile, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, pump_program: "So11111111111111111111111111111111111111112",
  pump_global: MAINNET_GENESIS, pump_quote_control: MAINNET_GENESIS,
  max_issuer_age_ms: 60000, max_chain_age_ms: 30000,
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref: "ref-1", ...overrides,
});

describe("a stock registry issuer id must differ from its token program", () => {
  it("keeps the producer-shaped reviewed registry entry", () => {
    expect(reviewedStockRegistryEntrySchema.safeParse(registryEntry()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(reviewedStockRegistryEntrySchema.safeParse(registryEntry({ identity: identity({ instrument_id: "inst-1", issuer_id: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }) })).success).toBe(false);
  });
  it("keeps a reviewed registry entry with six decimals and distinct identity ids", () => {
    expect(reviewedStockRegistryEntrySchema.safeParse(registryEntry({ decimals: 6 })).success).toBe(true);
  });
});
