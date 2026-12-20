import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest } from '../src/duty-catalogue.ts';
import type {
  DutyArchetypeProvider,
  DutyExecutionRequest,
  DutyHumanSubmission,
} from '../src/duty-contracts.ts';
import {
  executeBackroomDuty,
  requiresHumanEvidence,
  type DutyStageJournal,
} from '../src/duty-runner.ts';

// SIDECAR-08 opens with a human stage (see duty-catalogue.test.ts), so a
// journal can submit human evidence for it without a provider execution.
async function runDuty(overrides: {
  brief?: string;
  providerSummary?: string;
  roomId?: string;
  submission?: Partial<DutyHumanSubmission>;
} = {}) {
  const manifest = getBackroomManifest(overrides.roomId ?? 'SIDECAR-08');
  const request: DutyExecutionRequest = {
    trigger: 'authorized_request', room_id: manifest.room_id,
    runtime_room_id: 'room_fixture_duty', request_id: 'request_fixture',
    brief: overrides.brief ?? 'Review the selected synthetic material.',
    materials_and_permissions: 'Synthetic fixture, private review only.',
    expected_lease_generation: 7,
  };
  const provider: DutyArchetypeProvider = {
    async executeStage(input) {
      return {
        summary: overrides.providerSummary ?? 'Synthetic original reviewed.',
        evidence_kind: input.stage.evidence,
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
            content: 'Synthetic human evidence.',
            artifact_ref: 'artifact_fixture',
            submitted_at: '2026-12-14T00:00:00.000Z',
            ...overrides.submission,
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

// Zero-width space/joiner and the Braille blank are not JavaScript \s, so a
// /\S/ non-empty check accepts text that renders as nothing at all.
const BLANK_RENDERING_ONLY = '\u200B\u200C\u2800';

test('human evidence made only of blank-rendering characters is rejected', async () => {
  await assert.rejects(
    runDuty({ submission: { content: BLANK_RENDERING_ONLY } }),
    /HUMAN_SUBMISSION_INVALID/,
  );
  await assert.rejects(
    runDuty({ submission: { submitted_by: BLANK_RENDERING_ONLY } }),
    /HUMAN_SUBMISSION_INVALID/,
  );
  await assert.rejects(
    runDuty({ submission: { artifact_ref: BLANK_RENDERING_ONLY } }),
    /HUMAN_SUBMISSION_INVALID/,
  );
});

test('a brief made only of blank-rendering characters is rejected', async () => {
  await assert.rejects(runDuty({ brief: BLANK_RENDERING_ONLY }), /DUTY_INPUT_INVALID/);
});

test('an agent summary made only of blank-rendering characters is rejected', async () => {
  // RUSHES-03 opens with a plain agent stage, so the provider summary is
  // the first receipt; every SIDECAR-08 stage needs manual evidence.
  await assert.rejects(
    runDuty({ providerSummary: BLANK_RENDERING_ONLY, roomId: 'RUSHES-03' }),
    /DUTY_STAGE_RESULT_INVALID/,
  );
});

test('visible text with attached combining marks still executes', async () => {
  const result = await runDuty({
    brief: 'Review the cafe\u0301 material.',
    submission: { content: 'Evidence: cafe\u0301 reviewed.' },
  });
  assert.equal(result.stage_receipts[0].contributor, 'human');
  assert.equal(result.stage_receipts[0].checks_passed, true);
});

// A lone surrogate is in none of the blank-rendering classes, so it
// survived the strip and counted as visible evidence, yet it is not
// renderable, well-formed text.
test('human evidence containing a lone surrogate is rejected', async () => {
  await assert.rejects(
    runDuty({ submission: { content: '\uD800' } }),
    /HUMAN_SUBMISSION_INVALID/,
  );
  await assert.rejects(
    runDuty({ submission: { content: 'Evidence \uDC00 reviewed.' } }),
    /HUMAN_SUBMISSION_INVALID/,
  );
  await assert.rejects(
    runDuty({ submission: { submitted_by: '\uD800' } }),
    /HUMAN_SUBMISSION_INVALID/,
  );
});
