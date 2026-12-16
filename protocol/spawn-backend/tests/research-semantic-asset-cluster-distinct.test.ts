import { describe, expect, it } from "vitest";
import { researchPayloadSchema } from "../src/trading/trusted-research-contracts";
const semantic = (overrides: Record<string, unknown> = {}) => ({
  kind: "semantic" as const, asset_id: "ordinary-base", direction: 1 as const,
  cluster_id: "train-cluster-0", origin_id: "train-origin-0",
  independence_group: "train-independent-0",
  text: "Authored mechanics fixture; no economic evidence.", ...overrides,
});

describe("a research semantic payload asset id must differ from its cluster id", () => {
  it("keeps the producer-shaped payload", () => {
    expect(researchPayloadSchema.safeParse(semantic()).success).toBe(true);
  });
  it("refuses the inconsistent record", () => {
    expect(researchPayloadSchema.safeParse(semantic({ cluster_id: "ordinary-base" })).success).toBe(false);
  });
  it("keeps a negative semantic payload with distinct ids", () => {
    expect(researchPayloadSchema.safeParse(semantic({ direction: -1 })).success).toBe(true);
  });
});
