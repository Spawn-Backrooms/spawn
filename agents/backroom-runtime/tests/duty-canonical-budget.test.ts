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

function fixture(output: Record<string, unknown>) {
  const manifest = getBackroomManifest('AL1C3-00');
  const request: DutyExecutionRequest = {
    trigger: 'authorized_request', room_id: 'AL1C3-00', runtime_room_id: 'room_fixture_duty',
    request_id: 'request_fixture', brief: 'Review the selected synthetic material.',
    materials_and_permissions: 'Synthetic fixture, private review only.', expected_lease_generation: 7,
  };
  let commits = 0;
  const provider: DutyArchetypeProvider = {
    async executeStage(input) {
      return {
        summary: 'Synthetic original reviewed.', evidence_kind: input.stage.evidence,
        output, checks_passed: true,
      };
    },
  };
  const journal: DutyStageJournal = {
    acquire(stage) {
      if (requiresHumanEvidence(stage)) return { kind: 'wait' };
      return {
        kind: 'issue',
        attempt: {
          attempt_id: 'attempt_' + stage.id, request_id: request.request_id,
          idempotency_key: 'original_' + stage.id, runtime_room_id: request.runtime_room_id!,
          lease_generation: 7,
        },
      };
    },
    commit() { commits++; },
  };
  const lifecycleFence = { assertRunning: () => 7 };
  return {
    commits: () => commits,
    run: () => executeBackroomDuty(manifest, request, { provider, journal, lifecycleFence }),
  };
}

test('a shared-object DAG stage output cannot expand past the canonical budget', async () => {
  // Depth alone does not bound expansion: this 18-object graph references
  // the same child from both keys at every level, so its canonical form
  // repeats the 64-character leaf 2^17 times (~9 MB) from a tiny output.
  // The sibling canonical encoders in this package (contracts.ts,
  // monid-http-adapter.ts) charge every visited node and string against a
  // budget and fail closed; the duty encoder must do the same instead of
  // materializing the expansion into the receipt and its digest.
  let node: Record<string, unknown> = { leaf: 'x'.repeat(64) };
  for (let i = 0; i < 17; i++) node = { a: node, b: node };
  const f = fixture(node);
  await assert.rejects(() => f.run(), /DUTY_JSON_TOO_LARGE/);
  assert.equal(f.commits(), 0);
});

test('a small shared-object stage output still completes', async () => {
  const shared = { accepted: 'original' };
  const f = fixture({ first: shared, second: shared });
  const result = await f.run();
  assert.equal(result.status, 'completed');
  assert.deepEqual(result.stage_receipts[0].output, {
    first: { accepted: 'original' },
    second: { accepted: 'original' },
  });
});
