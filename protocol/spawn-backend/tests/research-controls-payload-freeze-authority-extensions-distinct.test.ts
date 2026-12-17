import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const controls = (overrides: Record<string, unknown> = {}) => ({
  kind: "controls" as const, asset_id: "ordinary-base",
  profile: "fixture-reviewed-profile", mint_authority: null,
  freeze_authority: null, transfer_paused: false, extensions: [],
  supported: true, ...overrides,
});

describe("a research controls payload freeze authority must differ from its extensions", () => {
  it("keeps the producer-shaped controls payload", () => {
    expect(researchPayloadSchema.safeParse(controls()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(controls({ freeze_authority: "authority-1", extensions: ["authority-1"] })).success).toBe(false);
  });
  it("keeps a controls payload naming a freeze authority beside an extension", () => {
    expect(researchPayloadSchema.safeParse(controls({ freeze_authority: "authority-1", extensions: ["scaled-ui-amount"] })).success).toBe(true);
  });
});
