import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { encodeOfflineReleaseReceipt, verifyOfflineKnowledgeRelease } from '../src/backroom-privacy/knowledge-release-offline.ts';

const fixtures = new URL('../../tests/fixtures/knowledge-release-offline-v1/', import.meta.url);
const receipt = JSON.parse(readFileSync(new URL('release.json', fixtures), 'utf8'));
const policy = JSON.parse(readFileSync(new URL('receiver-policy.json', fixtures), 'utf8'));

// The fork coordinator caps the same canonical release selection at 65536
// bytes before decoding it; the offline receipt must not hand the codec a
// larger retained string than that boundary ever admits.
const oversized = 'x'.repeat(65_537);

test('an oversized canonical release is refused before the codec sees it', async () => {
  const check = vi.fn(async () => ({}));
  const packet = { ...structuredClone(receipt), canonicalRelease: oversized };
  expect(await verifyOfflineKnowledgeRelease({ verifyAttestedKnowledgeRelease: check }, packet, policy, policy.observedAtMs))
    .toMatchObject({ ok: false, reason: 'invalid_receipt' });
  expect(check).not.toHaveBeenCalled();
});

test('encoding an attestation with an oversized canonical release is refused', () => {
  const native = { canonicalRelease: oversized, evidence: {
    ...structuredClone(receipt.evidence), ed25519: Buffer.from(receipt.evidence.ed25519, 'base64'),
    mlDsa65: Buffer.from(receipt.evidence.mlDsa65, 'base64'),
  } };
  expect(() => encodeOfflineReleaseReceipt(native)).toThrow('INVALID_RELEASE_ATTESTATION');
});
