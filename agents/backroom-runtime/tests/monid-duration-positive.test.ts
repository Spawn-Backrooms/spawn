import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MONID_PROFILE_VERSION,
  MONID_PROPOSAL_VERSION,
  MONID_ORIGINAL_VERSION,
  MONID_REQUIREMENT_VERSION,
  parseRoomCapabilityProfile,
  parseToolOriginal,
  parseToolProposal,
} from '../src/monid-contracts.ts';

const D = (ch: string) => `sha256:${ch.repeat(64)}`;

function profile(deadlineMs: number) {
  return {
    version: MONID_PROFILE_VERSION,
    profileId: 'monid-profile-01',
    sourceDefinitionHash: D('a'),
    profileRevision: D('b'),
    roomId: 'room-01',
    roomRevision: D('c'),
    workflowRevision: D('d'),
    stageRequirements: [{
      version: MONID_REQUIREMENT_VERSION,
      stageId: 'step-01',
      workflowRevision: D('d'),
      stageRevision: D('e'),
      inputSelectors: ['source:supplied-brief'],
      exportSelectors: [],
      acceptedArtifactSchema: 'spawn.findings.v1',
      semanticAcceptance: 'Every cited finding names its supplied source id.',
      allowedEffects: ['read'],
      deadlineMs,
      budgetPolicy: { kind: 'none' },
      reviewer: 'reviewer-01',
      continuationPoint: 'step-02',
      contribution: 'required',
    }],
    allowedEffects: ['read'],
    outputContract: 'spawn.findings.v1',
    acceptanceContract: 'spawn.findings-acceptance.v1',
    permittedAlternatives: [],
    actorAssignment: { actorId: 'agent-01', role: 'researcher' },
    exportPolicy: { allowedDestinations: ['room-01'], scope: 'room' },
    reviewer: 'reviewer-01',
    continuationPoint: 'step-02',
  };
}

function proposal(deadlineMs: number) {
  return {
    version: MONID_PROPOSAL_VERSION,
    proposalId: 'proposal-01',
    roomId: 'room-01',
    stageId: 'step-01',
    workflowRevision: D('d'),
    routeId: 'route-read-01',
    inputReferences: [],
    requiredEvidence: [],
    deadlineMs,
    proposedCost: { interpretation: 'No provider charge.', maxCostMinor: '0' },
    rationale: 'Read the supplied brief.',
    modelId: 'model-01',
    authority: 'none',
  };
}

test('a stage requirement deadline must allow some time to run', () => {
  // deadlineMs is a duration (the fixtures use 3_600_000 for one hour):
  // zero gives the stage no time at all, yet the profile parsed and the
  // executability gate never consulted the deadline.
  assert.throws(() => parseRoomCapabilityProfile(profile(0)));
  assert.equal(
    parseRoomCapabilityProfile(profile(1)).stageRequirements[0].deadlineMs,
    1,
  );
});

test('a tool proposal deadline must allow some time to run', () => {
  assert.throws(() => parseToolProposal(proposal(0)));
  assert.equal(parseToolProposal(proposal(1)).deadlineMs, 1);
});

test('a tool original idempotency window must be positive', () => {
  // A zero window deduplicates nothing: a replayed dispatch under the
  // same idempotency key is never inside the window that would refuse it.
  const original = (idempotencyWindowMs: number) => ({
    version: MONID_ORIGINAL_VERSION,
    originalId: 'original-01',
    operationId: 'operation-01',
    attemptId: 'attempt-01',
    attemptOrdinal: 0,
    roomId: 'room-01',
    stageId: 'step-01',
    dispatchKind: 'provider-tool',
    exactRequestDigest: D('3'),
    authorityRef: 'authority-01',
    reservationRef: 'reservation-01',
    dispatchClaim: 'First attempt of operation-01.',
    idempotencyKey: 'idempotency-01',
    idempotencyWindowMs,
    recoveryState: 'pending',
  });
  assert.throws(() => parseToolOriginal(original(0)));
  assert.equal(parseToolOriginal(original(1)).idempotencyWindowMs, 1);
});
