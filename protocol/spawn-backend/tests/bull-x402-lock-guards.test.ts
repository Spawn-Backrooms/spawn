import { describe, expect, it } from "vitest";
import { DomainError } from "../src/common";
import {
  observeBullX402Lock,
  type BullX402ApprovedLockPin,
} from "../src/external-work/bull-x402-lock";
import { bullX402ObservedCommitment } from "../src/external-work/bull-x402-commitment";
import {
  exactOffer,
  offerHash,
  reservationHash,
  type BullX402Offer,
} from "../src/external-work/bull-x402-retained";
import type { BullX402NonceJournal } from "../src/external-work/bull-x402-nonce";
import type { BullBaseRpc } from "../src/external-work/bull-base-funding";

const offerInput: BullX402Offer = {
  request_id: "req-lock-guard-1",
  buyer_installation: "buyer-inst",
  seller_installation: "seller-inst",
  payer: "0x1111111111111111111111111111111111111111",
  service_revision: "sha256:" + "a".repeat(64),
  request_digest: "sha256:" + "b".repeat(64),
  issued_at_seconds: 1700000000,
  expires_at_seconds: 1700003600,
  requirements: {
    scheme: "bull-agreement",
    network: "eip155:8453",
    asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    amount: "1000000",
    payTo: "0x2222222222222222222222222222222222222222",
    maxTimeoutSeconds: 7200,
    extra: {
      nonce: "nonce_lock_guard_1",
      arbiter: "0x3333333333333333333333333333333333333333",
      windowSeconds: 300,
      maxWindowSeconds: 600,
      resource: "sha256:" + "c".repeat(64),
    },
  },
};

const offer = exactOffer(offerInput);
const offer_digest = offerHash(offer);
const candidate = {
  agreement_id: "42",
  funding_transaction_hash: "0x" + "11".repeat(32),
};
const reservation_id = reservationHash(offer_digest, candidate);
const terms_hash = bullX402ObservedCommitment({
  payTo: offer.requirements.payTo,
  nonce: offer.requirements.extra.nonce,
  resource: offer.requirements.extra.resource,
});

const validPin: BullX402ApprovedLockPin = {
  offer_digest,
  reservation_id,
  terms_hash,
  window_ends_at_seconds: 1700001000,
  agreement_expires_at_seconds: 1700005000,
  minimum_remaining_window_seconds: 60,
  minimum_refund_delay_seconds: 60,
};

const stubJournal = {
  read() {
    return {
      offer,
      offer_digest,
      candidate,
      reservation_id,
      reserved_at_seconds: 1700000010,
    };
  },
} as unknown as BullX402NonceJournal;

const allowAuth = { allows: () => true };

async function expectLockMismatch(fn: () => Promise<unknown>) {
  try {
    await fn();
    expect.unreachable();
  } catch (err) {
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe("BULL_X402_LOCK_EVIDENCE_MISMATCH");
    expect((err as DomainError).status).toBe(409);
  }
}

describe("bull-x402-lock RPC port and pin parser guards", () => {
  it("fails closed with 409 BULL_X402_LOCK_EVIDENCE_MISMATCH instead of retryable 503 when executionRpc is non-callable", async () => {
    await expectLockMismatch(() =>
      observeBullX402Lock(
        stubJournal,
        offer.requirements.extra.nonce,
        allowAuth,
        () => validPin,
        null as unknown as BullBaseRpc,
      ),
    );
  });

  it("fails closed with 409 BULL_X402_LOCK_EVIDENCE_MISMATCH when readApprovedPin returns a revoked Proxy or throwing getter", async () => {
    const okRpc: BullBaseRpc = async () => null;

    const revoked = Proxy.revocable(validPin, {});
    revoked.revoke();
    await expectLockMismatch(() =>
      observeBullX402Lock(
        stubJournal,
        offer.requirements.extra.nonce,
        allowAuth,
        () => revoked.proxy,
        okRpc,
      ),
    );

    const throwingPin = {
      ...validPin,
      get offer_digest() {
        throw new Error("hostile pin getter");
      },
    };
    await expectLockMismatch(() =>
      observeBullX402Lock(
        stubJournal,
        offer.requirements.extra.nonce,
        allowAuth,
        () => throwingPin,
        okRpc,
      ),
    );
  });
});
