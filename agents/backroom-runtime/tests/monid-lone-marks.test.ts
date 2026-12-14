import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MONID_REQUIREMENT_VERSION,
  monidStageRequirementSchema,
} from '../src/monid-contracts.ts';
import * as v from 'valibot';

const D = (ch: string) => `sha256:${ch.repeat(64)}`;

function requirement(semanticAcceptance: string) {
  return {
    version: MONID_REQUIREMENT_VERSION,
    stageId: 'step-01',
    workflowRevision: D('d'),
    stageRevision: D('e'),
    inputSelectors: ['source:supplied-brief'],
    exportSelectors: ['artifact:findings'],
    acceptedArtifactSchema: 'spawn.findings.v1',
    semanticAcceptance,
    allowedEffects: ['read'],
    deadlineMs: 3_600_000,
    budgetPolicy: { kind: 'none' },
    reviewer: 'reviewer-01',
    continuationPoint: 'step-02',
    contribution: 'required',
  };
}

// Short text is prose a reviewer reads: a value made only of lone combining
// marks (U+0301 Mn, U+20D0 Me) renders as nothing without a base character,
// so it states no acceptance criterion yet passed minLength(1).
test('monid short text refuses lone combining marks only', () => {
  for (const bad of ['\u0301', '\u20d0', ' \u0301\u20d0 ']) {
    const result = v.safeParse(monidStageRequirementSchema, requirement(bad));
    assert.equal(result.success, false, JSON.stringify(bad));
  }
});

test('monid short text keeps marks attached to a base character', () => {
  const result = v.safeParse(
    monidStageRequirementSchema,
    requirement('Every cafe\u0301 finding names its source.'),
  );
  assert.equal(result.success, true);
});
