import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  verifyOfflineKnowledgeRelease,
  type OfflineReleaseCodec,
} from '../src/backroom-privacy/knowledge-release-offline.ts';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  DUAL_RELEASE_PROFILE, dualReleaseForkAuthorizer, dualReleaseSigningBytes,
} from '../src/backroom-privacy/knowledge-release-verify.ts';

const fixtures = new URL('../../tests/fixtures/knowledge-release-offline-v1/', import.meta.url);
const receipt = JSON.parse(readFileSync(new URL('release.json', fixtures), 'utf8'));
const policy = JSON.parse(readFileSync(new URL('receiver-policy.json', fixtures), 'utf8'));

// Mn (U+0301, U+093C) and Me (U+20D0) marks with no base character render
// as nothing: an identifier made only of them names no owner, project,
// room, audience, release, or fence.
const LONE_MARKS = ['\u0301', '\u20d0', '\u0301\u093c', ' \u0301 ', '\u0301\u2800'];

const unreachableCodec: OfflineReleaseCodec = {
  async verifyAttestedKnowledgeRelease() {
    throw new Error('codec must not be reached for an invalid policy');
  },
};

test('verifyOfflineKnowledgeRelease refuses a policy whose identifiers are only lone combining marks', async () => {
  for (const marks of LONE_MARKS) {
    for (const mutate of [
      (p: any) => { p.expected.source.ownerId = marks; },
      (p: any) => { p.expected.source.projectId = marks; },
      (p: any) => { p.expected.source.roomId = marks; },
      (p: any) => { p.expected.recipient.ownerId = marks; },
      (p: any) => { p.expected.recipient.projectId = marks; },
      (p: any) => { p.expected.recipient.audienceId = marks; },
      (p: any) => { p.expected.releaseId = marks; },
      (p: any) => { p.trustedKeys.source.ownerId = marks; },
    ]) {
      const mutated = structuredClone(policy);
      mutate(mutated);
      const verdict = await verifyOfflineKnowledgeRelease(
        unreachableCodec, receipt, mutated, mutated.observedAtMs,
      );
      expect(verdict).toMatchObject({ ok: false, reason: 'invalid_policy' });
    }
  }
});

test('dualReleaseForkAuthorizer refuses a fence or source of only lone combining marks', async () => {
  // Real signed evidence so an authorizer that lets the marks through
  // reaches a 'current' verdict instead of failing later.
  const source = { ownerId: 'owner-1', projectId: 'project-1', roomId: 'room-1' };
  const binding = {
    issuerId: 'room-A', installationId: null, keyEpoch: 1,
    ed25519KeyId: 'ed-a', mlDsa65KeyId: 'pq-a',
  };
  const ed = generateKeyPairSync('ed25519');
  const pq = generateKeyPairSync('ml-dsa-65');
  const trustedBinding = {
    binding,
    ed25519PublicKey: ed.publicKey.export({ format: 'der', type: 'spki' }),
    mlDsa65PublicKey: pq.publicKey.export({ format: 'der', type: 'spki' }),
  };
  const payload = new Uint8Array([0, 9, 255, 0, 128]);
  const bytes = dualReleaseSigningBytes(payload, binding);
  const evidence = {
    profile: DUAL_RELEASE_PROFILE, binding,
    ed25519: sign(null, bytes, ed.privateKey),
    mlDsa65: sign(null, bytes, pq.privateKey),
  };
  const codec = {
    decodeCanonicalKnowledgeReleaseSelection: () => ({ source }),
    knowledgeReleaseSigningBytes: () => payload,
  };
  const snapshot = (fence: string, snapSource: typeof source) => async () => ({
    state: 'current' as const, fence, source: snapSource,
    trustedBinding, evidence,
  });
  // Sanity: the unmutated snapshot authorizes.
  expect(await dualReleaseForkAuthorizer(codec, snapshot('fence-1', source))(
    {} as never, {} as never, 'canonical',
  )).toEqual({ state: 'current', fence: 'fence-1' });

  for (const marks of LONE_MARKS) {
    expect(await dualReleaseForkAuthorizer(codec, snapshot(marks, source))(
      {} as never, {} as never, 'canonical',
    )).toEqual({ state: 'refused' });

    const marksSource = { ...source, ownerId: marks };
    const sourceAuthorizer = dualReleaseForkAuthorizer(
      { ...codec, decodeCanonicalKnowledgeReleaseSelection: () => ({ source: marksSource }) },
      snapshot('fence-1', marksSource),
    );
    expect(await sourceAuthorizer({} as never, {} as never, 'canonical'))
      .toEqual({ state: 'refused' });
  }
});
