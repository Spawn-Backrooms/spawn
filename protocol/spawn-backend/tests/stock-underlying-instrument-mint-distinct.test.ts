import { describe, expect, it } from "vitest";
import { stockUnderlyingReferencePriceSchema } from "../src/stock-assets/contracts";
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
const underlyingPrice = (overrides: Record<string, unknown> = {}) => ({
  kind: "underlying_reference" as const, identity: identity(),
  currency: "USD" as const,
  price: { coefficient: "12345", scale: 2 },
  observed_at_ms: 1000, expires_at_ms: 2000,
  evidence_ref: "fixture-1", ...overrides,
});

describe("a stock underlying reference price instrument id must differ from its mint", () => {
  it("keeps the producer-shaped underlying reference price", () => {
    expect(stockUnderlyingReferencePriceSchema.safeParse(underlyingPrice()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockUnderlyingReferencePriceSchema.safeParse(underlyingPrice({ identity: identity({ instrument_id: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" }) })).success).toBe(false);
  });
  it("keeps an underlying reference price with a different evidence ref", () => {
    expect(stockUnderlyingReferencePriceSchema.safeParse(underlyingPrice({ evidence_ref: "fixture-2" })).success).toBe(true);
  });
});
