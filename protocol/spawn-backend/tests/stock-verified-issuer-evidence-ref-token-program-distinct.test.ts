import { describe, expect, it } from "vitest";
import { verifiedStockIdentitySchema, stockInstrumentSnapshotSchema } from "../src/stock-assets/contracts";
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
const verifiedIdentity = (overrides: Record<string, unknown> = {}) => ({
  schema_version: 1 as const, registry_version: "v1",
  identity: identity({ instrument_id: "inst-1" }), symbol: "SPYX",
  name: "Sample Stock", token_program: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", decimals: 8,
  control_profile: profile,
  multiplier: { active: { value: { numerator: "1", denominator: "1" }, effective_from_ms: 500 }, pending: null },
  transfers_paused: false, terms_version: "terms-1",
  genesis_hash: MAINNET_GENESIS, evidence_kind: "synthetic_fixture" as const,
  observed_slot: 100, observed_at_ms: 1000, expires_at_ms: 2000,
  issuer_evidence_ref: "ref-issuer", registry_evidence_ref: "ref-reg", ...overrides,
});
const snapshot = (overrides: Record<string, unknown> = {}) => ({
  ...verifiedIdentity(),
  pump_admission: { source: "global" as const,
    admission_account: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", quote_control: null,
    initial_virtual_quote_reserves: "1000", observed_slot: 100,
    evidence_ref: "ref-pump" },
  ...overrides,
});

describe("a verified stock issuer evidence ref must differ from its token program", () => {
  it("keeps the producer-shaped verified identity and snapshot", () => {
    expect(verifiedStockIdentitySchema.safeParse(verifiedIdentity()).success).toBe(true);
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot()).success).toBe(true);
  });
  it("refuses the token program as issuer evidence ref in both schemas", () => {
    expect(verifiedStockIdentitySchema.safeParse(verifiedIdentity({ issuer_evidence_ref: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" })).success).toBe(false);
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot({ issuer_evidence_ref: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" })).success).toBe(false);
  });
  it("keeps a paused verified identity and snapshot", () => {
    expect(verifiedStockIdentitySchema.safeParse(verifiedIdentity({ transfers_paused: true })).success).toBe(true);
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot({ transfers_paused: true })).success).toBe(true);
  });
});

describe("padded and invisibly suffixed spellings of the token program", () => {
  it("refuses the space-padded token program as issuer evidence ref in both schemas", () => {
    const bad = { issuer_evidence_ref: " TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA " };
    expect(verifiedStockIdentitySchema.safeParse(verifiedIdentity(bad)).success).toBe(false);
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot(bad)).success).toBe(false);
  });
  it("refuses the token program with a zero-width suffix as issuer evidence ref in both schemas", () => {
    const bad = { issuer_evidence_ref: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA\u200B" };
    expect(verifiedStockIdentitySchema.safeParse(verifiedIdentity(bad)).success).toBe(false);
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot(bad)).success).toBe(false);
  });
  it("keeps a distinct issuer evidence ref with internal spacing in both schemas", () => {
    const kept = { issuer_evidence_ref: "ref issuer" };
    expect(verifiedStockIdentitySchema.safeParse(verifiedIdentity(kept)).success).toBe(true);
    expect(stockInstrumentSnapshotSchema.safeParse(snapshot(kept)).success).toBe(true);
  });
});
