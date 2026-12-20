import assert from 'node:assert/strict';
import test from 'node:test';
import { getBackroomManifest } from '../src/duty-catalogue.ts';
import type {
  DutyArchetypeProvider,
  DutyExecutionRequest,
  DutyStage,
  DutyStageReceipt,
} from '../src/duty-contracts.ts';
import {
  executeBackroomDuty,
  requiresHumanEvidence,
  resolveEffectiveStages,
  type DutyStageJournal,
} from '../src/duty-runner.ts';

// Mirror of the runner's canonical JSON + digest (duty-runner.ts
// canonicalJson/sha256Hex) so a retained receipt can carry a digest
// that genuinely matches its own blank-rendering summary.
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) as string;
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

async function sha256Hex(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function retainedAgentReceipt(stage: DutyStage, summary: string): Promise<DutyStageReceipt> {
  const evidence = {
    stage_id: stage.id,
    contributor: 'agent' as const,
    role_id: stage.roleId,
    evidence_kind: stage.evidence,
    summary,
    output: { fixture: true },
  };
  return {
    ...evidence,
    role_name: stage.roleName,
    input_stage_ids: [],
    artifact_sha256: await sha256Hex(evidence),
    checks_passed: true,
  };
}

// RUSHES-03 opens with a plain agent stage, so the first journal
// acquire can return a retained completed agent receipt.
async function runWithRetainedSummary(summary: string) {
  const manifest = getBackroomManifest('RUSHES-03');
  const request: DutyExecutionRequest = {
    trigger: 'authorized_request', room_id: 'RUSHES-03',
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
  const retained = await retainedAgentReceipt(resolveEffectiveStages(manifest)[0], summary);
  let first = true;
  const journal: DutyStageJournal = {
    acquire(stage: DutyStage) {
      if (first) {
        first = false;
        return { kind: 'completed', receipt: retained };
      }
      if (requiresHumanEvidence(stage)) return { kind: 'wait' };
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
  } as unknown as DutyStageJournal;
  return executeBackroomDuty(manifest, request, {
    provider, journal, lifecycleFence: { assertRunning: () => 7 },
  });
}

test('a retained agent receipt whose summary renders as nothing does not verify', async () => {
  for (const summary of ['\u200b\u2060', '\u2800', '\u0301']) {
    await assert.rejects(
      () => runWithRetainedSummary(summary),
      /DUTY_STAGE_BINDING_CHANGED/,
      JSON.stringify(summary),
    );
  }
});

test('a retained agent receipt with a visible summary still verifies', async () => {
  const result = await runWithRetainedSummary('reviewed \u200b ok');
  assert.equal(result.stage_receipts[0].contributor, 'agent');
  assert.equal(result.stage_receipts[0].summary, 'reviewed \u200b ok');
});
