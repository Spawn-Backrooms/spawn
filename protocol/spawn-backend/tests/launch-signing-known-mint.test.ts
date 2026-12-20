import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

// The prepared signing message always carries two required signers, the
// wallet and the mint (spawn-token launch builder). The schema already
// refuses signing that omits the expected wallet or the verified mint,
// but a launch whose mint is known only through mint_public_key (not yet
// verified on chain) could still carry wallet-only signing.
function makeLaunch(overrides: {
  signers?: string[];
  mintPublicKey?: string;
  parametersMintPublicKey?: string;
} = {}) {
  const { signers = ["wallet-1", "mint-1"] } = overrides;
  return {
    intent_id: "intent-1",
    agent_id: "agent-1",
    agent_version: 1,
    state: "prepared" as const,
    expected_wallet_public_key: "wallet-1",
    network: "mainnet-beta",
    parameters_hash: "sha256:abc",
    ...(overrides.mintPublicKey !== undefined
      ? { mint_public_key: overrides.mintPublicKey }
      : {}),
    ...(overrides.parametersMintPublicKey !== undefined
      ? {
          parameters: {
            name: "Token",
            symbol: "TKN",
            description: "A token",
            metadata_uri: "https://example.com/token.json",
            mode: "creation_only" as const,
            mint_public_key: overrides.parametersMintPublicKey,
          },
        }
      : {}),
    signing: {
      unsigned_message_base64: "msg-1",
      required_signer_public_keys: signers,
      expires_at: "2026-12-08T00:00:00.000Z",
    },
    transaction_signature: null,
    verified_mint_address: null,
  };
}

describe("launch signing required_signer_public_keys known mint", () => {
  it("accepts signing that includes the known mint_public_key", () => {
    expect(
      launch.safeParse(makeLaunch({ mintPublicKey: "mint-1" })).success,
    ).toBe(true);
    expect(
      launch.safeParse(
        makeLaunch({ parametersMintPublicKey: "mint-1" }),
      ).success,
    ).toBe(true);
  });

  it("rejects wallet-only signing when mint_public_key is known", () => {
    const parsed = launch.safeParse(
      makeLaunch({ signers: ["wallet-1"], mintPublicKey: "mint-1" }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["signing", "required_signer_public_keys"],
            message:
              "launch.signing.required_signer_public_keys must include the known mint_public_key",
          }),
        ]),
      );
    }
  });

  it("rejects signing naming a stranger instead of parameters.mint_public_key", () => {
    const parsed = launch.safeParse(
      makeLaunch({
        signers: ["wallet-1", "someone-else"],
        parametersMintPublicKey: "mint-1",
      }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["signing", "required_signer_public_keys"],
            message:
              "launch.signing.required_signer_public_keys must include the known mint_public_key",
          }),
        ]),
      );
    }
  });

  it("still accepts wallet-only signing when no mint is known yet", () => {
    expect(launch.safeParse(makeLaunch({ signers: ["wallet-1"] })).success).toBe(
      true,
    );
  });
});
