import { describe, expect, it } from "vitest";
import { stockExecutableTokenPriceSchema } from "../src/stock-assets/contracts";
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
const executablePrice = (overrides: Record<string, unknown> = {}) => ({
  kind: "executable_token" as const, identity: identity(),
  quote_asset_mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
  price_basis: "quote_base_units_per_scaled_unit" as const,
  price: { numerator: "500000000", denominator: "1000000" },
  side: "buy" as const, for_input_raw: "1000000",
  minimum_output_raw: "2000", quote_id: "quote-1",
  observed_at_ms: 1000, expires_at_ms: 2000,
  evidence_ref: "ref-1", ...overrides,
});

describe("a stock executable token price quote id must differ from its quote asset mint", () => {
  it("keeps the producer-shaped executable price", () => {
    expect(stockExecutableTokenPriceSchema.safeParse(executablePrice()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    const parsed = stockExecutableTokenPriceSchema.safeParse(executablePrice({ quote_id: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" }));
    expect(parsed.success).toBe(false);
    if (!parsed.success) expect(parsed.error.issues[0]?.path).toEqual(["quote_id"]);
  });
  it("keeps a sell quote with distinct quote id and identity", () => {
    expect(stockExecutableTokenPriceSchema.safeParse(executablePrice({ side: "sell" })).success).toBe(true);
  });
});
