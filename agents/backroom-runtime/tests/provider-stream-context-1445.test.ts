import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeContext } from '@earendil-works/pi-ai';
import { nativeFundedProvider } from '../src/provider.ts';
import { nativeResearchProvider } from '../src/research-provider.ts';

test('funded and research streams opened without an execution context end as error results', async () => {
  const context = normalizeContext({ messages: [] });
  // No nativeExecutionInstrumentation interceptor wraps these calls, so
  // there is no execution context: stream() must still return a stream
  // whose result is the provider's error message, not throw
  // synchronously, and the authority factory must not be reached.
  const funded = nativeFundedProvider(() => {
    throw new Error('authority must not be reached without a context');
  });
  const fundedModel = funded.getModels()[0];
  assert.ok(fundedModel);
  const fundedResult = await funded
    .streamSimple(fundedModel, context, {})
    .result();
  assert.equal(fundedResult.stopReason, 'error');
  assert.equal(fundedResult.errorMessage, 'NATIVE_MODEL_CONTEXT_REQUIRED');

  const research = nativeResearchProvider(() => {
    throw new Error('authority must not be reached without a context');
  });
  const researchModel = research.getModels()[0];
  assert.ok(researchModel);
  const researchResult = await research
    .streamSimple(researchModel, context, {})
    .result();
  assert.equal(researchResult.stopReason, 'error');
  assert.equal(researchResult.errorMessage, 'NATIVE_MODEL_CONTEXT_REQUIRED');
});
