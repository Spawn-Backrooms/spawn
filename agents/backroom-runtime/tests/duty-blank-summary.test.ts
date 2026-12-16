import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest } from '../src/duty-catalogue.ts';
import type { DutyExecutionRequest } from '../src/duty-contracts.ts';
import { executeBackroomDuty, type DutyStageJournal } from '../src/duty-runner.ts';

async function runWithSummary(summary: string) {
  const manifest = getBackroomManifest('AL1C3-00');
  const request: DutyExecutionRequest = {
    trigger: 'authorized_request', room_id: 'AL1C3-00', runtime_room_id: 'room_fixture_duty',
    request_id: 'request_fixture', brief: 'Review the selected synthetic material.',
    materials_and_permissions: 'Synthetic fixture, private review only.', expected_lease_generation: 7,
  };
  const journal: DutyStageJournal = {
    acquire(stage) {
      return {
        kind: 'issue',
        attempt: {
          attempt_id: 'attempt_' + stage.id, request_id: request.request_id,
          idempotency_key: 'original_' + stage.id, runtime_room_id: request.runtime_room_id!,
          lease_generation: 7,
        },
      };
    },
    commit() {},
  };
  return executeBackroomDuty(manifest, request, {
    journal,
    lifecycleFence: { assertRunning: () => 7 },
    provider: {
      async executeStage(input) {
        return {
          summary, evidence_kind: input.stage.evidence,
          output: { fixture: true }, checks_passed: true,
        };
      },
    },
  });
}

test('a blank-rendering-only duty stage summary never mints a receipt', async () => {
  for (const summary of ['\u200b\u2800', '\u034f', '   ']) {
    await assert.rejects(() => runWithSummary(summary), /DUTY_STAGE_RESULT_INVALID/);
  }
  const result = await runWithSummary('Synthetic original reviewed.');
  assert.equal(result.status, 'completed');
  assert.equal(result.stage_receipts[0].summary, 'Synthetic original reviewed.');
});
