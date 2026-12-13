import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

function makeLaunch(overrides: Record<string, unknown> = {}) {
  return {
    intent_id: "intent_1",
    agent_id: "agent_1",
    agent_version: 1,
    state: "finalized" as const,
    expected_wallet_public_key: "Wallet1111111111111111111111111111111111111",
    network: "solana:mainnet-beta",
    parameters_hash: "sha256:abc",
    transaction_signature: "sig_1",
    verified_mint_address: null,
    verified_receipt: {
      slot: 100,
      network: "solana:mainnet-beta",
      creator_public_key: "Wallet1111111111111111111111111111111111111",
      mint_address: "MintA11111111111111111111111111111111111111",
      wallet_public_key: "Wallet1111111111111111111111111111111111111",
      status: "finalized" as const,
    },
    ...overrides,
  };
}

describe("launch verified_receipt.mint_address consistency with mint_public_key", () => {
  it("accepts matching verified_receipt.mint_address, mint_public_key, and parameters.mint_public_key", () => {
    const res = launch.safeParse(
      makeLaunch({
        mint_public_key: "MintA11111111111111111111111111111111111111",
        parameters: {
          name: "Token",
          symbol: "TKN",
          description: "Desc",
          metadata_uri: "https://example.com/meta.json",
          mode: "creation_only",
          mint_public_key: "MintA11111111111111111111111111111111111111",
        },
      }),
    );
    expect(res.success).toBe(true);
  });

  it("rejects verified_receipt.mint_address disagreeing with mint_public_key when verified_mint_address is null", () => {
    const res = launch.safeParse(
      makeLaunch({
        mint_public_key: "MintB11111111111111111111111111111111111111",
      }),
    );
    expect(res.success).toBe(false);
  });

  it("rejects verified_receipt.mint_address disagreeing with parameters.mint_public_key when verified_mint_address is null", () => {
    const res = launch.safeParse(
      makeLaunch({
        parameters: {
          name: "Token",
          symbol: "TKN",
          description: "Desc",
          metadata_uri: "https://example.com/meta.json",
          mode: "creation_only",
          mint_public_key: "MintB11111111111111111111111111111111111111",
        },
      }),
    );
    expect(res.success).toBe(false);
  });
});
