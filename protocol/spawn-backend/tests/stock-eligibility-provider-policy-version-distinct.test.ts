import { describe, expect, it } from "vitest";
import { instrumentEligibilityScopeSchema, instrumentEligibilitySchema } from "../src/stock-assets/contracts";
const identity = (overrides: Record<string, unknown> = {}) => ({
  chain: "solana:mainnet-beta" as const, mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
  issuer_id: "issuer-1", instrument_id: "spyx", ...overrides,
});
const eligibilityScope = (overrides: Record<string, unknown> = {}) => ({
  identity: identity(), principal_id: "principal-1", beneficiary: null,
  action: "secondary_trading" as const, provider_id: "provider-1",
  policy_version: "v1", terms_version: "v1",
  evidence_kind: "provider_verified" as const, ...overrides,
});
const eligibility = (overrides: Record<string, unknown> = {}) => ({
  ...eligibilityScope(), schema_version: 1 as const,
  decision: "allowed" as const, reason_code: null,
  observed_at_ms: 1000, expires_at_ms: 2000,
  evidence_ref: "evidence-1", ...overrides,
});

describe("a stock eligibility provider id must differ from its policy version", () => {
  it("keeps the producer-shaped scope and eligibility", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(eligibilityScope()).success).toBe(true);
    expect(instrumentEligibilitySchema.safeParse(eligibility()).success).toBe(true);
  });
  it("refuses the policy version as provider id in both schemas", () => {
    expect(instrumentEligibilityScopeSchema.safeParse(eligibilityScope({ provider_id: "v1" })).success).toBe(false);
    expect(instrumentEligibilitySchema.safeParse(eligibility({ provider_id: "v1" })).success).toBe(false);
  });
  it("keeps a fee-recipient scope and eligibility", () => {
    const fee = { action: "fee_recipient" as const, beneficiary: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" };
    expect(instrumentEligibilityScopeSchema.safeParse(eligibilityScope(fee)).success).toBe(true);
    expect(instrumentEligibilitySchema.safeParse(eligibility(fee)).success).toBe(true);
  });
});
