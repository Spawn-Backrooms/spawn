import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest } from '../src/duty-catalogue.ts';
import type {
  DutyArchetypeProvider,
  DutyExecutionRequest,
  DutyStageAttempt,
} from '../src/duty-contracts.ts';
import { executeBackroomDuty, type DutyStageJournal } from '../src/duty-runner.ts';

function fixture(work: unknown) {
  const manifest = getBackroomManifest('AL1C3-00');
  const request: DutyExecutionRequest = {
    trigger: 'authorized_request', room_id: 'AL1C3-00', runtime_room_id: 'room_fixture_duty',
    request_id: 'request_fixture', brief: 'Review the selected synthetic material.',
    materials_and_permissions: 'Synthetic fixture, private review only.', expected_lease_generation: 7,
  };
  let issued = 0, reconciled = 0, commits = 0;
  const provider: DutyArchetypeProvider = {
    async executeStage(input) {
      issued++;
      return { summary: 'Synthetic original reviewed.', evidence_kind: input.stage.evidence,
        output: { fixture: true }, checks_passed: true };
    },
    async reconcileStage(input) {
      reconciled++;
      return { summary: 'Synthetic original reviewed.', evidence_kind: input.stage.evidence,
        output: { fixture: true }, checks_passed: true };
    },
  };
  const journal = {
    acquire: () => work,
    commit() { commits++; },
  } as unknown as DutyStageJournal;
  const lifecycleFence = { assertRunning: () => 7 };
  return {
    run: () => executeBackroomDuty(manifest, request, { provider, journal, lifecycleFence }),
    counts: () => ({ issued, reconciled, commits }),
  };
}

const attempt = (patch: Partial<DutyStageAttempt> = {}): DutyStageAttempt => ({
  attempt_id: 'attempt_fixture', request_id: 'request_fixture',
  idempotency_key: 'original_fixture', runtime_room_id: 'room_fixture_duty',
  lease_generation: 7, ...patch,
});

test('a journal attempt naming this request, room and lease still executes', async () => {
  const f = fixture({ kind: 'issue', attempt: attempt() });
  const receipt = await f.run();
  assert.equal(receipt.status, 'completed');
  assert.deepEqual(f.counts(), { issued: 1, reconciled: 0, commits: 1 });
});

test('a journal attempt for another request, room or lease never reaches the provider', async () => {
  for (const work of [
    { kind: 'issue', attempt: attempt({ request_id: 'other-request' }) },
    { kind: 'issue', attempt: attempt({ runtime_room_id: 'other-room' }) },
    { kind: 'issue', attempt: attempt({ lease_generation: 999 }) },
    { kind: 'issue', attempt: attempt({ attempt_id: '' }) },
    { kind: 'issue', attempt: attempt({ idempotency_key: ' ' }) },
    { kind: 'reconcile', attempt: attempt({ request_id: 'other-request' }) },
    { kind: 'bogus' },
    'issue',
  ]) {
    const f = fixture(work);
    await assert.rejects(f.run(), /DUTY_STAGE_BINDING_CHANGED/);
    assert.deepEqual(f.counts(), { issued: 0, reconciled: 0, commits: 0 });
  }
});
