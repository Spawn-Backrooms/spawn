import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import {
  observeBaseBullAttestation,
  prepareBaseBullAttestation,
  prepareBaseBullAttestationRequest,
} from "../src/external-work/bull-base-attestation";
import { attestationFixture, attestationGas as gas } from "./bull-base-attestation-fixture";

async function expectMismatch(fn: () => Promise<unknown>) {
  let caught: unknown;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(DomainError);
  expect((caught as DomainError).code).toBe("BULL_ATTESTATION_MISMATCH");
  expect((caught as DomainError).status).toBe(409);
}

describe("bull-base-attestation DomainError normalization", () => {
  it("raises 409 BULL_ATTESTATION_MISMATCH instead of ZodError on invalid pinnedTxHash", async () => {
    const x = attestationFixture();
    const call = await prepareBaseBullAttestation(x.order, x.rpc);
    const request = prepareBaseBullAttestationRequest(x.order, call, gas, "700", x.journal, x.now);

    await expectMismatch(() =>
      observeBaseBullAttestation(x.order, request, "not-a-tx-hash", x.rpc),
    );
  });

  it("returns null (retryable) when eth_getTransactionByHash returns null after receipt", async () => {
    const x = attestationFixture();
    const call = await prepareBaseBullAttestation(x.order, x.rpc);
    const request = prepareBaseBullAttestationRequest(x.order, call, gas, "700", x.journal, x.now);
    x.mine(x.pinned);

    const missingTxRpc: typeof x.rpc = async (method, params) => {
      if (method === "eth_getTransactionByHash" && params[0] === x.pinned) return null;
      return x.rpc(method, params);
    };
    await expect(
      observeBaseBullAttestation(x.order, request, x.pinned, missingTxRpc),
    ).resolves.toBeNull();
  });

  it("raises 409 BULL_ATTESTATION_MISMATCH instead of ZodError on malformed non-null RPC transaction or log payloads", async () => {
    const x = attestationFixture();
    const call = await prepareBaseBullAttestation(x.order, x.rpc);
    const request = prepareBaseBullAttestationRequest(x.order, call, gas, "700", x.journal, x.now);
    x.mine(x.pinned);

    const badTxRpc: typeof x.rpc = async (method, params) => {
      if (method === "eth_getTransactionByHash" && params[0] === x.pinned) {
        return { hash: "not-a-hash" };
      }
      return x.rpc(method, params);
    };
    await expectMismatch(() => observeBaseBullAttestation(x.order, request, x.pinned, badTxRpc));

    const badLogsRpc: typeof x.rpc = async (method, params) => {
      if (method === "eth_getLogs") return { unexpected: true };
      return x.rpc(method, params);
    };
    await expectMismatch(() => observeBaseBullAttestation(x.order, request, x.pinned, badLogsRpc));
  });
});
