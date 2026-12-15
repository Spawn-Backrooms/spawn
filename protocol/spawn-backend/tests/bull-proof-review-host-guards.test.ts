import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/core/research-exchange.mjs';
// @ts-expect-error verification/execution/*.mjs does not ship .d.ts files
import { PROFILE } from '../../verification/execution/handoff.mjs';
// @ts-expect-error verification/execution/*.mjs does not ship .d.ts files
import { proofCriterion } from '../../verification/execution/bull-commission.mjs';
// @ts-expect-error verification/execution/*.mjs does not ship .d.ts files
import { BullProofReviews } from '../../verification/execution/bull-proof-review.mjs';
// @ts-expect-error verification/execution/*.mjs does not ship .d.ts files
import { ResearchStageEvidence } from '../../verification/execution/stage-evidence.mjs';

const digest = (bytes: Uint8Array | string) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const hash = (value: unknown) => digest(canonicalJson(value));

function makeFixture() {
  const input = new Uint8Array(0);
  const artifact = new Uint8Array([1, 0, 0, 0]);
  const request = {
    stage_id: 'stage-01',
    stage_revision: 1,
    service_revision: 1,
    buyer: { installation_id: 'buyer-inst', project_id: 'buyer-proj', room_id: 'buyer-room' },
    provider: { installation_id: 'seller-inst', project_id: 'seller-proj', room_id: 'seller-room' },
    selected_input: {
      classification: 'public',
      content_hash: digest(input),
      revision: 1,
    },
  };
  const criteria = [proofCriterion(request, PROFILE)];
  const terms = {
    schema: 'spawn.bull-funded-order.v1',
    provider: 'bull',
    order_id: 'order-1',
    peer_request_digest: hash(request),
    criteria_digest: hash(criteria),
    buyer_installation: 'buyer-inst',
    seller_installation: 'seller-inst',
    service_revision: 1,
    arbiter: 'arbiter-1',
  };
  const order_digest = hash(terms);
  const order = {
    job_id: 'order-1',
    status: 'delivered',
    terms,
    order_digest,
    approvals: {
      buyer: { role: 'buyer', order_digest, installation_id: 'buyer-inst', owner_id: 'buyer-owner' },
      seller: { role: 'seller', order_digest, installation_id: 'seller-inst', owner_id: 'seller-owner' },
    },
    delivery: {
      revision: 1,
      artifact_hash: digest(artifact),
      receipt_id: 'delivery-rcpt-1',
    },
  };
  const validReview = {
    decision: 'accept',
    order_digest,
    arbiter: 'arbiter-1',
    owner_id: 'arbiter-owner',
    delivery: order.delivery,
  };
  const validHost = {
    authority_fence: 'fence-1',
    delivery_id: 'sha256:' + 'a'.repeat(64),
    receiverProfile: PROFILE,
    request,
    criteria,
    review: validReview,
    input,
    artifact,
  };
  return { order, validHost, validReview };
}

function makeReviews(order: unknown, resolveReview: () => unknown) {
  const store = {
    sql: { exec() { return []; } },
    atomic<T>(fn: () => T) { return fn(); },
  };
  const evidence = Object.assign(Object.create(ResearchStageEvidence.prototype), {
    store,
    queue: { transport: { read() { throw Error('REACHED_TRANSPORT_READ'); } } },
  });
  const journal = {
    assertSqlAuthority() {},
    read() { return order; },
  };
  return new BullProofReviews({ store } as any, journal as any, evidence as any, resolveReview);
}

describe('BullProofReviews host snapshot guards', () => {
  it('rejects stateful getters, prototype-inherited host objects, and revoked Proxies with BULL_PROOF_REVIEW_AUTHORITY_REQUIRED', async () => {
    const { order, validHost, validReview } = makeFixture();

    let reviewReads = 0;
    const getterHost = { ...validHost };
    Object.defineProperty(getterHost, 'review', {
      enumerable: true,
      get() {
        reviewReads += 1;
        return reviewReads <= 6
          ? validReview
          : { ...validReview, owner_id: 'buyer-owner', decision: 'reject' };
      },
    });

    const inheritedHost = Object.create(validHost);

    const revoked = Proxy.revocable({}, {});
    revoked.revoke();

    for (const hostileHost of [getterHost, inheritedHost, revoked.proxy]) {
      const reviews = makeReviews(order, () => hostileHost);
      await expect(reviews.accept('arbiter-session', 'order-1')).rejects.toThrow(
        'BULL_PROOF_REVIEW_AUTHORITY_REQUIRED',
      );
    }
  });
});
