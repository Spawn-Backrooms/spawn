import { describe, expect, it } from "vitest";
import { stockMarketStateSchema } from "../src/stock-assets/contracts";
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
const venue = (state: string, evidence_ref: string) => ({
  observed_at_ms: 1000, expires_at_ms: 2000, evidence_ref, state,
});
const marketState = (overrides: Record<string, unknown> = {}) => ({
  issuer_primary: venue("open", "ref-primary"),
  secondary_venue: venue("open", "ref-secondary"),
  underlying_exchange: venue("halted", "ref-underlying"),
  ...overrides,
});

describe("a stock market state secondary venue state must differ from its underlying exchange evidence ref", () => {
  it("keeps the producer-shaped market state", () => {
    expect(stockMarketStateSchema.safeParse(marketState()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(stockMarketStateSchema.safeParse(marketState({ underlying_exchange: venue("halted", "open") })).success).toBe(false);
  });
  it("keeps a market state with no issuer-primary observation", () => {
    expect(stockMarketStateSchema.safeParse(marketState({ issuer_primary: null })).success).toBe(true);
  });
});

describe("null branches of the compared venues", () => {
  it("keeps a market state with secondary_venue null", () => {
    expect(stockMarketStateSchema.safeParse(marketState({ secondary_venue: null })).success).toBe(true);
  });
  it("keeps a market state with underlying_exchange null", () => {
    expect(stockMarketStateSchema.safeParse(marketState({ underlying_exchange: null })).success).toBe(true);
  });
});
