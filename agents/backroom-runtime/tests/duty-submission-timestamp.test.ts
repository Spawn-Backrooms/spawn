import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest } from '../src/duty-catalogue.ts';
import type {
  DutyArchetypeProvider,
  DutyExecutionRequest,
} from '../src/duty-contracts.ts';
import {
  executeBackroomDuty,
  requiresHumanEvidence,
  type DutyStageJournal,
} from '../src/duty-runner.ts';

// SIDECAR-08 opens with a human stage, so a journal can submit human
// evidence for it without a provider execution.
async function runWithSubmittedAt(submittedAt: string) {
  const manifest = getBackroomManifest('SIDECAR-08');
  const request: DutyExecutionRequest = {
    trigger: 'authorized_request', room_id: 'SIDECAR-08',
    runtime_room_id: 'room_fixture_duty', request_id: 'request_fixture',
    brief: 'Review the selected synthetic material.',
    materials_and_permissions: 'Synthetic fixture, private review only.',
    expected_lease_generation: 7,
  };
  const provider: DutyArchetypeProvider = {
    async executeStage(input) {
      return {
        summary: 'Synthetic original reviewed.', evidence_kind: input.stage.evidence,
        output: { fixture: true }, checks_passed: true,
      };
    },
  };
  const journal: DutyStageJournal = {
    acquire(stage) {
      if (requiresHumanEvidence(stage)) {
        return {
          kind: 'submit',
          submission: {
            stage_id: stage.id,
            submitted_by: 'human_fixture',
            evidence_kind: stage.manualEvidence ?? stage.evidence,
            content: 'Synthetic evidence.',
            artifact_ref: 'artifact_fixture',
            submitted_at: submittedAt,
          },
        };
      }
      return {
        kind: 'issue',
        attempt: {
          attempt_id: 'attempt_' + stage.id, request_id: request.request_id,
          idempotency_key: 'original_' + stage.id,
          runtime_room_id: request.runtime_room_id!, lease_generation: 7,
        },
      };
    },
    commit() {},
  };
  return executeBackroomDuty(manifest, request, {
    provider, journal, lifecycleFence: { assertRunning: () => 7 },
  });
}

test('a human submission stamped on a day that does not exist is refused', async () => {
  // Date.parse normalizes each of these to a different real day, so a
  // finite-parse check alone accepted evidence bound to a timestamp
  // no consumer reads back as written.
  for (const submittedAt of [
    '2026-02-30T00:00:00.000Z',
    '2026-04-31T12:00:00.000Z',
    '2026-02-29T00:00:00.000Z',
  ]) {
    await assert.rejects(
      () => runWithSubmittedAt(submittedAt),
      /HUMAN_SUBMISSION_INVALID/,
      submittedAt,
    );
  }
});

test('a human submission stamped on a real day still completes', async () => {
  for (const submittedAt of ['2028-02-29T00:00:00.000Z', '2026-12-14T00:00:00.000Z']) {
    const result = await runWithSubmittedAt(submittedAt);
    assert.equal(result.stage_receipts[0].contributor, 'human');
    assert.equal(
      (result.stage_receipts[0].output as { submitted_at: string }).submitted_at,
      submittedAt,
    );
  }
});
