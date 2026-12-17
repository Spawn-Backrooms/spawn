import { describe, expect, it } from "vitest";
import { stockRegistryEntrySchema } from "../src/stock-assets/contracts";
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
const disabledEntry = (overrides: Record<string, unknown> = {}) => ({
  status: "disabled" as const, identity: identity(),
  reason: "evidence-required", ...overrides,
});

describe("a disabled stock registry entry reason must differ from its mint", () => {
  it("keeps the producer-shaped disabled registry entry", () => {
    expect(stockRegistryEntrySchema.safeParse(disabledEntry()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockRegistryEntrySchema.safeParse(disabledEntry({ reason: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" })).success).toBe(false);
  });
  it("keeps a disabled registry entry with a different reason", () => {
    expect(stockRegistryEntrySchema.safeParse(disabledEntry({ reason: "terms-pending" })).success).toBe(true);
  });
});
