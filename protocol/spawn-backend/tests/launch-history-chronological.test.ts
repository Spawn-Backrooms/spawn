import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

function makeLaunch(history: unknown) {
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
    history,
  };
}

describe("launch history chronological order", () => {
  it("rejects history entries whose created_at goes backwards", () => {
    const parsed = launch.safeParse(
      makeLaunch([
        { state: "prepared", created_at: "2026-12-16T10:00:00.000Z" },
        { state: "awaiting_wallet", created_at: "2026-12-16T09:59:59.000Z" },
      ]),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["history", 1, "created_at"],
            message: "launch.history created_at must not go backwards",
          }),
        ]),
      );
    }
  });

  it("compares instants across timezone spellings", () => {
    // 12:00+02:00 is 10:00Z, so the 10:30Z entry after it is fine,
    // while a 09:30Z entry after a 10:00Z one is not.
    expect(
      launch.safeParse(
        makeLaunch([
          { state: "prepared", created_at: "2026-12-16T12:00:00+02:00" },
          { state: "awaiting_wallet", created_at: "2026-12-16T10:30:00.000Z" },
        ]),
      ).success,
    ).toBe(true);
    expect(
      launch.safeParse(
        makeLaunch([
          { state: "prepared", created_at: "2026-12-16T10:00:00.000Z" },
          { state: "awaiting_wallet", created_at: "2026-12-16T11:30:00+02:00" },
        ]),
      ).success,
    ).toBe(false);
  });

  it("keeps equal, omitted, and non-date stamps valid", () => {
    expect(
      launch.safeParse(
        makeLaunch([
          { state: "prepared", created_at: "2026-12-16T10:00:00.000Z" },
          { state: "awaiting_wallet", created_at: "2026-12-16T10:00:00.000Z" },
          { state: "submitted" },
          { state: "confirming", created_at: "retained-legacy-stamp" },
        ]),
      ).success,
    ).toBe(true);
  });
});
