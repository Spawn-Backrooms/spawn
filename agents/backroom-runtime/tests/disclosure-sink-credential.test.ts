import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDisclosurePlan } from '../src/disclosure-policy.ts';
import { disclosureFixture } from './fixtures/disclosure-policy.ts';

test('a sink edge carrying a credential reference is not qualified', () => {
  const f = disclosureFixture();
  // The log sink (a non-inference surface) declares the same credential
  // reference the inference edges use, consistently in the plan, the
  // qualification subject and the observed inventory. A sink has no model
  // or OpenRouter group; it must not carry a credential either, or the
  // plan would match with a credential disclosed to a storage/log surface.
  const sink = f.snapshot.plan.edges.find(e => e.surface === 'log')!;
  sink.credential_ref = 'credential-ref:' + '8'.repeat(32);
  const qualification = f.snapshot.qualifications.find(q => q.subject.id === sink.id)!;
  qualification.subject.credential_ref = sink.credential_ref;
  f.observed = structuredClone(f.snapshot.plan);
  assert.deepEqual(checkDisclosurePlan(f.context, f.snapshot, f.observed),
    { status: 'deny', reason: 'unqualified_destination' });
});

test('the unmodified fixture still matches', () => {
  const f = disclosureFixture();
  assert.deepEqual(checkDisclosurePlan(f.context, f.snapshot, f.observed), { status: 'match' });
});
