import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDisclosurePlan } from '../src/disclosure-policy.ts';
import { disclosureFixture } from './fixtures/disclosure-policy.ts';

// A qualification is usable only inside [observed_at_ms, expires_at_ms):
// the gate denies stale_evidence when now < observed or now >= expires.
// A window with expires_at_ms <= observed_at_ms contains no instant at
// all, so an eligible qualification carrying one can never match -- it is
// structurally malformed input, not merely old evidence. Refuse it as
// invalid_input instead of reporting stale_evidence forever.
test('a qualification expiring at or before its observation is invalid input, not stale evidence', () => {
  for (const [observed, expires] of [[100, 100], [200, 100]] as const) {
    const f = disclosureFixture();
    for (const q of f.snapshot.qualifications) {
      q.observed_at_ms = observed;
      q.expires_at_ms = expires;
    }
    f.context.max_age_ms = 10_000;
    for (const now of [50, 100, 150, 200, 250]) {
      f.context.now_ms = now;
      assert.deepEqual(
        checkDisclosurePlan(f.context, f.snapshot, f.observed),
        { status: 'deny', reason: 'invalid_input' },
        `observed=${observed} expires=${expires} now=${now}`,
      );
    }
  }
});

test('a merely old qualification is still stale evidence, and a live one still matches', () => {
  const f = disclosureFixture();
  // Fixture window is [100, 200); after it the evidence is old, not malformed.
  f.context.now_ms = 250;
  f.context.max_age_ms = 10_000;
  assert.deepEqual(
    checkDisclosurePlan(f.context, f.snapshot, f.observed),
    { status: 'deny', reason: 'stale_evidence' },
  );
  f.context.now_ms = 150;
  f.context.max_age_ms = 100;
  assert.deepEqual(
    checkDisclosurePlan(f.context, f.snapshot, f.observed),
    { status: 'match' },
  );
});
