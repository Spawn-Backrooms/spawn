import { describe, expect, it } from "vitest";
import { launch, model } from "../../src/api/schemas";
const baseModel = { route_id: "route_1", provider: "openai", model: "gpt-x",
  purpose: "generation" as const, enabled: true, input_token_limit: 1000,
  output_token_limit: 1000, pricing_version: "v1",
  input_micro_usd_per_token: "0.001", output_micro_usd_per_token: "0.002",
  available: true, unavailable_reason: null };
const baseLaunch = (quoted_at?: string) => ({ intent_id: "i1", agent_id: "a1",
  agent_version: 1, state: "prepared" as const, expected_wallet_public_key: "wallet1",
  network: "mainnet", parameters_hash: "h1", transaction_signature: null,
  verified_mint_address: null,
  quote: { max_user_spend_lamports: "100", estimated_fees_lamports: "1",
    ...(quoted_at === undefined ? {} : { quoted_at }) } });
describe("model route_id and launch quoted_at lone combining marks", () => {
  it("refuses a route_id or present quoted_at of only lone marks", () => {
    for (const v of ["\u0301", "\u20d0", "\u0301\u20d0"]) {
      expect(model.safeParse({ ...baseModel, route_id: v }).success).toBe(false);
      expect(launch.safeParse(baseLaunch(v)).success).toBe(false);
    }
  });
  it("keeps marks on a visible base, spacing marks and omission", () => {
    for (const v of ["Cafe\u0301-route", "\u0903", "route_1"]) {
      expect(model.safeParse({ ...baseModel, route_id: v }).success).toBe(true);
      expect(launch.safeParse(baseLaunch(v)).success).toBe(true);
    }
    expect(launch.safeParse(baseLaunch()).success).toBe(true);
  });
});
