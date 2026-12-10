import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { verifyOpenVmReceipt } from './verify.mjs';

test('verifyOpenVmReceipt rejects non-Uint8Array, detached ArrayBuffer, and revoked Proxy inputs', () => {
  const original = { envelope_sha256: 'sha256:00', stage: 'stage-01', rule: 'spawn.check.count-lf.v1' };
  const valid = new Uint8Array([1, 2, 3, 4]);

  for (const bad of [null, undefined, 'abcd', [1, 2], new Uint16Array([1, 2])]) {
    assert.throws(
      () => verifyOpenVmReceipt({ original, expectedJournal: bad }, valid, '/bin/true'),
      /invalid expectedJournal/,
    );
    assert.throws(
      () => verifyOpenVmReceipt({ original, expectedJournal: valid }, bad, '/bin/true'),
      /invalid receipt/,
    );
  }

  const ab1 = new ArrayBuffer(4);
  const detachedJournal = new Uint8Array(ab1);
  ab1.transfer();
  assert.throws(
    () => verifyOpenVmReceipt({ original, expectedJournal: detachedJournal }, valid, '/bin/true'),
    /invalid expectedJournal/,
  );

  const ab2 = new ArrayBuffer(4);
  const detachedReceipt = new Uint8Array(ab2);
  ab2.transfer();
  assert.throws(
    () => verifyOpenVmReceipt({ original, expectedJournal: valid }, detachedReceipt, '/bin/true'),
    /invalid receipt/,
  );

  const crossRealmDetached = vm.runInNewContext('const ab = new ArrayBuffer(4); const u = new Uint8Array(ab); ab.transfer(); u');
  assert.throws(
    () => verifyOpenVmReceipt({ original, expectedJournal: crossRealmDetached }, valid, '/bin/true'),
    /invalid expectedJournal/,
  );

  const { proxy: revoked, revoke } = Proxy.revocable(new Uint8Array([1, 2]), {});
  revoke();
  assert.throws(
    () => verifyOpenVmReceipt({ original, expectedJournal: revoked }, valid, '/bin/true'),
    /invalid expectedJournal/,
  );
  assert.throws(
    () => verifyOpenVmReceipt({ original, expectedJournal: valid }, revoked, '/bin/true'),
    /invalid receipt/,
  );
});

test('verifyOpenVmReceipt accepts plain and cross-realm Uint8Array inputs before pinned verifier check', () => {
  const original = { envelope_sha256: 'sha256:00', stage: 'stage-01', rule: 'spawn.check.count-lf.v1' };
  const crossRealmJournal = vm.runInNewContext('new Uint8Array([0xde, 0xad, 0xbe, 0xef])');
  const crossRealmReceipt = vm.runInNewContext('new Uint8Array([0x01, 0x02, 0x03])');
  assert.throws(
    () => verifyOpenVmReceipt({ original, expectedJournal: crossRealmJournal }, crossRealmReceipt, '/bin/true'),
    /unapproved local verifier/,
  );
});
