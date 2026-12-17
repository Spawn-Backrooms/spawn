import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const issuerPayload = (overrides: Record<string, unknown> = {}) => ({
  kind: "issuer" as const, asset_id: "stock-quote",
  applicability: "applicable" as const, issuer_id: "fixture-issuer",
  instrument_id: "fixture-stock", terms_version: "fixture-terms-v1",
  active: true, backing_transfers_to_pair: false as const, ...overrides,
});
const semanticPayload = (overrides: Record<string, unknown> = {}) => ({
  kind: "semantic" as const, asset_id: "ordinary-base", direction: 1 as const,
  cluster_id: "train-cluster-0", origin_id: "train-origin-0",
  independence_group: "train-independent-0",
  text: "Authored mechanics fixture.", ...overrides,
});
const controlsPayload = (overrides: Record<string, unknown> = {}) => ({
  kind: "controls" as const, asset_id: "stock-quote",
  profile: "fixture-reviewed-profile",
  mint_authority: "mint-authority-1", freeze_authority: "freeze-authority-1",
  transfer_paused: false, extensions: ["scaled-ui-amount"], supported: true,
  ...overrides,
});

describe("a research controls payload profile must differ from its freeze authority", () => {
  it("keeps the producer-shaped research controls payload", () => {
    expect(researchPayloadSchema.safeParse(controlsPayload()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(controlsPayload({ freeze_authority: "fixture-reviewed-profile" })).success).toBe(false);
  });
  it("keeps a research controls payload with null authorities as in the fixture", () => {
    expect(researchPayloadSchema.safeParse(controlsPayload({ mint_authority: null, freeze_authority: null })).success).toBe(true);
  });
});
