import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { privateAgentAdmissionSchema } from '../src/private-agent-schemas.ts';

const valid = {
  submissionId: 'submission-1',
  acceptedAt: '2026-11-23T00:00:00Z',
  uid: 'uid-1',
};

test('a private admission naming no submission or instance is not an admission', () => {
  assert.equal(v.safeParse(privateAgentAdmissionSchema, valid).success, true);
  // Compatibility: the old schema allowed optional `deduplicated`, and
  // receiptSchema keeps it (contracts.ts), so flagged admissions parse.
  assert.deepEqual(v.parse(privateAgentAdmissionSchema, { ...valid, deduplicated: true }),
    { ...valid, deduplicated: true });
  for (const bad of [
    { ...valid, submissionId: '' },
    { ...valid, submissionId: '  ' },
    { ...valid, uid: '' },
    { ...valid, acceptedAt: '' },
    { ...valid, acceptedAt: 'not-a-date' },
    { ...valid, acceptedAt: '2026-02-30T00:00:00Z' },
    { ...valid, deduplicated: 'yes' },
  ]) {
    assert.equal(v.safeParse(privateAgentAdmissionSchema, bad).success, false, JSON.stringify(bad));
  }
});
