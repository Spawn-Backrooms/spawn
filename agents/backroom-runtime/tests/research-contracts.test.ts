import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import { researchAdmissionSchema } from '../src/research-contracts.ts';

test('researchAdmissionSchema accepts real calendar dates (including leap years and years < 100) and rejects rolled-over dates', () => {
  for (const validDate of [
    '2024-02-29T12:00:00.000Z',
    '2000-02-29T00:00:00Z',
    '0000-01-01T00:00:00Z',
    '0050-01-01T00:00:00Z',
    '0099-12-31T23:59:59Z',
    '2026-03-01T00:30:00+01:00',
    '2026-02-28T23:30:00-05:00',
  ]) {
    assert.equal(
      v.safeParse(researchAdmissionSchema, {
        submissionId: 'sub_1',
        uid: 'uid_1',
        acceptedAt: validDate,
      }).success,
      true,
      validDate,
    );
  }

  for (const badDate of [
    '2026-02-29T00:00:00Z',
    '1900-02-29T00:00:00Z',
    '2026-02-30T00:00:00Z',
    '2026-04-31T12:00:00.000Z',
  ]) {
    assert.equal(
      v.safeParse(researchAdmissionSchema, {
        submissionId: 'sub_1',
        uid: 'uid_1',
        acceptedAt: badDate,
      }).success,
      false,
      badDate,
    );
  }
});
