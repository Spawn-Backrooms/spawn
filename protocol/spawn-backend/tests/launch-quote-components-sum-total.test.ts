import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

function makeLaunch(quote: Record<string, string> | null) {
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

describe("launch quote components sum against estimated_total_lamports", () => {
  it("rejects components that together exceed the estimated total", () => {
    // Each component is below the total on its own, but fees + rent +
    // platform fee already add up to more than the quoted total spend.
    const parsed = launch.safeParse(
      makeLaunch({
        max_user_spend_lamports: "5000000",
        estimated_fees_lamports: "2000000",
        account_rent_lamports: "2039280",
        platform_fee_lamports: "100000",
        estimated_total_lamports: "4044280",
        wallet_balance_lamports: "10000000",
      }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["quote", "estimated_total_lamports"],
          }),
        ]),
      );
  });

  it("accepts components summing to at most the total, and quotes without a total", () => {
    expect(
      launch.safeParse(
        makeLaunch({
          max_user_spend_lamports: "5000000",
          estimated_fees_lamports: "5000",
          account_rent_lamports: "2039280",
          platform_fee_lamports: "0",
          estimated_total_lamports: "4044280",
          wallet_balance_lamports: "10000000",
        }),
      ).success,
    ).toBe(true);
    expect(
      launch.safeParse(
        makeLaunch({
          max_user_spend_lamports: "5000000",
          estimated_fees_lamports: "2000000",
          account_rent_lamports: "2039280",
          platform_fee_lamports: "100000",
        }),
      ).success,
    ).toBe(true);
    expect(launch.safeParse(makeLaunch(null)).success).toBe(true);
  });
});
