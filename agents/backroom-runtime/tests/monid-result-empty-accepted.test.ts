import assert from 'node:assert/strict';
import test from 'node:test';
import { MONID_RESULT_VERSION, parseToolResult } from '../src/monid-contracts.ts';

const D = (ch: string) => `sha256:${ch.repeat(64)}`;

const result = (overrides: Record<string, unknown> = {}) => ({
  version: MONID_RESULT_VERSION,
  resultId: 'result-01',
  originalId: 'original-01',
  providerEvidenceRef: 'evidence-01',
  normalizedResult: 'Findings cite supplied source ids only.',
  schemaValidation: 'passed',
  domainValidation: 'passed',
  reviewDecision: 'accepted',
  stageReturn: 'step-02',
  ...overrides,
});

test('an accepted tool result cannot carry an empty normalized result', () => {
  assert.throws(
    () => parseToolResult(result({ normalizedResult: '' })),
    /INVALID_MONID_RESULT_EMPTY/,
  );
});

test('an accepted tool result cannot carry a blank-rendering normalized result', () => {
  assert.throws(
    () => parseToolResult(result({ normalizedResult: ' \u200b\u2800 ' })),
    /INVALID_MONID_RESULT_EMPTY/,
  );
});

test('an accepted artifact-only tool result still parses', () => {
  const parsed = parseToolResult(
    result({
      normalizedResult: '',
      artifactHash: D('4'),
      artifactProvenance: 'provider-read-01',
    }),
  );
  assert.equal(parsed.reviewDecision, 'accepted');
});

test('a rejected tool result may carry no normalized output', () => {
  const parsed = parseToolResult(
    result({ normalizedResult: '', reviewDecision: 'rejected', schemaValidation: 'failed' }),
  );
  assert.equal(parsed.reviewDecision, 'rejected');
});

test('an accepted tool result with visible text still parses', () => {
  assert.equal(parseToolResult(result()).reviewDecision, 'accepted');
});
