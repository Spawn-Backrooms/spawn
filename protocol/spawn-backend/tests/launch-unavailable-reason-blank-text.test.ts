import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

const blanks = ["", "  ", "\u200b", "\u2800", "\u0007", "\u0085"];

function makeLaunch(overrides: Record<string, unknown> = {}) {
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
    ...overrides,
  };
}

describe("blank-rendering launch unavailable_reason", () => {
  it("rejects a present unavailable_reason that renders as nothing", () => {
    for (const value of blanks) {
      const parsed = launch.safeParse(
        makeLaunch({ unavailable_reason: value }),
      );
      expect(parsed.success, JSON.stringify(value)).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              path: ["unavailable_reason"],
              message:
                "launch.unavailable_reason must contain visible text when present",
            }),
          ]),
        );
      }
    }
  });

  it("accepts a visible reason, null, and omission", () => {
    expect(
      launch.safeParse(
        makeLaunch({ unavailable_reason: "wallet not connected" }),
      ).success,
    ).toBe(true);
    expect(
      launch.safeParse(makeLaunch({ unavailable_reason: null })).success,
    ).toBe(true);
    expect(launch.safeParse(makeLaunch()).success).toBe(true);
  });
});
