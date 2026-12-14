import assert from 'node:assert/strict';
import test from 'node:test';
import { keyedSubmissionId, recoverFlueAdmission } from '../src/admission-recovery.ts';

const agent = 'spawn-backroom-v1';
const intent = { binding_ref: 'binding', binding_hash: `sha256:${'a'.repeat(64)}`,
  conversation_id: 'conversation', delivery_key: 'delivery' };
const acceptedAt = '2026-12-01T00:00:00.000Z';
const acceptedMs = Date.parse(acceptedAt);

async function recoverWith(row: Record<string, unknown>) {
  const submissionId = await keyedSubmissionId(agent, intent);
  const input = { kind: 'dispatch', submissionId, agent, id: intent.conversation_id,
    initialData: { binding_ref: intent.binding_ref, binding_hash: intent.binding_hash }, acceptedAt };
  const full = { kind: 'dispatch', payload: JSON.stringify(input),
    accepted_at: acceptedMs, canonical_ready_at: acceptedMs, ...row };
  const sql = { exec: () => [full] } as unknown as Pick<SqlStorage, 'exec'>;
  const info = async () => ({ exists: true, uid: 'original' });
  return recoverFlueAdmission(agent, sql, intent, info);
}

test('corrupt stored payload is a recovery mismatch, not a SyntaxError', async () => {
  await assert.rejects(recoverWith({ payload: '{not json' }), /NATIVE_ADMISSION_RECOVERY_MISMATCH/);
});

test('a non-numeric or pre-acceptance ready stamp mints no receipt', async () => {
  await assert.rejects(recoverWith({ canonical_ready_at: 'ready' }), /NATIVE_ADMISSION_RECOVERY_MISMATCH/);
  await assert.rejects(recoverWith({ canonical_ready_at: Number.NaN }), /NATIVE_ADMISSION_RECOVERY_MISMATCH/);
  await assert.rejects(recoverWith({ canonical_ready_at: acceptedMs - 1 }), /NATIVE_ADMISSION_RECOVERY_MISMATCH/);
});

test('a well-formed ready row still recovers the original receipt', async () => {
  const receipt = await recoverWith({});
  assert.equal(receipt?.uid, 'original');
  assert.equal(receipt?.deduplicated, true);
});
