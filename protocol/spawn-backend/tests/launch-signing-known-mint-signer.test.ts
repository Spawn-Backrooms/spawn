import { describe, expect, it } from "vitest";
import { launch } from "../../src/api/schemas";

function makeLaunch(overrides: {
  signers?: string[];
  mintPublicKey?: string;
  parametersMintPublicKey?: string;
  receiptMintAddress?: string;
} = {}) {
  const {
    signers = ["wallet-1"],
    mintPublicKey,
    parametersMintPublicKey,
    receiptMintAddress,
  } = overrides;
  return {
    intent_id: "intent-1",
    agent_id: "agent-1",
    agent_version: 1,
    state: "awaiting_wallet" as const,
    expected_wallet_public_key: "wallet-1",
    network: "mainnet-beta",
    parameters_hash: "sha256:abc",
    ...(mintPublicKey !== undefined
      ? { mint_public_key: mintPublicKey }
      : {}),
    ...(parametersMintPublicKey !== undefined
      ? {
          parameters: {
            name: "Token",
            symbol: "TKN",
            description: "A token",
            metadata_uri: "https://example.com/token.json",
            mode: "creation_only" as const,
            mint_public_key: parametersMintPublicKey,
          },
        }
      : {}),
    signing: {
      unsigned_message_base64: "msg-1",
      required_signer_public_keys: signers,
      expires_at: "2026-12-08T00:00:00.000Z",
    },
    transaction_signature: receiptMintAddress ? "sig-1" : null,
    verified_mint_address: null,
    ...(receiptMintAddress
      ? {
          state: "finalized" as const,
          verified_receipt: {
            slot: 1,
            network: "mainnet-beta",
            creator_public_key: "wallet-1",
            mint_address: receiptMintAddress,
            wallet_public_key: "wallet-1",
            status: "finalized" as const,
          },
        }
      : {}),
  };
}

describe("launch signing known mint signer", () => {
  it("rejects signing that omits a known mint_public_key before verification", () => {
    const parsed = launch.safeParse(makeLaunch({ mintPublicKey: "mint-1" }));
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["signing", "required_signer_public_keys"],
            message:
              "launch.signing.required_signer_public_keys must include launch.mint_public_key",
          }),
        ]),
      );
  });

  it("rejects signing that omits a known parameters.mint_public_key", () => {
    const parsed = launch.safeParse(
      makeLaunch({ parametersMintPublicKey: "mint-1" }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["signing", "required_signer_public_keys"],
            message:
              "launch.signing.required_signer_public_keys must include launch.parameters.mint_public_key",
          }),
        ]),
      );
  });

  it("rejects signing that omits the mint named by a verified receipt", () => {
    const parsed = launch.safeParse(
      makeLaunch({ receiptMintAddress: "mint-1" }),
    );
    expect(parsed.success).toBe(false);
    if (!parsed.success)
      expect(parsed.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["signing", "required_signer_public_keys"],
            message:
              "launch.signing.required_signer_public_keys must include launch.verified_receipt.mint_address",
          }),
        ]),
      );
    expect(
      launch.safeParse(
        makeLaunch({
          signers: ["wallet-1", "mint-1"],
          receiptMintAddress: "mint-1",
        }),
      ).success,
    ).toBe(true);
  });

  it("accepts signing that includes the known mint, and wallet-only signing when no mint is known", () => {
    expect(
      launch.safeParse(
        makeLaunch({
          signers: ["wallet-1", "mint-1"],
          mintPublicKey: "mint-1",
          parametersMintPublicKey: "mint-1",
        }),
      ).success,
    ).toBe(true);
    expect(launch.safeParse(makeLaunch()).success).toBe(true);
  });
});
