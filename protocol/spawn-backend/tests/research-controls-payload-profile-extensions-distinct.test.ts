import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const issuer = (overrides: Record<string, unknown> = {}) => ({
  kind: "issuer" as const, asset_id: "stock-quote",
  applicability: "applicable" as const, issuer_id: "fixture-issuer",
  instrument_id: "fixture-stock", terms_version: "fixture-terms-v1",
  active: true, backing_transfers_to_pair: false as const, ...overrides,
});
const controls = (overrides: Record<string, unknown> = {}) => ({
  kind: "controls" as const, asset_id: "ordinary-base",
  profile: "fixture-reviewed-profile", mint_authority: null,
  freeze_authority: null, transfer_paused: false, extensions: [],
  supported: true, ...overrides,
});

describe("a research controls payload profile must differ from its extensions", () => {
  it("keeps the producer-shaped controls payload", () => {
    expect(researchPayloadSchema.safeParse(controls()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(controls({ extensions: ["fixture-reviewed-profile"] })).success).toBe(false);
  });
  it("keeps a controls payload listing the scaled-ui-amount extension", () => {
    expect(researchPayloadSchema.safeParse(controls({ extensions: ["scaled-ui-amount"] })).success).toBe(true);
  });
});
