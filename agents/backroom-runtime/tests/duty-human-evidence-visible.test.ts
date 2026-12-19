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
async function runWithSubmission(patch: {
  content?: string;
  submitted_by?: string;
  artifact_ref?: string;
}) {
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
            submitted_by: patch.submitted_by ?? 'human_fixture',
            evidence_kind: stage.manualEvidence ?? stage.evidence,
            content: patch.content ?? 'Synthetic evidence.',
            artifact_ref: patch.artifact_ref ?? 'artifact_fixture',
            submitted_at: '2026-12-14T00:00:00.000Z',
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

test('blank-rendering human evidence never completes a stage', async () => {
  // \S keeps zero-width/format characters, the braille blank and lone
  // combining marks, so each of these completed and verified as
  // evidence that displays as nothing.
  for (const patch of [
    { content: '\u200b\u2060' },
    { content: '\u2800' },
    { content: '\u0301' },
    { submitted_by: '\u200b' },
    { artifact_ref: '\ufeff' },
  ]) {
    await assert.rejects(
      () => runWithSubmission(patch),
      /HUMAN_SUBMISSION_INVALID/,
      JSON.stringify(patch),
    );
  }
});

test('visible human evidence containing such characters still completes', async () => {
  for (const content of ['reviewed \u200b ok', '\u{1F469}\u200d\u{1F4BB}', 'e\u0301vidence']) {
    const result = await runWithSubmission({ content });
    assert.equal(result.stage_receipts[0].contributor, 'human');
    assert.equal((result.stage_receipts[0].output as { content: string }).content, content);
  }
});
