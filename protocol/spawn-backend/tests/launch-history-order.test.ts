import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas.js";

function baseLaunch(history: Array<{ state: string; created_at?: string; message?: string }>) {
  return {
    intent_id: "intent-1",
    agent_id: "agent-1",
    agent_version: 1,
    state: "awaiting_wallet" as const,
    expected_wallet_public_key: "wallet-1",
    network: "mainnet-beta",
    parameters_hash: "hash-1",
    transaction_signature: null,
    verified_mint_address: null,
    history,
  };
}

describe("launch history chronological ordering", () => {
  it("rejects backwards created_at timestamps in the same timezone", () => {
    const res = launch.safeParse(
      baseLaunch([
        { state: "prepared", created_at: "2026-12-17T10:00:00Z" },
        { state: "awaiting_wallet", created_at: "2026-12-17T09:59:00Z" },
      ]),
    );
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0]?.path).toEqual(["history", 1, "created_at"]);
    }
  });

  it("rejects backwards created_at timestamps across timezone spellings", () => {
    // 15:29:00+05:30 is 09:59:00Z, which precedes 10:00:00Z.
    const res = launch.safeParse(
      baseLaunch([
        { state: "prepared", created_at: "2026-12-17T10:00:00Z" },
        { state: "awaiting_wallet", created_at: "2026-12-17T15:29:00+05:30" },
      ]),
    );
    expect(res.success).toBe(false);
  });

  it("accepts chronological, equal, omitted, and retained non-date created_at entries", () => {
    const res = launch.safeParse(
      baseLaunch([
        { state: "prepared", created_at: "2026-12-17T10:00:00Z" },
        { state: "queued" },
        { state: "legacy", created_at: "legacy-stamp" },
        { state: "awaiting_wallet", created_at: "2026-12-17T15:30:00+05:30" },
        { state: "submitted", created_at: "2026-12-17T10:01:00Z" },
      ]),
    );
    expect(res.success).toBe(true);
  });
});
