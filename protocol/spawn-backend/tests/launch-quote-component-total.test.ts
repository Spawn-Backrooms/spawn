import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

function makeLaunch(quote: Record<string, string>) {
  return {
    intent_id: "intent-1",
    agent_id: "agent-1",
    agent_version: 1,
    state: "prepared" as const,
    expected_wallet_public_key: "wallet-1",
    network: "mainnet-beta",
    parameters_hash: "sha256:abc",
    transaction_signature: null,
    verified_mint_address: null,
    quote,
  };
}

describe("launch quote components", () => {
  it("accepts components within the estimated total and spend cap", () => {
    expect(
      launch.safeParse(
        makeLaunch({
          max_user_spend_lamports: "5000000",
          estimated_fees_lamports: "5000",
          account_rent_lamports: "2039280",
          platform_fee_lamports: "0",
          estimated_total_lamports: "4044280",
        }),
      ).success,
    ).toBe(true);
  });

  it("rejects a component above the estimated total", () => {
    const quotes: Record<string, string>[] = [
      {
        max_user_spend_lamports: "5000000",
        estimated_fees_lamports: "4044281",
        estimated_total_lamports: "4044280",
      },
      {
        max_user_spend_lamports: "5000000",
        estimated_fees_lamports: "5000",
        account_rent_lamports: "4044281",
        estimated_total_lamports: "4044280",
      },
      {
        max_user_spend_lamports: "5000000",
        estimated_fees_lamports: "5000",
        platform_fee_lamports: "4044281",
        estimated_total_lamports: "4044280",
      },
    ];
    for (const quote of quotes) {
      expect(launch.safeParse(makeLaunch(quote)).success).toBe(false);
    }
  });

  it("accepts a component equal to the estimated total, and no total", () => {
    expect(
      launch.safeParse(
        makeLaunch({
          max_user_spend_lamports: "5000000",
          estimated_fees_lamports: "4044280",
          estimated_total_lamports: "4044280",
        }),
      ).success,
    ).toBe(true);
    expect(
      launch.safeParse(
        makeLaunch({
          max_user_spend_lamports: "2000000",
          estimated_fees_lamports: "5000",
          account_rent_lamports: "2039280",
        }),
      ).success,
    ).toBe(true);
  });
});
